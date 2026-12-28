<?php
declare(strict_types=1);
if (!function_exists('sql')) { http_response_code(404); exit; }
require_once dirname(__DIR__).'/private/stripe_tips.php';
if (PHP_SAPI==='cli' && defined('GED_TIP_RECONCILE')) {
    if (!tip_express()) {echo "Express tips are not enabled; skipped.\n";exit;}
    try {
        tip_sync_schema();sql('INSERT IGNORE INTO tip_reconciliation_runs(id) VALUES(1)');
        sql('UPDATE tip_reconciliation_runs SET started_at=? WHERE id=1',[time()]);
        $result=tip_sync_batch();
        sql('UPDATE tip_reconciliation_runs SET finished_at=?,checked_count=?,failed_count=? WHERE id=1',[time(),$result['checked'],$result['failed']]);
        // A zero checked count can also mean that every row is cooling down.
        // Only an empty recovery window permits the scheduler to sleep.
        if (!$result['failed']) {
            $result['idle']=tip_recovery_empty();
        }
        echo json_encode($result).PHP_EOL;exit($result['failed']?1:0);
    } catch(Throwable $e){fwrite(STDERR,'Tip reconciliation failed: '.get_class($e).PHP_EOL);exit(1);}
}
if($path==='/api/admin/stripe'&&$method==='GET'){
    admin();require_once dirname(__DIR__).'/private/stripe_setup.php';out(tip_setup_status());
}
if($path==='/api/admin/stripe'&&$method==='POST'){
    admin(true);require_once dirname(__DIR__).'/private/stripe_setup.php';
    try{out(tip_setup(input()));}catch(\Stripe\Exception\AuthenticationException $e){err(400,'Stripe rejected this key. Check the selected mode and key.');}
    catch(Throwable $e){error_log('Stripe setup failed: '.get_class($e));err(503,'Stripe setup could not finish. Check the Stripe key permissions or server logs; saved keys remain private.');}
}
if ($path==='/api/tips/config' && $method==='GET') out(tip_options());
if ($path==='/api/stripe/webhook' && $method==='POST') {
    // Stripe sends no browser CSRF token; authenticity is checked against the raw payload.
    $raw=file_get_contents('php://input',false,null,0,1048577);
    if (strlen($raw)>1048576) err(413,'Payload too large.');
    tip_webhook($raw,$_SERVER['HTTP_STRIPE_SIGNATURE']??''); out(['received'=>true]);
}
if ($path==='/api/tips/visit' && $method==='POST') {
    tip_require_ready(); $g=tip_write_guard(); $d=input(); $e=active();
    if (!$e || ($d['event_id']??null)!==(int)$e['id']) err(409,'Event changed.');
    tip_visit((int)$e['id'],$g,($d['source']??'')==='table-tent',($d['opened']??false)===true);
    out(['ok'=>true]);
}
if ($path==='/api/tips/checkout' && $method==='POST') out(tip_create(input(),tip_write_guard()));
if ($method==='GET' && preg_match('#^/api/tips/([a-f0-9]{32})$#D',$path,$m)) {
    tip_require_ready(); $g=guest();
    $tip=sql('SELECT * FROM tips WHERE id=? AND guest_key=?',[$m[1],$g])->fetch();
    if (!$tip || (bool)$tip['livemode']!==tip_live()) err(404,'Tip not found.');
    if (tip_express()) {
        try {tip_sync_one($tip);}
        catch(Throwable $e){error_log('Tip status verification failed: '.get_class($e));err(503,'Payment confirmation is still pending. Please do not pay again.');}
        $tip=sql('SELECT * FROM tips WHERE id=? AND guest_key=?',[$m[1],$g])->fetch();
    }
    out(['status'=>$tip['paid_at']?'paid':$tip['status'],'amount'=>(int)$tip['amount'],'currency'=>$tip['currency']]);
}
if ($path==='/api/admin/tips/reconcile' && $method==='POST') {admin(true);out(tip_sync_batch());}
if ($method==='GET' && preg_match('#^/api/admin/events/(\d+)/tip-analytics$#D',$path,$m)) {
    admin(); tip_require_ready();
    if (!sql('SELECT id FROM events WHERE id=?',[(int)$m[1]])->fetch()) err(404,'Event not found.');
    out(tip_analytics((int)$m[1]));
}
