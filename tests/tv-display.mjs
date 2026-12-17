import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import vm from 'node:vm';
const root=path.resolve(new URL('..',import.meta.url).pathname);
const runtime=path.resolve(process.env.PHP_WASM_DIR||'node_modules');
const {PHP,loadPHPRuntime}=await import(runtime+'/@php-wasm/universal/index.js');
const {getPHPLoaderModule}=await import(runtime+'/@php-wasm/node/index.js');
const php=new PHP(await loadPHPRuntime(await getPHPLoaderModule('8.3'),{processId:17}));
php.mkdir('/app');
const read=f=>fs.readFileSync(root+'/public_html/'+f,'utf8');
for(const f of fs.readdirSync(root+'/public_html').filter(f=>f.endsWith('.php'))){
 // php -l equivalent without evaluating the source: use base64 to avoid interpolation.
 const lint=await php.run({code:`<?php try { token_get_all(base64_decode('${Buffer.from(read(f)).toString('base64')}'), TOKEN_PARSE); echo 'ok'; } catch(ParseError $e) { echo $e->getMessage(); }`});
 assert.equal(lint.text,'ok',f+': '+lint.text);
}
const funcs=read('index.php').split('try{\nrequire')[0].replace(/^<\?php[\s\S]*?function err/,'<?php\nfunction err').replace(/^function db\(\):PDO[^\n]+/m,`function db():PDO {static $db;if(!$db)$db=new PDO('sqlite:/app/db',null,null,[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION,PDO::ATTR_DEFAULT_FETCH_MODE=>PDO::FETCH_ASSOC]);return $db;}`).replace(/^function conf\(\):array[^\n]+/m,`function conf():array {return ['base_url'=>'https://requests.example.test'];}`).replace("$s=db()->prepare($q);","$q=str_replace([' FOR UPDATE','INSERT IGNORE'],['','INSERT OR IGNORE'],$q);$s=db()->prepare($q);");
php.writeFile('/app/functions.php',funcs);
php.writeFile('/app/event_controls.php',read('event_controls.php'));
php.writeFile('/app/schedule.php',read('schedule.php'));
php.writeFile('/app/request_queue.php',read('request_queue.php'));
php.writeFile('/app/tv.php',read('tv.php').replace(/function tv_schema\(\): void \{[\s\S]*?\n\}/,'function tv_schema(): void {}'));
const setup=await php.run({code:`<?php require '/app/functions.php'; db()->exec("CREATE TABLE events(id INTEGER PRIMARY KEY,name TEXT,event_date TEXT,venue TEXT,created_at INTEGER,is_active INTEGER,requests_open INTEGER,archived INTEGER);
CREATE TABLE planner_request_schedule(event_id INTEGER, opens_at INTEGER, closes_at INTEGER, timezone TEXT, source_revision INTEGER, paused INTEGER);
CREATE TABLE request_event_controls(event_id INTEGER,overrides_json TEXT,song_limit INTEGER,window_minutes INTEGER,manual_paused INTEGER);
CREATE TABLE tv_displays(event_id INTEGER PRIMARY KEY,token TEXT UNIQUE,title TEXT DEFAULT '',show_requests INTEGER DEFAULT 1,interval_seconds INTEGER DEFAULT 15,revision INTEGER DEFAULT 1);
CREATE TABLE tv_slides(id INTEGER PRIMARY KEY,event_id INTEGER,filename TEXT,label TEXT,mime TEXT,position INTEGER,visible INTEGER DEFAULT 1);
CREATE TABLE requests(id INTEGER PRIMARY KEY,event_id INTEGER,title TEXT,artist TEXT,status TEXT,created_at INTEGER,artwork_url TEXT,store_url TEXT,note TEXT,requester_name TEXT);
CREATE TABLE request_submitters(request_id INTEGER PRIMARY KEY,guest_key TEXT);
CREATE TABLE votes(request_id INTEGER,voter_key TEXT,direction INTEGER);
CREATE TABLE admin_sessions(token_hash TEXT,csrf_token TEXT,expires_at INTEGER);
INSERT INTO events VALUES(1,'Portal Name','','',1,1,1,0),(2,'Other Event','','',2,0,0,0);
INSERT INTO requests VALUES(1,1,'Song A','Artist','pending',1,'https://is1-ssl.mzstatic.com/image/test.jpg','https://music.apple.com/us/album/test','SECRET NOTE','PRIVATE NAME'),(2,1,'Song B','Artist','accepted',2,'','','',''),(3,1,'Declined Song','Artist','declined',3,'','','',''),(4,2,'Other Event Song','Artist','pending',4,'','','','');
INSERT INTO request_submitters VALUES(1,'guest-a'),(2,'guest-a'),(3,'guest-b'),(4,'guest-c');
INSERT INTO votes VALUES(1,'guest-a',1),(1,'guest-b',1);
"); sql('INSERT INTO admin_sessions VALUES(?,?,?)',[hash('sha256',str_repeat('a',64)),'csrf-test',time()+3600]); echo 'ready';`});
assert.equal(setup.text,'ready');
async function run(code){const result=await php.run({code:`<?php require '/app/functions.php'; require '/app/event_controls.php';require '/app/schedule.php';require '/app/request_queue.php';$path='/unused';$method='GET';require '/app/tv.php';${code}`});if(result.errors)throw Error(result.errors);return result;}
const settings=JSON.parse((await run('echo json_encode(tv_settings(1));')).text);
assert.equal(settings.title,'');assert.equal(settings.show_requests,true);assert.equal(settings.interval_seconds,15);
const token=settings.url.split('/').pop();assert.match(token,/^[a-f0-9]{64}$/);
let board=JSON.parse((await run(`echo json_encode(tv_board(tv_public('${token}')));`)).text);
assert.equal(board.requests.find(s=>s.id===1).store_url,'https://music.apple.com/us/album/test');
assert.ok(!('store_url' in board.requests.find(s=>s.id===2)));
assert.equal(board.title,'Portal Name');assert.equal(board.guest_count,2);assert.equal(board.request_count,3);assert.equal(board.requests.length,2);assert.equal(board.requests_open,true);
assert.equal(board.requests.find(s=>s.id===1).votes,2);assert.ok(!JSON.stringify(board).includes('PRIVATE'));assert.ok(!JSON.stringify(board).includes('SECRET'));assert.ok(!JSON.stringify(board).includes('guest-a'));assert.ok(!JSON.stringify(board).includes('Other Event Song'));
assert.equal((await run(`tv_change(1,['revision'=>1,'title'=>'Custom title','show_requests'=>false,'interval_seconds'=>10]);echo 'saved';`)).text,'saved');
board=JSON.parse((await run(`echo json_encode(tv_board(tv_public('${token}')));`)).text);assert.equal(board.title,'Custom title');assert.equal(board.show_requests,false);assert.equal(board.interval_seconds,10);
assert.match((await run(`tv_change(1,['revision'=>1,'title'=>'Stale','show_requests'=>true,'interval_seconds'=>15]);`)).text,/another device/);
assert.match((await run(`tv_change(1,['revision'=>2,'title'=>'Bad','show_requests'=>true,'interval_seconds'=>0]);`)).text,/between 5 and 300/);
await run(`tv_change(1,['revision'=>2,'title'=>'','show_requests'=>true,'interval_seconds'=>15]);sql("UPDATE events SET name='Synced portal name' WHERE id=1");`);
board=JSON.parse((await run(`echo json_encode(tv_board(tv_public('${token}')));`)).text);assert.equal(board.title,'Synced portal name');
await run(`sql("INSERT INTO tv_slides VALUES(1,1,'a.png','First','image/png',0,1),(2,1,'b.jpg','Second','image/jpeg',1,1),(3,2,'c.jpg','Other','image/jpeg',0,1)");tv_change(1,['revision'=>3,'action'=>'down','slide_id'=>1]);`);
let slides=JSON.parse((await run('echo json_encode(tv_settings(1));')).text);assert.deepEqual(slides.slides.map(s=>s.id),[2,1]);
assert.match((await run("tv_change(1,['revision'=>4,'action'=>'delete','slide_id'=>3]);")).text,/Slide not found/);
await run("tv_change(1,['revision'=>4,'action'=>'visibility','slide_id'=>2,'visible'=>false]);");board=JSON.parse((await run(`echo json_encode(tv_board(tv_public('${token}')));`)).text);assert.deepEqual(board.slides.map(s=>s.id),[1]);
await run("sql('UPDATE events SET is_active=0 WHERE id=1');sql('UPDATE events SET is_active=1,requests_open=1 WHERE id=2');");board=JSON.parse((await run(`echo json_encode(tv_board(tv_public('${token}')));`)).text);assert.equal(board.requests_open,false);assert.equal(board.title,'Synced portal name');
php.writeFile('/app/invalid.png','<?php echo "bad";');assert.match((await run("tv_image_info('/app/invalid.png');")).text,/Upload a JPEG or PNG/);
php.writeFile('/app/pixel.png',Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=','base64'));
assert.deepEqual(JSON.parse((await run("echo json_encode(tv_image_info('/app/pixel.png'));")).text),['image/png','.png']);

php.writeFile('/app/router.php',`<?php require '/app/functions.php';require '/app/event_controls.php';require '/app/schedule.php';require '/app/request_queue.php';$path=parse_url($_SERVER['REQUEST_URI'],PHP_URL_PATH);$method=$_SERVER['REQUEST_METHOD'];require '/app/tv.php';`);
async function route(url,method='GET',body,headers={}) {
 return php.run({scriptPath:'/app/router.php',relativeUri:url,method,headers:{'Content-Type':'application/json',Cookie:'dj_admin='+'a'.repeat(64),'X-CSRF-Token':'csrf-test',...headers},body:body===undefined?undefined:new TextEncoder().encode(JSON.stringify(body)),$_SERVER:{REQUEST_URI:url,REQUEST_METHOD:method,HTTPS:'on',REMOTE_ADDR:'192.0.2.1'}});
}
assert.equal((await route('/api/admin/events/1/tv','GET',undefined,{Cookie:''})).httpStatusCode,401);
assert.equal((await route('/api/admin/events/1/tv','POST',{}, {'X-CSRF-Token':'wrong'})).httpStatusCode,403);
assert.equal((await route('/api/admin/events/999/tv')).httpStatusCode,404);
assert.equal((await route('/api/tv/'+'f'.repeat(64))).httpStatusCode,404);
assert.equal((await route('/api/tv/'+token+'/slides/3')).httpStatusCode,404);
assert.equal((await route('/api/tv/'+token,'GET',undefined,{Cookie:''})).httpStatusCode,200);
assert.equal((await route('/api/admin/events/1/tv','GET')).httpStatusCode,200);

const boundary='TVtestBoundary';
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=','base64');
const multipart=Buffer.concat([Buffer.from('--'+boundary+'\r\nContent-Disposition: form-data; name="revision"\r\n\r\n5\r\n--'+boundary+'\r\nContent-Disposition: form-data; name="label"\r\n\r\nUpload fixture\r\n--'+boundary+'\r\nContent-Disposition: form-data; name="slide"; filename="test.png"\r\nContent-Type: image/png\r\n\r\n'),png,Buffer.from('\r\n--'+boundary+'--\r\n')]);
const uploaded=await php.run({scriptPath:'/app/router.php',relativeUri:'/api/admin/events/1/tv/upload',method:'POST',headers:{Cookie:'dj_admin='+'a'.repeat(64),'X-CSRF-Token':'csrf-test','Content-Type':'multipart/form-data; boundary='+boundary},body:multipart,$_SERVER:{REQUEST_URI:'/api/admin/events/1/tv/upload',REQUEST_METHOD:'POST',HTTPS:'on'}});
assert.equal(uploaded.httpStatusCode,200,uploaded.text);const uploadedSlide=JSON.parse(uploaded.text).slides.find(s=>s.label==='Upload fixture');assert.ok(uploadedSlide);
const media=await route(uploadedSlide.url);assert.equal(media.httpStatusCode,200);assert.equal(Buffer.compare(Buffer.from(media.bytes),png),0);
const ctx={};vm.createContext(ctx);vm.runInContext(read('static/tv-playlist.js'),ctx);const playlist=new ctx.TVPlaylist();
assert.equal(playlist.update(['requests'],15,0),'requests');assert.equal(playlist.tick(14999),false);assert.equal(playlist.tick(15000),true);
playlist.update(['requests','image:1','image:2'],15,16000);assert.equal(playlist.deadline,30000);playlist.tick(30000);assert.equal(playlist.current,'image:1');
playlist.update(['requests','image:1','image:2','image:3'],15,31000);assert.equal(playlist.current,'image:1');assert.equal(playlist.deadline,45000);
playlist.tick(45000);assert.equal(playlist.current,'image:2');playlist.update(['image:3'],10,46000);assert.equal(playlist.current,'image:3');playlist.update([],10,47000);assert.equal(playlist.current,null);
console.log('PASS: PHP syntax; defaults/title sync; privacy/event isolation; distinct submitters; vote counts; stale edits; upload content validation; slide ordering/visibility; closed-event QR state; rotation and live playlist changes.');
