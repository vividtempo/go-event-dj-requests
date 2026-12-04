<?php
declare(strict_types=1);
if(!function_exists('sql')){http_response_code(404);exit;}

function tip_install_sdk(): void {
    if(is_file(tip_sdk_file()))return;
    $archive=__DIR__.'/stripe-php-23.1.0.tar.gz';
    if(!is_file($archive)||!hash_equals('4e33bf6a59e8b148a3fa47541c3e81d8181e9d651c24f137074cde5f6fbc54db',hash_file('sha256',$archive)))throw new RuntimeException('SDK archive integrity check failed');
    $dir=__DIR__.'/stripe-install-'.bin2hex(random_bytes(8));
    if(!mkdir($dir,0700))throw new RuntimeException('SDK storage unavailable');
    $tar=new PharData($archive);$tar->extractTo($dir);
    if(!rename($dir.'/stripe-php-23.1.0',__DIR__.'/stripe-php'))throw new RuntimeException('SDK installation failed');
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
    return ['enabled'=>tip_ready(),'sandbox'=>true,'has_publishable_key'=>!empty($c['publishable_key']),
        'has_secret_key'=>!empty($c['secret_key']),'has_webhook_secret'=>!empty($c['webhook_secret']),
        'webhook_url'=>rtrim(conf()['base_url'],'/').'/api/stripe/webhook'];
}
function tip_setup(array $data): array {
    if(!https())err(400,'Use the HTTPS app address to configure Stripe.');
    $c=tip_config();
    if(($data['action']??'')==='disable'){$c['enabled']=false;tip_save_private($c);return tip_setup_status();}
    foreach(['publishable_key','secret_key','webhook_secret'] as $key){
        $v=$data[$key]??'';if(!is_string($v)||strlen($v)>512)err(400,'Invalid key.');
        if(trim($v)!=='')$c[$key]=trim($v);
    }
    if(!preg_match('/^pk_test_[A-Za-z0-9]+$/D',$c['publishable_key']??'')||!preg_match('/^(sk|rk)_test_[A-Za-z0-9]+$/D',$c['secret_key']??''))err(400,'Use the Go Event DJ sandbox test keys. Live keys are not accepted.');
    if(!empty($c['webhook_secret'])&&!preg_match('/^whsec_[A-Za-z0-9]+$/D',$c['webhook_secret']))err(400,'Invalid webhook signing secret.');
    $base=rtrim(conf()['base_url']??'','/');
    if(!str_starts_with($base,'https://'))err(400,'Configure the app HTTPS address first.');
    tip_install_sdk();require_once tip_sdk_file();
    $client=new \Stripe\StripeClient(['api_key'=>$c['secret_key'],'max_network_retries'=>0]);
    $balance=$client->balance->retrieve([]);
    if($balance->livemode)err(400,'Sandbox mode is required.');
    $account=$client->accounts->retrieve();
    if($account->id!=='acct_1UinViB3Abgg1wNY')err(400,'These keys belong to another account. Use Go Event DJ sandbox.');
    db()->exec(file_get_contents(__DIR__.'/../migrations/003-stripe-tips.sql'));
    $c['tax_mode']='none';$c['enabled']=false;tip_save_private($c);
    if(empty($c['webhook_secret'])){
        $hook=$client->webhookEndpoints->create(['url'=>$base.'/api/stripe/webhook','api_version'=>\Stripe\Util\ApiVersion::CURRENT,
            'description'=>'Go Event DJ sandbox tips','metadata'=>['ged_integration'=>'embedded_tips'],
            'enabled_events'=>['checkout.session.completed','checkout.session.async_payment_succeeded','checkout.session.async_payment_failed','checkout.session.expired','charge.refunded','charge.dispute.created','charge.dispute.updated','charge.dispute.closed']],
            ['idempotency_key'=>'ged-tip-webhook-'.hash('sha256',$base.':'.$account->id)]);
        $c['webhook_secret']=$hook->secret;$c['webhook_id']=$hook->id;
        tip_save_private($c);
    }
    $walletNote='';
    try{
        $host=parse_url($base,PHP_URL_HOST);$found=false;
        foreach($client->paymentMethodDomains->all(['domain_name'=>$host,'limit'=>100])->data as $domain){if($domain->domain_name===$host){$found=true;if(!$domain->enabled)$client->paymentMethodDomains->update($domain->id,['enabled'=>true]);break;}}
        if(!$found)$client->paymentMethodDomains->create(['domain_name'=>$host],['idempotency_key'=>'ged-tip-domain-'.hash('sha256',$host.':'.$account->id)]);
    }catch(Throwable $e){$walletNote='Cards are ready. Wallet domain registration needs attention in Stripe payment method settings.';}
    $c['enabled']=true;tip_save_private($c);
    return tip_setup_status()+['message'=>'Sandbox tips are enabled. Use test card numbers only.','wallet_note'=>$walletNote];
}
