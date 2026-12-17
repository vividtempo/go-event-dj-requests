<?php
declare(strict_types=1);
if (!function_exists('sql')) { http_response_code(404); exit; }

function tv_schema(): void {
    sql("CREATE TABLE IF NOT EXISTS tv_displays (
        event_id BIGINT UNSIGNED NOT NULL PRIMARY KEY,
        token CHAR(64) NOT NULL UNIQUE,
        title VARCHAR(120) NOT NULL DEFAULT '',
        show_requests TINYINT(1) NOT NULL DEFAULT 1,
        interval_seconds SMALLINT UNSIGNED NOT NULL DEFAULT 15,
        revision BIGINT UNSIGNED NOT NULL DEFAULT 1,
        CONSTRAINT fk_tv_event FOREIGN KEY(event_id) REFERENCES events(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
    sql("CREATE TABLE IF NOT EXISTS tv_slides (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        event_id BIGINT UNSIGNED NOT NULL,
        filename CHAR(68) NOT NULL,
        label VARCHAR(120) NOT NULL,
        mime VARCHAR(20) NOT NULL,
        position INT NOT NULL DEFAULT 0,
        visible TINYINT(1) NOT NULL DEFAULT 1,
        INDEX idx_tv_slides(event_id,position),
        CONSTRAINT fk_tv_slide_event FOREIGN KEY(event_id) REFERENCES tv_displays(event_id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
}

function tv_base(): string {
    return rtrim(conf()['base_url'] ?? '', '/') ?: ((https()?'https':'http').'://'.($_SERVER['HTTP_HOST']??'localhost'));
}
function tv_event(int $id): array {
    foreach (request_schedule_rows(true) as $event) if ((int)$event['id']===$id) return $event;
    err(404,'Event not found.');
}
function tv_slides(array $display, bool $public=false): array {
    $rows=sql('SELECT id,label,position,visible FROM tv_slides WHERE event_id=?'.($public?' AND visible=1':'').' ORDER BY position,id',[(int)$display['event_id']])->fetchAll();
    foreach ($rows as &$row) {
        foreach (['id','position'] as $field) $row[$field]=(int)$row[$field];
        $row['visible']=(bool)$row['visible'];
        $row['url']='/api/tv/'.$display['token'].'/slides/'.$row['id'];
    }
    return $rows;
}
function tv_settings(int $id): array {
    $event=tv_event($id);
    $display=sql('SELECT * FROM tv_displays WHERE event_id=?',[$id])->fetch();
    if (!$display) {
        sql('INSERT IGNORE INTO tv_displays(event_id,token) VALUES(?,?)',[$id,bin2hex(random_bytes(32))]);
        $display=sql('SELECT * FROM tv_displays WHERE event_id=?',[$id])->fetch();
    }
    return ['title'=>$display['title'],'event_name'=>$event['name'],'show_requests'=>(bool)$display['show_requests'],
        'interval_seconds'=>(int)$display['interval_seconds'],'revision'=>(int)$display['revision'],
        'url'=>tv_base().'/tv/'.$display['token'],'slides'=>tv_slides($display)];
}
function tv_lock(int $id, mixed $revision): array {
    $display=sql('SELECT * FROM tv_displays WHERE event_id=? FOR UPDATE',[$id])->fetch();
    if (!$display) err(404,'Open TV Display settings first.');
    if (!is_int($revision) || $revision!==(int)$display['revision']) err(409,'TV settings changed on another device. Close and reopen this panel to load the latest settings.');
    return $display;
}
function tv_change(int $id,array $data): void {
    $remove=tx(function() use ($id,$data) {
        tv_lock($id,$data['revision']??null);
        $action=$data['action']??'settings';
        $remove=null;
        if ($action==='settings') {
            $title=clean($data['title']??'',120,false);
            $show=$data['show_requests']??null; $seconds=$data['interval_seconds']??null;
            if (!is_bool($show)||!is_int($seconds)||$seconds<5||$seconds>300) err(400,'Choose a slide duration between 5 and 300 seconds.');
            sql('UPDATE tv_displays SET title=?,show_requests=?,interval_seconds=? WHERE event_id=?',[$title,(int)$show,$seconds,$id]);
        } elseif (in_array($action,['visibility','delete','up','down'],true)) {
            $slideId=$data['slide_id']??null;
            if (!is_int($slideId)) err(400,'Invalid slide.');
            $slide=sql('SELECT * FROM tv_slides WHERE event_id=? AND id=?',[$id,$slideId])->fetch();
            if (!$slide) err(404,'Slide not found.');
            if ($action==='visibility') {
                if (!is_bool($data['visible']??null)) err(400,'Invalid visibility.');
                sql('UPDATE tv_slides SET visible=? WHERE event_id=? AND id=?',[(int)$data['visible'],$id,$slideId]);
            } elseif ($action==='delete') {
                sql('DELETE FROM tv_slides WHERE event_id=? AND id=?',[$id,$slideId]);
                $remove=$slide['filename'];
            } else {
                $rows=sql('SELECT id FROM tv_slides WHERE event_id=? ORDER BY position,id',[$id])->fetchAll();
                $ids=array_map('intval',array_column($rows,'id'));
                $index=array_search($slideId,$ids,true); $next=$index+($action==='up'?-1:1);
                if (isset($ids[$next])) [$ids[$index],$ids[$next]]=[$ids[$next],$ids[$index]];
                foreach ($ids as $position=>$sid) sql('UPDATE tv_slides SET position=? WHERE event_id=? AND id=?',[$position,$id,$sid]);
            }
        } else err(400,'Unknown display action.');
        sql('UPDATE tv_displays SET revision=revision+1 WHERE event_id=?',[$id]);
        return $remove;
    });
    if ($remove) @unlink(dirname(__DIR__).'/private/tv-slides/'.$remove);
}
function tv_image_info(string $file): array {
    $size=filesize($file);
    $info=@getimagesize($file);
    $mime=(new finfo(FILEINFO_MIME_TYPE))->file($file);
    if (!$size || $size>8*1024*1024 || !$info || !in_array($mime,['image/jpeg','image/png'],true)
        || ($info['mime']??'')!==$mime || $info[0]>7680 || $info[1]>7680 || $info[0]*$info[1]>34000000) {
        err(400,'Upload a JPEG or PNG up to 8 MB and 7680 pixels per side.');
    }
    return [$mime,$mime==='image/png'?'.png':'.jpg'];
}
function tv_upload(int $id): void {
    $file=$_FILES['slide']??null;
    if (!is_array($file)||($file['error']??UPLOAD_ERR_NO_FILE)!==UPLOAD_ERR_OK||!is_uploaded_file($file['tmp_name']??'')) err(400,'Upload failed. Choose a JPEG or PNG within the server upload limit (maximum 8 MB).');
    [$mime,$extension]=tv_image_info($file['tmp_name']);
    $label=clean($_POST['label']??'Slide',120,false) ?: 'Slide';
    $revision=filter_var($_POST['revision']??null,FILTER_VALIDATE_INT);
    $dir=dirname(__DIR__).'/private/tv-slides';
    if (!is_dir($dir)&&!mkdir($dir,0750,true)&&!is_dir($dir)) err(503,'Slide storage is unavailable.');
    // Validate and serialize all mutations before moving a file into private storage.
    $filename=bin2hex(random_bytes(32)).$extension;
    try {
        tx(function() use ($id,$revision,$file,$dir,$filename,$label,$mime) {
            tv_lock($id,$revision);
            if ((int)sql('SELECT COUNT(*) FROM tv_slides WHERE event_id=?',[$id])->fetchColumn()>=30) err(409,'This event has reached its 30-slide limit.');
            $position=(int)sql('SELECT COALESCE(MAX(position),-1)+1 FROM tv_slides WHERE event_id=?',[$id])->fetchColumn();
            if (!move_uploaded_file($file['tmp_name'],$dir.'/'.$filename)) throw new RuntimeException('Slide could not be stored.');
            chmod($dir.'/'.$filename,0640);
            sql('INSERT INTO tv_slides(event_id,filename,label,mime,position) VALUES(?,?,?,?,?)',[$id,$filename,$label,$mime,$position]);
            sql('UPDATE tv_displays SET revision=revision+1 WHERE event_id=?',[$id]);
        });
    } catch (Throwable $e) { @unlink($dir.'/'.$filename); throw $e; }
}
function tv_public(string $token): array {
    try { $display=sql('SELECT * FROM tv_displays WHERE token=?',[$token])->fetch(); }
    catch (PDOException $e) { if ($e->getCode()==='42S02') err(404,'Display not found.'); throw $e; }
    if (!$display) err(404,'Display not found.');
    return $display;
}
function tv_board(array $display): array {
    $id=(int)$display['event_id']; $event=tv_event($id); $current=active();
    $open=$current && (int)$current['id']===$id && $current['requests_open'];
    // Reuse queue ordering, then explicitly allow only audience-facing fields.
    $rows=queue_rows($id,'tv-display'); $songs=[];
    foreach ($rows as $row) if (in_array($row['status'],['pending','accepted'],true)) {
        $song=array_intersect_key($row,array_flip(['id','title','artist','status','votes','artwork_url']));
        if (!empty($song['artwork_url']) && preg_match('~^https://(?:music|itunes)\.apple\.com/[^\s]+$~iD',$row['store_url']??'')) {
            $song['store_url']=$row['store_url'];
        }
        $songs[]=$song;
    }
    $guests=(int)sql('SELECT COUNT(DISTINCT s.guest_key) FROM request_submitters s JOIN requests r ON r.id=s.request_id WHERE r.event_id=?',[$id])->fetchColumn();
    $count=(int)sql('SELECT COUNT(*) FROM requests WHERE event_id=?',[$id])->fetchColumn();
    return ['title'=>$display['title']!==''?$display['title']:$event['name'],'requests_open'=>(bool)$open,
        'request_count'=>$count,'guest_count'=>$guests,'requests'=>$songs,
        'show_requests'=>(bool)$display['show_requests'],'interval_seconds'=>(int)$display['interval_seconds'],
        'revision'=>(int)$display['revision'],'request_url'=>tv_base().'/requests','slides'=>tv_slides($display,true)];
}

if (preg_match('#^/api/admin/events/(\d+)/tv(?:/(upload))?$#',$path,$m)) {
    admin($method!=='GET');
    if (!in_array($method,['GET','POST'],true)) err(405,'Method not allowed.');
    $id=(int)$m[1]; tv_event($id); tv_schema();
    if ($method==='POST') {
        if (($m[2]??'')==='upload') tv_upload($id); else tv_change($id,input());
    }
    out(tv_settings($id));
}
if ($method==='GET'&&preg_match('#^/api/tv/([a-f0-9]{64})(?:/slides/(\d+))?$#',$path,$m)) {
    $display=tv_public($m[1]);
    if (!isset($m[2])) out(tv_board($display));
    $slide=sql('SELECT filename,mime FROM tv_slides WHERE event_id=? AND id=?',[(int)$display['event_id'],(int)$m[2]])->fetch();
    if (!$slide) err(404,'Slide not found.');
    $file=dirname(__DIR__).'/private/tv-slides/'.$slide['filename'];
    if (!is_file($file)) err(404,'Slide unavailable.');
    header('Content-Type: '.$slide['mime']); header('Content-Length: '.filesize($file));
    header('Cache-Control: private, max-age=60'); readfile($file); exit;
}
