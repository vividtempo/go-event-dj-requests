<?php
declare(strict_types=1);
// Offline release preparation only. Never reads or changes payment credentials.
if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }
function sql(): never { throw new LogicException('No database access during SDK preparation'); }
require __DIR__.'/../private/stripe_tips.php';
require __DIR__.'/../private/stripe_setup.php';
tip_install_sdk();
require_once tip_sdk_file();
if (\Stripe\Stripe::VERSION !== '24.0.0') {
    throw new RuntimeException('Install the locked Stripe version before activating this release.');
}
echo "Stripe SDK verified.\n";
