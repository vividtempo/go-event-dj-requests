<?php
declare(strict_types=1);
if (PHP_SAPI!=='cli') {http_response_code(404);exit;}
define('GED_TIP_RECONCILE',true);
// Pass the actual webroot as the first argument on hosts with a nested Git checkout.
$root=realpath($argv[1]??(__DIR__.'/../public_html'));
if (!$root || !is_file($root.'/index.php')) {fwrite(STDERR,"Actual app webroot required\n");exit(1);}
$_SERVER['DOCUMENT_ROOT']=$root;
$_SERVER['REQUEST_URI']='/__tip_reconciliation__';
$_SERVER['REQUEST_METHOD']='GET';
require $root.'/index.php';
