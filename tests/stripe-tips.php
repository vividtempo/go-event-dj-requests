<?php
declare(strict_types=1);
require __DIR__.'/../private/stripe-php/init.php';
class TestHttpError extends RuntimeException {}
function err(int $status,string $msg): never { throw new TestHttpError($msg,$status); }
function conf(): array {return $GLOBALS['cfg'];}
function guest(): string {return str_repeat('a',64);}
function iphash(): string {return str_repeat('b',64);}
function rate(string $who,string $action,int $limit,int $window): void {}
function active(): ?array {return $GLOBALS['active'];}
function clean(mixed $v,int $max,bool $required=true): string {if(!is_string($v)||strlen($v)>$max)err(400,'Invalid name');return trim($v);}
function db(): PDO {return $GLOBALS['pdo'];}
function sql(string $q,array $args=[]): PDOStatement {
    $q=str_replace([' FOR UPDATE','INSERT IGNORE','GREATEST('],['','INSERT OR IGNORE','MAX('],$q);
    $q=str_replace('ON DUPLICATE KEY UPDATE last_seen=?,table_tent=MAX(table_tent,?),tip_opened=MAX(tip_opened,?)',
        'ON CONFLICT(event_id,guest_key) DO UPDATE SET last_seen=?,table_tent=MAX(table_tent,?),tip_opened=MAX(tip_opened,?)',$q);
    $s=db()->prepare($q);foreach($args as $i=>$v)$s->bindValue($i+1,$v,is_int($v)?PDO::PARAM_INT:($v===null?PDO::PARAM_NULL:PDO::PARAM_STR));$s->execute();return $s;
}
function tx(callable $fn): mixed {db()->beginTransaction();try{$r=$fn();db()->commit();return $r;}catch(Throwable $e){db()->rollBack();throw $e;}}
function check(bool $ok,string $message): void {if(!$ok)throw new RuntimeException($message);$GLOBALS['checks']++;}
function rejects(callable $fn,int $code): void {try{$fn();throw new RuntimeException('Expected rejection');}catch(TestHttpError $e){check($e->getCode()===$code,'wrong rejection');}}
$checks=0;
$cfg=['app_secret'=>str_repeat('s',64),'base_url'=>'https://requests.example.com','stripe'=>[
    'enabled'=>true,'publishable_key'=>'pk_test_fixture','secret_key'=>'sk_test_fixture','webhook_secret'=>'whsec_fixture','tax_mode'=>'none']];
$active=['id'=>1];
$pdo=new PDO('sqlite::memory:',null,null,[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION,PDO::ATTR_DEFAULT_FETCH_MODE=>PDO::FETCH_ASSOC]);
$pdo->exec("CREATE TABLE tips(id TEXT PRIMARY KEY,livemode INTEGER DEFAULT 0,event_id INTEGER,guest_key TEXT,attempt_key TEXT,request_id INTEGER,guest_name TEXT,amount INTEGER,currency TEXT DEFAULT 'usd',status TEXT DEFAULT 'created',checkout_session TEXT UNIQUE,payment_intent TEXT UNIQUE,refunded_amount INTEGER DEFAULT 0,dispute_status TEXT DEFAULT '',created_at INTEGER,paid_at INTEGER,UNIQUE(event_id,guest_key,attempt_key));
CREATE TABLE stripe_webhook_events(id TEXT PRIMARY KEY,processed_at INTEGER);
CREATE TABLE tip_reconciliation(tip_id TEXT PRIMARY KEY,checked_at INTEGER DEFAULT 0);
CREATE TABLE guest_event_visits(event_id INTEGER,guest_key TEXT,first_seen INTEGER,last_seen INTEGER,table_tent INTEGER DEFAULT 0,tip_opened INTEGER DEFAULT 0,PRIMARY KEY(event_id,guest_key));
CREATE TABLE guest_presence(event_id INTEGER,guest_key TEXT,last_seen INTEGER);
CREATE TABLE requests(id INTEGER PRIMARY KEY,event_id INTEGER,requester_name TEXT DEFAULT '');
CREATE TABLE request_submitters(request_id INTEGER PRIMARY KEY,guest_key TEXT);");
class FixtureHttp implements \Stripe\HttpClient\ClientInterface {
    public array $sessions=[];public array $params=[];public array $intents=[];public array $disputes=[];public array $keys=[];
    public function request($method,$url,$headers,$params,$hasFile,$apiMode='v1',$maxNetworkRetries=null) {
        $path=parse_url($url,PHP_URL_PATH);
        if($method==='post'&&$path==='/v1/checkout/sessions') {
            $this->params[]=$params;$this->keys[]=$headers;
            $id='cs_test_'.count($this->sessions);
            $s=['id'=>$id,'object'=>'checkout.session','livemode'=>false,'mode'=>'payment','status'=>'open','payment_status'=>'unpaid','currency'=>'usd',
                'amount_total'=>$params['line_items'][0]['price_data']['unit_amount'],'client_reference_id'=>$params['client_reference_id'],
                'metadata'=>$params['metadata'],'client_secret'=>'fixture_secret','payment_intent'=>null];$this->sessions[$id]=$s;
        } elseif($method==='post'&&$path==='/v1/payment_intents') {
            $this->params[]=$params;$this->keys[]=$headers;$id='pi_express_'.count($this->intents);
            $s=['id'=>$id,'object'=>'payment_intent','livemode'=>tip_live(),'status'=>'requires_payment_method','currency'=>'usd',
                'amount'=>(int)$params['amount'],'amount_received'=>0,'metadata'=>$params['metadata'],'client_secret'=>'fixture_secret','latest_charge'=>null];$this->intents[$id]=$s;
        } elseif(str_starts_with($path,'/v1/checkout/sessions/')) $s=$this->sessions[basename($path)];
        elseif(str_starts_with($path,'/v1/payment_intents/')) $s=$this->intents[basename($path)];
        elseif(str_starts_with($path,'/v1/disputes/')) $s=$this->disputes[basename($path)];
        else throw new RuntimeException('Unexpected Stripe call '.$url);
        return [json_encode($s),200,[]];
    }
}
$http=new FixtureHttp();\Stripe\ApiRequestor::setHttpClient($http);
require __DIR__.'/../private/stripe_tips.php';
check(tip_ready(),'sandbox readiness');
$cfg['stripe']['secret_key']='sk_live_fixture';check(!tip_ready(),'live key must be rejected');$cfg['stripe']['secret_key']='sk_test_fixture';
foreach([0,99,50001,5.5,'500',null,-1] as $bad)rejects(fn()=>tip_amount($bad),400);
check(tip_amount(500)===500,'valid amount');
$_SERVER['HTTP_X_TIP_TOKEN']='forged';rejects(fn()=>tip_write_guard(),403);
$_SERVER['HTTP_X_TIP_TOKEN']=tip_csrf(guest());$_SERVER['HTTP_ORIGIN']='https://evil.example';rejects(fn()=>tip_write_guard(),403);
$_SERVER['HTTP_ORIGIN']=$cfg['base_url'];check(tip_write_guard()===guest(),'valid csrf');
sql('INSERT INTO requests(id,event_id) VALUES(77,1)');
$data=['event_id'=>1,'amount'=>500,'attempt_key'=>str_repeat('1',32),'guest_name'=>'Sam','request_id'=>77];
rejects(fn()=>tip_create([...$data,'request_id'=>999],guest()),400);
$first=tip_create($data,guest());$second=tip_create($data,guest());
check($first===$second,'retry must reuse session');check(count($http->params)===1,'only one provider creation');
$params=$http->params[0];check($params['ui_mode']==='embedded_page'&&$params['redirect_on_completion']==='never','embedded flow');
check($params['automatic_tax']['enabled']==='false','SDK serializes no-tax setting');
check($params['metadata']['ged_request_id']==='77','request attribution in Stripe');
check(!isset($params['payment_intent_data']['setup_future_usage']),'no off-session setup');
check(str_contains(json_encode($http->keys),'ged-tip-'.$first['tip_id']),'Stripe idempotency key present');
rejects(fn()=>tip_create([...$data,'amount'=>600],guest()),409);
rejects(fn()=>tip_create([...$data,'event_id'=>2,'request_id'=>null],guest()),409);
$id=$first['tip_id'];$sid='cs_test_0';
$s=&$http->sessions[$sid];$s['payment_intent']='pi_fixture';
$http->intents['pi_fixture']=['id'=>'pi_fixture','object'=>'payment_intent','livemode'=>false,'metadata'=>['ged_tip_id'=>$id],'latest_charge'=>['id'=>'ch_fixture','amount_refunded'=>0]];
function deliver(string $eid,string $type,array $object,bool $live=false): void {
    $raw=json_encode(['id'=>$eid,'object'=>'event','type'=>$type,'livemode'=>$live,'data'=>['object'=>$object]]);
    $ts=time();$sig='t='.$ts.',v1='.hash_hmac('sha256',$ts.'.'.$raw,'whsec_fixture');tip_webhook($raw,$sig);
}
rejects(fn()=>tip_webhook('{}','t=1,v1=forged'),400);
rejects(fn()=>deliver('evt_live','checkout.session.completed',$s,true),400);
deliver('evt_pending','checkout.session.completed',$s);
check(sql('SELECT paid_at FROM tips WHERE id=?',[$id])->fetchColumn()===null,'unpaid completion does not count');
$s['payment_status']='paid';$s['status']='complete';deliver('evt_paid','checkout.session.completed',$s);deliver('evt_paid','checkout.session.completed',$s);
check((int)sql('SELECT COUNT(*) FROM stripe_webhook_events WHERE id=?',['evt_paid'])->fetchColumn()===1,'duplicate webhook recorded once');
check(sql('SELECT paid_at FROM tips WHERE id=?',[$id])->fetchColumn()!==null,'payment recorded');
$old=$s;$old['payment_status']='unpaid';$old['status']='expired';deliver('evt_old','checkout.session.expired',$old);
check(sql('SELECT status FROM tips WHERE id=?',[$id])->fetchColumn()==='paid','stale webhook cannot regress payment');
$http->intents['pi_fixture']['latest_charge']['amount_refunded']=200;
deliver('evt_refund','charge.refunded',['payment_intent'=>'pi_fixture']);deliver('evt_refund2','charge.refunded',['payment_intent'=>'pi_fixture','amount_refunded'=>0]);
check((int)sql('SELECT refunded_amount FROM tips WHERE id=?',[$id])->fetchColumn()===200,'canonical partial refund, no double subtraction');
$http->disputes['dp_fixture']=['id'=>'dp_fixture','object'=>'dispute','payment_intent'=>'pi_fixture','status'=>'won'];
deliver('evt_dispute_old','charge.dispute.created',['id'=>'dp_fixture','payment_intent'=>'pi_fixture']);
check(sql('SELECT dispute_status FROM tips WHERE id=?',[$id])->fetchColumn()==='won','old dispute event reads current state');
$s['amount_total']=700;
try{deliver('evt_mismatch','checkout.session.completed',$s);throw new LogicException('Expected mismatch');}catch(RuntimeException $e){check($e->getMessage()==='Payment attribution mismatch','reject mismatched amount');}
check(!sql('SELECT id FROM stripe_webhook_events WHERE id=?',['evt_mismatch'])->fetch(),'failed event not acknowledged');$s['amount_total']=500;
tip_visit(1,guest(),true);tip_visit(1,guest(),false,true);tip_visit(1,guest());
sql('INSERT INTO requests(id,event_id) VALUES(1,1)');sql('INSERT INTO request_submitters VALUES(1,?)',[guest()]);
$a=tip_analytics(1);check($a['visits']['browsers']===1&&$a['visits']['tip_openers']===1&&$a['visits']['qr_browsers']===1,'deduplicated funnel');
check($a['qr_requesters']===1&&$a['guests'][0]['requests']===1,'guest request attribution');
check($a['totals']['gross']===500&&$a['totals']['refunded']===200&&$a['totals']['confirmed_tips']===1,'money totals');
check(!isset($a['guests'][0]['guest_key']),'internal browser identity not exposed');
$rows=[['id'=>77],['id'=>1]];tip_mark_requests($rows,1);
check($rows[0]['has_tip']&&!$rows[1]['has_tip'],'only confirmed tipped song receives indicator');
check($a['summary']['requests']===2&&$a['summary']['tipped_requests']===1,'event request summary');
check($a['requesters'][0]['guest_number']===1,'ranking identity matches queue');
$cfg['stripe']['checkout_flow']='express';unset($cfg['stripe']['webhook_secret']);
check(tip_ready(),'express does not require a webhook');
$edata=[...$data,'attempt_key'=>str_repeat('2',32)];$efirst=tip_create($edata,guest());$ecount=count($http->params);
check(tip_create($edata,guest())===$efirst&&count($http->params)===$ecount,'express retries reuse one intent');
$ep=$http->params[array_key_last($http->params)];
check(!isset($ep['receipt_email'])&&!isset($ep['customer'])&&!isset($ep['setup_future_usage']),'no mandatory email, customer or saved payment');
check($ep['allowed_payment_method_types']===['card','link','amazon_pay','cashapp'],'requested wallet and card methods');
check(!isset($ep['automatic_payment_methods']),'allowlist cannot be combined with automatic payment methods');
$etip=sql('SELECT * FROM tips WHERE id=?',[$efirst['tip_id']])->fetch();$eid=$etip['payment_intent'];
check($etip['checkout_session']===null&&$efirst['flow']==='express','direct PaymentIntent');
tip_sync_one($etip);check(sql('SELECT paid_at FROM tips WHERE id=?',[$etip['id']])->fetchColumn()===null,'pending is never paid');
check(!tip_sync_one($etip),'status verification is throttled');
$http->intents[$eid]['status']='succeeded';$http->intents[$eid]['amount_received']=500;
rejects(fn()=>deliver('evt_no_secret','payment_intent.succeeded',$http->intents[$eid]),503);
$cfg['stripe']['webhook_secret']='whsec_fixture';
try{deliver('evt_wrong_intent','payment_intent.succeeded',array_replace($http->intents[$eid],['id'=>'pi_wrong']));throw new LogicException('wrong intent accepted');}
catch(RuntimeException $e){check($e->getMessage()==='Payment attribution mismatch','wrong intent rejected');}
check(!sql('SELECT id FROM stripe_webhook_events WHERE id=?',['evt_wrong_intent'])->fetch(),'wrong intent not acknowledged');
deliver('evt_direct','payment_intent.succeeded',$http->intents[$eid]);
deliver('evt_direct','payment_intent.succeeded',$http->intents[$eid]);
check(sql('SELECT paid_at FROM tips WHERE id=?',[$etip['id']])->fetchColumn()!==null,'direct webhook confirms tip without browser');
check((int)sql('SELECT COUNT(*) FROM stripe_webhook_events WHERE id=?',['evt_direct'])->fetchColumn()===1,'direct webhook idempotent');
unset($cfg['stripe']['webhook_secret']);
tip_intent_reconcile($etip);tip_intent_reconcile($etip);
check(sql('SELECT paid_at FROM tips WHERE id=?',[$etip['id']])->fetchColumn()!==null,'verified success is recorded without webhook');
check(tip_create($edata,guest())['status']==='paid','paid intent cannot be created again');
foreach(['amount'=>501,'amount_received'=>499,'livemode'=>true,'currency'=>'eur'] as $field=>$bad){
    $before=$http->intents[$eid][$field];$http->intents[$eid][$field]=$bad;
    try{tip_intent_reconcile($etip);throw new LogicException('Mismatch was accepted');}catch(RuntimeException $e){check(str_contains($e->getMessage(),'mismatch'),'reject tampered '.$field);}
    $http->intents[$eid][$field]=$before;
}
$http->intents[$eid]['metadata']['ged_event_id']='999';
try{tip_intent_reconcile($etip);throw new LogicException('Mismatch accepted');}catch(RuntimeException $e){check($e->getMessage()==='Payment attribution mismatch','event attribution checked');}
$http->intents[$eid]['metadata']['ged_event_id']='1';
$cdata=[...$data,'attempt_key'=>str_repeat('3',32)];$cfirst=tip_create($cdata,guest());
$ctip=sql('SELECT * FROM tips WHERE id=?',[$cfirst['tip_id']])->fetch();$http->intents[$ctip['payment_intent']]['status']='canceled';
check(tip_create($cdata,guest())['status']==='canceled','canceled intent not silently replaced');
$lost=[...$data,'attempt_key'=>str_repeat('4',32)];$lfirst=tip_create($lost,guest());$ltip=sql('SELECT * FROM tips WHERE id=?',[$lfirst['tip_id']])->fetch();
$http->intents[$ltip['payment_intent']]['status']='succeeded';$http->intents[$ltip['payment_intent']]['amount_received']=500;
tip_sync_batch();check(sql('SELECT paid_at FROM tips WHERE id=?',[$ltip['id']])->fetchColumn()!==null,'background reconciliation records payment after browser closes');
unset($cfg['stripe']['checkout_flow']);$cfg['stripe']['webhook_secret']='whsec_fixture';
$cfg['stripe']['mode']='live';$cfg['stripe']['publishable_key']='pk_live_fixture';$cfg['stripe']['secret_key']='sk_live_fixture';
check(tip_keys_match($cfg['stripe']),'matching live key pair');
$liveSummary=tip_analytics(1);
check($liveSummary['summary']['total_tips']===0&&$liveSummary['summary']['tipped_requests']===0&&$liveSummary['guests']===[],'sandbox payments excluded from live analytics');
$rows=[['id'=>77]];tip_mark_requests($rows,1);check(!$rows[0]['has_tip'],'sandbox tip not marked in live queue');
$liveSession=$s;$liveSession['livemode']=true;
check(!tip_session_valid(sql('SELECT * FROM tips WHERE id=?',[$id])->fetch(),$liveSession),'live session cannot reconcile sandbox tip');
$cfg['stripe']['checkout_flow']='express';
check(tip_options()['flow']==='express'&&!tip_options()['sandbox'],'live advertises express checkout');
$liveData=[...$data,'attempt_key'=>str_repeat('5',32),'sandbox'=>false];
$liveFirst=tip_create($liveData,guest());
$liveTip=sql('SELECT * FROM tips WHERE id=?',[$liveFirst['tip_id']])->fetch();
check($liveFirst['flow']==='express'&&$liveTip['checkout_session']===null&&(int)$liveTip['livemode']===1,'live uses direct express payment');
$liveCount=count($http->params);
check(tip_create($liveData,guest())===$liveFirst&&count($http->params)===$liveCount,'live retries do not duplicate payment');
$liveIntent=&$http->intents[$liveTip['payment_intent']];
$liveIntent['status']='succeeded';$liveIntent['amount_received']=500;
tip_sync_one($liveTip);
check(tip_analytics(1)['summary']['total_tips']===500,'live express confirmation records only live tips');
rejects(fn()=>tip_create([...$liveData,'sandbox'=>true],guest()),409);
check(!tip_recovery_empty(),'recent paid tips remain eligible for reconciliation');
sql('UPDATE tips SET created_at=? WHERE livemode=1',[time()-181*86400]);
check(tip_recovery_empty(),'old tips and other modes cannot keep the container awake');
echo "$checks Stripe integration checks passed\n";
