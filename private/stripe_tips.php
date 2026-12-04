<?php
declare(strict_types=1);
if (!function_exists('sql')) { http_response_code(404); exit; }

function tip_config(): array {
    $c=conf()['stripe']??[];
    $file=tip_saved_config_file();
    if (is_file($file)) { $saved=require $file; if(is_array($saved))$c=array_replace($c,$saved); }
    return $c;
}
function tip_saved_config_file(): string {
    // Cloudways may nest the Git checkout. Always keep saved keys outside the actual webroot.
    $root=realpath($_SERVER['DOCUMENT_ROOT']??'');
    $dir=$root?dirname($root).'/private':__DIR__;
    return $dir.'/ged-stripe-sandbox.php';
}
function tip_sdk_file(): string {
    return is_file(__DIR__.'/vendor/autoload.php') ? __DIR__.'/vendor/autoload.php' : __DIR__.'/stripe-php/init.php';
}
function tip_ready(): bool {
    $c=tip_config();
    // This release deliberately accepts sandbox keys only.
    return ($c['enabled'] ?? false) === true
        && preg_match('/^pk_test_[A-Za-z0-9]+$/D', $c['publishable_key'] ?? '')
        && preg_match('/^(sk|rk)_test_[A-Za-z0-9]+$/D', $c['secret_key'] ?? '')
        && str_starts_with($c['webhook_secret'] ?? '', 'whsec_')
        && ($c['tax_mode'] ?? '') === 'none'
        && is_file(tip_sdk_file());
}
function tip_require_ready(): void {
    if (!tip_ready()) err(503,'Tips are not available yet.');
}
function tip_stripe(): \Stripe\StripeClient {
    if (!preg_match('/^(sk|rk)_test_[A-Za-z0-9]+$/D',tip_config()['secret_key']??'')) throw new RuntimeException('Sandbox key required');
    require_once tip_sdk_file();
    return new \Stripe\StripeClient(['api_key'=>tip_config()['secret_key'], 'max_network_retries'=>2]);
}
function tip_csrf(string $guest): string {
    return hash_hmac('sha256','tip:'.$guest,conf()['app_secret']);
}
function tip_write_guard(): string {
    $g=guest();
    if (!hash_equals(tip_csrf($g),$_SERVER['HTTP_X_TIP_TOKEN']??'')) err(403,'Refresh the page and try again.');
    $origin=$_SERVER['HTTP_ORIGIN']??'';
    if ($origin!=='' && $origin!==rtrim(conf()['base_url'],'/')) err(403,'Invalid origin.');
    return $g;
}
function tip_amount(mixed $value): int {
    if (!is_int($value) || $value<100 || $value>50000) err(400,'Choose a tip from $1 to $500.');
    return $value;
}
function tip_visit(int $id,string $guest,bool $tableTent=false,bool $opened=false): void {
    sql('INSERT INTO guest_event_visits(event_id,guest_key,first_seen,last_seen,table_tent,tip_opened) VALUES(?,?,?,?,?,?)
        ON DUPLICATE KEY UPDATE last_seen=?,table_tent=GREATEST(table_tent,?),tip_opened=GREATEST(tip_opened,?)',
        [$id,$guest,time(),time(),(int)$tableTent,(int)$opened,time(),(int)$tableTent,(int)$opened]);
}
function tip_options(): array {
    if (!tip_ready()) return ['enabled'=>false];
    $g=guest(); $e=active();
    return ['enabled'=>(bool)$e,'sandbox'=>true,'publishable_key'=>tip_config()['publishable_key'],
        'token'=>tip_csrf($g),'event_id'=>$e?(int)$e['id']:null,'suggested_amount'=>500,'min_amount'=>100,'max_amount'=>50000];
}
function tip_session_params(array $tip): array {
    $meta=['ged_tip_id'=>$tip['id'],'ged_event_id'=>(string)$tip['event_id']];
    if (!empty($tip['request_id'])) $meta['ged_request_id']=(string)$tip['request_id'];
    // Guest identity stays in GED, referenced by opaque tip ID in Stripe.
    return [
        'mode'=>'payment','ui_mode'=>'embedded_page','origin_context'=>'web',
        'integration_identifier'=>'embedded_web_0001',
        'redirect_on_completion'=>'never',
        'allowed_payment_method_types'=>['card','link'],
        'adaptive_pricing'=>['enabled'=>false],
        'automatic_tax'=>['enabled'=>false],
        'client_reference_id'=>$tip['id'],'metadata'=>$meta,
        'payment_intent_data'=>['metadata'=>$meta],
        'expires_at'=>(int)$tip['created_at']+3600,
        'line_items'=>[['quantity'=>1,'price_data'=>['currency'=>'usd','unit_amount'=>(int)$tip['amount'],
            'product_data'=>['name'=>'Tip Go Event DJ','description'=>'Enjoying the music? Leave an optional tip for tonight’s DJ. Thank you!']]]],
    ];
}
function tip_create(array $data,string $g): array {
    tip_require_ready();
    $amount=tip_amount($data['amount']??null);
    $attempt=$data['attempt_key']??'';
    if (!is_string($attempt)||!preg_match('/^[a-f0-9]{32}$/D',$attempt)) err(400,'Invalid payment attempt.');
    $eventId=$data['event_id']??null;
    if (!is_int($eventId)||$eventId<1) err(400,'Invalid event.');
    $name=clean($data['guest_name']??'',80,false);
    $requestId=$data['request_id']??null;
    if ($requestId!==null && (!is_int($requestId)||!sql('SELECT id FROM requests WHERE id=? AND event_id=?',[$requestId,$eventId])->fetch())) err(400,'Invalid song request.');
    $tip=sql('SELECT * FROM tips WHERE event_id=? AND guest_key=? AND attempt_key=?',[$eventId,$g,$attempt])->fetch();
    if (!$tip) {
        $e=active();
        if (!$e || (int)$e['id']!==$eventId) err(409,'The event has changed. Refresh before tipping.');
        tx(function() use ($g) { rate($g,'tip_create',12,600); rate(iphash(),'tip_ip',120,600); });
        sql('INSERT IGNORE INTO tips(id,event_id,guest_key,attempt_key,request_id,guest_name,amount,created_at) VALUES(?,?,?,?,?,?,?,?)',
            [bin2hex(random_bytes(16)),$eventId,$g,$attempt,$requestId,$name,$amount,time()]);
        $tip=sql('SELECT * FROM tips WHERE event_id=? AND guest_key=? AND attempt_key=?',[$eventId,$g,$attempt])->fetch();
    }
    if ((int)$tip['amount']!==$amount) err(409,'This payment attempt already has a different amount.');
    if (($tip['request_id']===null?null:(int)$tip['request_id'])!==$requestId) err(409,'This payment belongs to a different song request.');
    if ($tip['paid_at']) return ['tip_id'=>$tip['id'],'status'=>'paid'];
    if ((int)$tip['created_at']<time()-3540) err(409,'This tip session has expired. Close and start again.');
    // Reuse the same row, exact payload and Stripe idempotency key after timeout/retry.
    $stripe=tip_stripe();
    $session=$tip['checkout_session']
        ? $stripe->checkout->sessions->retrieve($tip['checkout_session'],[])
        : $stripe->checkout->sessions->create(tip_session_params($tip),['idempotency_key'=>'ged-tip-'.$tip['id']]);
    if ($session->livemode) throw new RuntimeException('Unexpected live session');
    sql('UPDATE tips SET checkout_session=? WHERE id=? AND (checkout_session IS NULL OR checkout_session=?)',[$session->id,$tip['id'],$session->id]);
    if ($session->status!=='open') return ['tip_id'=>$tip['id'],'status'=>$session->status];
    return ['tip_id'=>$tip['id'],'client_secret'=>$session->client_secret,'status'=>'open'];
}
function tip_session_valid(array $tip,array $s): bool {
    return ($s['livemode']??true)===false && ($s['mode']??'')==='payment'
        && ($s['currency']??'')==='usd' && ($s['amount_total']??null)===(int)$tip['amount']
        && ($s['client_reference_id']??'')===$tip['id']
        && ($s['metadata']['ged_tip_id']??'')===$tip['id']
        && ($s['metadata']['ged_event_id']??'')===(string)$tip['event_id']
        && (empty($tip['request_id']) || ($s['metadata']['ged_request_id']??'')===(string)$tip['request_id'])
        && (!$tip['checkout_session'] || $tip['checkout_session']===($s['id']??''));
}
function tip_reconcile(string $id,?string $sessionId=null,?string $disputeId=null): void {
    tx(function() use ($id,$sessionId,$disputeId) {
        $t=sql('SELECT * FROM tips WHERE id=? FOR UPDATE',[$id])->fetch();
        if (!$t) throw new RuntimeException('Unknown tip');
        $sid=$t['checkout_session']?:$sessionId;
        if (!$sid) throw new RuntimeException('Session is not attached yet');
        $stripe=tip_stripe();
        $s=$stripe->checkout->sessions->retrieve($sid,[])->toArray();
        if (!tip_session_valid($t,$s)) throw new RuntimeException('Payment attribution mismatch');
        $status=$s['payment_status']==='paid'?'paid':($s['status']==='expired'?'expired':'pending');
        $pi=$s['payment_intent']??null; $refunded=0; $dispute=$t['dispute_status'];
        if ($pi) {
            $intent=$stripe->paymentIntents->retrieve($pi,['expand'=>['latest_charge']])->toArray();
            if (($intent['livemode']??true)!==false || ($intent['metadata']['ged_tip_id']??'')!==$id) throw new RuntimeException('Payment intent mismatch');
            $charge=$intent['latest_charge']??null;
            if (is_array($charge)) $refunded=(int)($charge['amount_refunded']??0);
            if ($disputeId) {
                $d=$stripe->disputes->retrieve($disputeId,[])->toArray();
                if (($d['payment_intent']??'')!==$pi) throw new RuntimeException('Dispute attribution mismatch');
                $dispute=$d['status'];
            }
        }
        sql("UPDATE tips SET checkout_session=?,payment_intent=COALESCE(?,payment_intent),
            status=CASE WHEN paid_at IS NOT NULL THEN 'paid' ELSE ? END,
            paid_at=COALESCE(paid_at,?),refunded_amount=GREATEST(refunded_amount,?),dispute_status=? WHERE id=?",
            [$sid,$pi,$status,$status==='paid'?time():null,$refunded,$dispute,$id]);
    });
}
function tip_webhook(string $raw,string $signature): void {
    $c=tip_config();
    require_once tip_sdk_file();
    try { $event=\Stripe\Webhook::constructEvent($raw,$signature,$c['webhook_secret']??'')->toArray(); }
    catch (\UnexpectedValueException|\Stripe\Exception\SignatureVerificationException $e) { err(400,'Invalid webhook signature.'); }
    if (($event['livemode']??true)!==false) err(400,'Sandbox events only.');
    if (sql('SELECT id FROM stripe_webhook_events WHERE id=?',[$event['id']])->fetch()) return;
    $object=$event['data']['object']; $type=$event['type'];
    if (in_array($type,['checkout.session.completed','checkout.session.async_payment_succeeded','checkout.session.async_payment_failed','checkout.session.expired'],true)) {
        $id=$object['metadata']['ged_tip_id']??'';
        if ($id!=='') tip_reconcile($id,$object['id']);
    } elseif ($type==='charge.refunded'||str_starts_with($type,'charge.dispute.')) {
        $pi=$object['payment_intent']??null;
        if ($pi) {
            $intent=tip_stripe()->paymentIntents->retrieve($pi,[]);
            $id=$intent->metadata['ged_tip_id']??'';
            if ($id!=='') tip_reconcile($id,null,str_starts_with($type,'charge.dispute.')?$object['id']:null);
        }
    }
    // A failed reconciliation throws before acknowledgement so Stripe retries.
    sql('INSERT IGNORE INTO stripe_webhook_events(id,processed_at) VALUES(?,?)',[$event['id'],time()]);
}
function tip_analytics(int $eventId): array {
    $visits=sql('SELECT COUNT(*) AS browsers,COALESCE(SUM(table_tent),0) AS qr_browsers,COALESCE(SUM(tip_opened),0) AS tip_openers FROM guest_event_visits WHERE event_id=?',[$eventId])->fetch();
    $totals=sql("SELECT COUNT(*) AS confirmed_tips,COUNT(DISTINCT guest_key) AS tipping_browsers,
        COALESCE(SUM(amount),0) AS gross,COALESCE(SUM(refunded_amount),0) AS refunded,
        COALESCE(SUM(CASE WHEN dispute_status NOT IN ('','won','warning_closed') THEN amount-refunded_amount ELSE 0 END),0) AS disputed
        FROM tips WHERE event_id=? AND paid_at IS NOT NULL",[$eventId])->fetch();
    $qrRequests=sql('SELECT COUNT(DISTINCT v.guest_key) FROM guest_event_visits v JOIN request_submitters s ON s.guest_key=v.guest_key JOIN requests r ON r.id=s.request_id AND r.event_id=v.event_id WHERE v.event_id=? AND v.table_tent=1',[$eventId])->fetchColumn();
    $guests=sql("SELECT t.guest_key,COALESCE(MAX(NULLIF(t.guest_name,'')),
        (SELECT r.requester_name FROM requests r JOIN request_submitters s ON s.request_id=r.id WHERE r.event_id=t.event_id AND s.guest_key=t.guest_key AND r.requester_name<>'' ORDER BY r.id DESC LIMIT 1),'') AS guest_name,
        COUNT(*) AS tips,SUM(t.amount) AS gross,SUM(t.refunded_amount) AS refunded,
        (SELECT COUNT(*) FROM requests r JOIN request_submitters s ON s.request_id=r.id WHERE r.event_id=t.event_id AND s.guest_key=t.guest_key) AS requests
        FROM tips t WHERE t.event_id=? AND t.paid_at IS NOT NULL GROUP BY t.event_id,t.guest_key ORDER BY gross DESC LIMIT 100",[$eventId])->fetchAll();
    foreach ($guests as &$g) {
        $g['guest_ref']=substr(hash_hmac('sha256',$eventId.':'.$g['guest_key'],conf()['app_secret']),0,8);
        unset($g['guest_key']);
        foreach (['tips','gross','refunded','requests'] as $k) $g[$k]=(int)$g[$k];
    }
    return ['sandbox'=>true,'currency'=>'usd','visits'=>array_map('intval',$visits),'qr_requesters'=>(int)$qrRequests,
        'totals'=>array_map('intval',$totals),'guests'=>$guests];
}
