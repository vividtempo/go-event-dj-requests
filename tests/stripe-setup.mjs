import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
const runtime=resolve(process.env.PHP_WASM_DIR||'node_modules');
const {PHP,loadPHPRuntime}=await import(pathToFileURL(resolve(runtime,'@php-wasm/universal/index.js')));
const {getPHPLoaderModule}=await import(pathToFileURL(resolve(runtime,'@php-wasm/node/index.js')));
const php=new PHP(await loadPHPRuntime(await getPHPLoaderModule('8.3'),{processId:12}));
php.mkdir('/app');php.mkdir('/app/private');php.mkdir('/app/public_html');
for(const file of ['stripe_tips.php','stripe_express.php','stripe_setup.php','stripe-php-23.1.0.tar.gz'])php.writeFile('/app/private/'+file,readFileSync(new URL('../private/'+file,import.meta.url)));
try {
const r=await php.run({code:`<?php
function sql(){} function conf(){return ['base_url'=>'https://example.com'];}
$_SERVER['DOCUMENT_ROOT']='/app/public_html';
require '/app/private/stripe_tips.php';require '/app/private/stripe_setup.php';
tip_install_sdk();
if(!is_file(tip_sdk_file()))throw new Exception('SDK installation failed');
tip_save_private(['enabled'=>true,'publishable_key'=>'pk_test_fixture','secret_key'=>'sk_test_fixture','webhook_secret'=>'whsec_fixture','tax_mode'=>'none']);
if(!tip_ready())throw new Exception('Configuration not loaded');
if(tip_saved_config_file()!=='/app/private/ged-stripe-sandbox.php')throw new Exception('Unsafe path');
if((fileperms(tip_saved_config_file()) & 0777)!==0600)throw new Exception('Unsafe permissions');
if(str_contains(json_encode(tip_setup_status()),'fixture'))throw new Exception('Secret returned');
echo 'SDK archive installation, private key persistence and secret-free status passed';
`});
assert.equal(r.errors,'');assert.equal(r.exitCode,0,r.text);console.log(r.text);
}finally{php.exit();}
