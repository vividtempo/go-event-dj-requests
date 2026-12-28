<?php
declare(strict_types=1);
if (!function_exists('sql')) { http_response_code(404); exit; }

function tip_intent_params(array $tip): array {
    $meta=['ged_tip_id'=>$tip['id'],'ged_event_id'=>(string)$tip['event_id']];
    if (!empty($tip['request_id'])) $meta['ged_request_id']=(string)$tip['request_id'];
    // These are immediate card/wallet tips, with no saved card or off-session charge.
    return ['amount'=>(int)$tip['amount'],'currency'=>'usd','metadata'=>$meta,
        'description'=>'Optional tip for Go Event DJ',
        'allowed_payment_method_types'=>['card','link','amazon_pay','cashapp']];
}
function tip_intent_valid(array $tip,array $intent): bool {
    return ($intent['livemode']??null)===(bool)$tip['livemode']
        && ($intent['currency']??'')==='usd' && ($intent['amount']??null)===(int)$tip['amount']
        && ($intent['metadata']['ged_tip_id']??'')===$tip['id']
        && ($intent['metadata']['ged_event_id']??'')===(string)$tip['event_id']
        && ($intent['metadata']['ged_request_id']??'')===(empty($tip['request_id'])?'':(string)$tip['request_id'])
        && (!$tip['payment_intent'] || $tip['payment_intent']===($intent['id']??''));
}
function tip_intent_create(array $tip): array {
    $stripe=tip_stripe();
    // Always retrieve an attached intent, including after a long authentication/redirect.
    if ($tip['payment_intent']) $intent=$stripe->paymentIntents->retrieve($tip['payment_intent'],[]);
    else {
        if ((int)$tip['created_at']<time()-3540) err(409,'This tip session has expired. Close and start again.');
        $intent=$stripe->paymentIntents->create(tip_intent_params($tip),['idempotency_key'=>'ged-express-'.$tip['id']]);
    }
    if (!tip_intent_valid($tip,$intent->toArray())) throw new RuntimeException('Payment attribution mismatch');
    sql('UPDATE tips SET payment_intent=? WHERE id=? AND (payment_intent IS NULL OR payment_intent=?)',[$intent->id,$tip['id'],$intent->id]);
    if ($intent->status==='succeeded') {
        $tip['payment_intent']=$intent->id;tip_intent_reconcile($tip);
        return ['tip_id'=>$tip['id'],'status'=>'paid'];
    }
    $status=match($intent->status) {'processing','requires_capture'=>'processing','canceled'=>'canceled',default=>'open'};
    return ['tip_id'=>$tip['id'],'status'=>$status,'flow'=>'express','client_secret'=>$status==='open'?$intent->client_secret:null];
}
function tip_intent_reconcile(array $tip,?string $disputeId=null): void {
    if ((bool)$tip['livemode']!==tip_live()) throw new RuntimeException('Payment mode mismatch');
    $stripe=tip_stripe();
    $intent=$stripe->paymentIntents->retrieve($tip['payment_intent'],['expand'=>['latest_charge']])->toArray();
    if (!tip_intent_valid($tip,$intent)) throw new RuntimeException('Payment attribution mismatch');
    if (($intent['status']??'')==='succeeded' && ($intent['amount_received']??0)!==(int)$tip['amount']) throw new RuntimeException('Payment amount received mismatch');
    $status=match($intent['status']??'') {'succeeded'=>'paid','canceled'=>'canceled','processing'=>'processing',default=>'pending'};
    $charge=$intent['latest_charge']??null;$refunded=0;$dispute='';
    if (is_array($charge)) {
        $refunded=(int)($charge['amount_refunded']??0);
        if ($disputeId) {
            $d=$stripe->disputes->retrieve($disputeId,[])->toArray();
            if (($d['payment_intent']??'')!==$intent['id']) throw new RuntimeException('Dispute attribution mismatch');
            $dispute=$d['status'];
        } elseif (!empty($charge['disputed'])) {
            // Without webhook events, poll the canonical dispute state too.
            foreach ($stripe->disputes->all(['payment_intent'=>$intent['id'],'limit'=>1])->data as $d) $dispute=$d->status;
            if ($dispute==='') $dispute='needs_review';
        }
    }
    // Atomic, monotonic update: a late pending response cannot erase a confirmed tip.
    sql("UPDATE tips SET status=CASE WHEN paid_at IS NOT NULL THEN 'paid' ELSE ? END,
        paid_at=COALESCE(paid_at,?),refunded_amount=GREATEST(refunded_amount,?),dispute_status=? WHERE id=? AND payment_intent=?",
        [$status,$status==='paid'?time():null,$refunded,$dispute,$tip['id'],$intent['id']]);
}
function tip_sync_schema(): void {
    db()->exec(file_get_contents(__DIR__.'/../migrations/005-tip-reconciliation.sql'));
}
function tip_sync_one(array $tip): bool {
    // Atomic claim prevents guest polling and cron from repeatedly hitting Stripe.
    sql('INSERT IGNORE INTO tip_reconciliation(tip_id,checked_at) VALUES(?,0)',[$tip['id']]);
    if (!sql('UPDATE tip_reconciliation SET checked_at=? WHERE tip_id=? AND checked_at<?',[time(),$tip['id'],time()-5])->rowCount()) return false;
    if ($tip['payment_intent'] && !$tip['checkout_session']) tip_intent_reconcile($tip);
    elseif ($tip['checkout_session']) tip_reconcile($tip['id']);
    else tip_intent_create($tip); // Recover a create response lost before persisting its ID.
    return true;
}
function tip_recovery_empty(): bool {
    return sql('SELECT 1 FROM tips WHERE livemode=? AND created_at>? LIMIT 1',
        [(int)tip_live(),time()-180*86400])->fetchColumn()===false;
}
function tip_sync_batch(): array {
    tip_require_ready();$live=(int)tip_live();$now=time();$done=0;$failed=0;
    $rows=sql("SELECT t.* FROM tips t LEFT JOIN tip_reconciliation r ON r.tip_id=t.id
        WHERE t.livemode=? AND (t.payment_intent IS NOT NULL OR t.checkout_session IS NOT NULL OR t.created_at>?)
        AND COALESCE(r.checked_at,0)<? AND t.created_at>?
        ORDER BY COALESCE(r.checked_at,0),t.created_at LIMIT 100",[$live,$now-3540,$now-60,$now-180*86400])->fetchAll();
    foreach ($rows as $tip) {
        try { if(tip_sync_one($tip))$done++; }
        catch(Throwable $e){$failed++;error_log('Tip reconciliation failed for '.$tip['id'].': '.get_class($e));}
    }
    return ['checked'=>$done,'failed'=>$failed];
}
