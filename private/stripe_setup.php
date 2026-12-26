<?php
declare(strict_types=1);
if(!function_exists('sql')){http_response_code(404);exit;}

function tip_install_sdk(): void {
    if(is_file(tip_sdk_file()))return;
    $archive=__DIR__.'/stripe-php-24.0.0.tar.gz';
    if(!is_file($archive)||!hash_equals('fa96358f3bed9f37e3d5bab8eed63fdcaa07db88aae9b24b44aa030d48263db5',hash_file('sha256',$archive)))throw new RuntimeException('SDK archive integrity check failed');
    $dir=__DIR__.'/stripe-install-'.bin2hex(random_bytes(8));
    if(!mkdir($dir,0700))throw new RuntimeException('SDK storage unavailable');
    $tar=new PharData($archive);$tar->extractTo($dir);
    if(!rename($dir.'/stripe-php-24.0.0',__DIR__.'/stripe-php-24.0.0'))throw new RuntimeException('SDK installation failed');
    rmdir($dir);
}
function tip_save_private(array $config): void {
    $path=tip_saved_config_file();$dir=dirname($path);
    if(!is_dir($dir)&&!mkdir($dir,0700,true))throw new RuntimeException('Private directory unavailable');
    $docroot=realpath($_SERVER['DOCUMENT_ROOT']??'');$real=realpath($dir);
    if($docroot&&($real===$docroot||str_starts_with($real,$docroot.'/')))throw new RuntimeException('Private directory is inside webroot');
    $tmp=tempnam($dir,'.stripe-');
    if($tmp===false)throw new RuntimeException('Private configuration unavailable');
    try {
        if(!chmod($tmp,0600)||file_put_contents($tmp,"<?php\nreturn ".var_export($config,true).";\n",LOCK_EX)===false||!rename($tmp,$path))throw new RuntimeException('Cannot save private configuration');
        if(function_exists('opcache_invalidate'))opcache_invalidate($path,true);
    }finally{if(is_file($tmp))unlink($tmp);}
}
function tip_setup_status(): array {
    $c=tip_config();
    $sync=null;
    if(tip_express())try{$sync=sql('SELECT started_at,finished_at,checked_count,failed_count FROM tip_reconciliation_runs WHERE id=1')->fetch()?:null;}catch(Throwable $e){}
    return ['enabled'=>tip_ready(),'sandbox'=>!tip_live(),'mode'=>tip_live()?'live':'test','account_name'=>$c['account_name']??'','account_id'=>$c['account_id']??'','has_publishable_key'=>!empty($c['publishable_key']),
        'has_secret_key'=>!empty($c['secret_key']),'has_webhook_secret'=>!empty($c['webhook_secret']),
        'flow'=>tip_express()?'express':'embedded','reconciliation'=>$sync,'webhook_url'=>rtrim(conf()['base_url'],'/').'/api/stripe/webhook'];
}
function tip_setup(array $data): array {
    if(!https())err(400,'Use the HTTPS app address to configure Stripe.');
    $c=tip_config();
    if(($data['action']??'')==='disable'){$c['enabled']=false;tip_save_private($c);return tip_setup_status();}
    $mode=$data['mode']??($c['mode']??'test');
    if(!in_array($mode,['test','live'],true))err(400,'Choose sandbox or live mode.');
    $changingMode=$mode!==($c['mode']??'test');
    if($changingMode){
        // Never reuse sandbox keys or a sandbox signing secret for live payments.
        foreach(['publishable_key','secret_key','webhook_secret','webhook_id','account_id','account_name'] as $key)unset($c[$key]);
    }
    $c['mode']=$mode;$live=$mode==='live';
    // Keep the tested wallet-first experience when switching payment modes.
    // Existing saved configurations switch only after setup succeeds.
    $c['checkout_flow']='express';
    foreach(['publishable_key','secret_key','webhook_secret'] as $key){
        $v=$data[$key]??'';if(!is_string($v)||strlen($v)>512)err(400,'Invalid key.');
        if(trim($v)!=='')$c[$key]=trim($v);
    }
    if(!tip_keys_match($c))err(400,$live?'Enter both Go Event DJ live keys (pk_live_ and rk_live_ or sk_live_).':'Enter both Go Event DJ sandbox keys.');
    if(!empty($c['webhook_secret'])&&!preg_match('/^whsec_[A-Za-z0-9]+$/D',$c['webhook_secret']))err(400,'Invalid webhook signing secret.');
    $base=rtrim(conf()['base_url']??'','/');
    if(!str_starts_with($base,'https://'))err(400,'Configure the app HTTPS address first.');
    tip_install_sdk();require_once tip_sdk_file();
    $client=new \Stripe\StripeClient(['api_key'=>$c['secret_key'],'stripe_version'=>'2026-11-18.endive','max_network_retries'=>0]);
    // Verify reconciliation access before changing the saved configuration.
    try {
        $client->paymentIntents->all(['limit'=>1]);
        $client->charges->all(['limit'=>1]);
        $client->disputes->all(['limit'=>1]);
    } catch (\Stripe\Exception\PermissionException $e) {
        err(400,'Express tips need Payment Intents Write, Charges and Refunds Read, and Payment Disputes Read on this Stripe key.');
    }
    if ($live) {
        $balance=$client->balance->retrieve([]);
        if((bool)$balance->livemode!==$live)err(400,'The key does not match the selected payment mode.');
    }
    $account=$client->accounts->retrieve();
    if(!$live&&$account->id!=='acct_1UinViB3Abgg1wNY')err(400,'Use the Go Event DJ sandbox account.');
    if($live&&!$account->charges_enabled)err(400,'Finish activating payments in the Go Event DJ Stripe account, then save again.');
    if(!empty($c['account_id'])&&$c['account_id']!==$account->id)err(400,'These keys belong to a different Stripe account. Use the account already connected to this app.');
    $c['account_id']=$account->id;
    $c['account_name']=$account->business_profile->name??$account->settings->dashboard->display_name??'Go Event DJ';
    db()->exec(file_get_contents(__DIR__.'/../migrations/003-stripe-tips.sql'));
    tip_mode_schema();
    tip_sync_schema();
    $c['tax_mode']='none';$c['enabled']=false;tip_save_private($c);
    if($live && empty($c['webhook_secret'])){
        $hook=$client->webhookEndpoints->create(['url'=>$base.'/api/stripe/webhook','api_version'=>'2026-11-18.endive',
            'description'=>$live?'Go Event DJ live tips':'Go Event DJ sandbox tips','metadata'=>['ged_integration'=>'embedded_tips'],
            'enabled_events'=>['checkout.session.completed','checkout.session.async_payment_succeeded','checkout.session.async_payment_failed','checkout.session.expired','charge.refunded','charge.dispute.created','charge.dispute.updated','charge.dispute.closed']],
            ['idempotency_key'=>'ged-tip-webhook-'.hash('sha256',$base.':'.$account->id.':'.$mode)]);
        $c['webhook_secret']=$hook->secret;$c['webhook_id']=$hook->id;
        tip_save_private($c);
    }
    $walletNote='';
    try{
        $host=parse_url($base,PHP_URL_HOST);$found=false;
        foreach($client->paymentMethodDomains->all(['domain_name'=>$host,'limit'=>100])->data as $domain){if($domain->domain_name===$host){$found=true;if(!$domain->enabled)$client->paymentMethodDomains->update($domain->id,['enabled'=>true]);break;}}
        if(!$found)$client->paymentMethodDomains->create(['domain_name'=>$host],['idempotency_key'=>'ged-tip-domain-'.hash('sha256',$host.':'.$account->id.':'.$mode)]);
    }catch(Throwable $e){$walletNote='Cards are ready. Wallet domain registration needs attention in Stripe payment method settings.';}
    $c['enabled']=true;tip_save_private($c);
    return tip_setup_status()+['message'=>$live?'Live tips are enabled. Guests can make real payments.':'Sandbox tips are enabled. Use test cards only.','wallet_note'=>$walletNote];
}
