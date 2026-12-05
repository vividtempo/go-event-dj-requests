# Wallet-first tips

Sandbox and live setup use Stripe Express Checkout with PaymentIntents. Apple Pay, Google Pay,
Link and Amazon Pay appear when Stripe considers them eligible. The Payment Element
provides cards and Cash App Pay where supported. No cart, shipping form or mandatory
customer email is added. Stripe may still collect required payment details or request
bank authentication. The app never receives raw card details.

Save the Stripe settings in the DJ dashboard to select `checkout_flow=express`.
Existing live settings keep the previous flow until setup passes and is saved again.
Setup checks PaymentIntent, charge and dispute retrieval before updating private settings.
Wallet buttons appear first; the card/Cash App form stays collapsed unless selected or no wallet is available.
Saving sandbox settings uses the existing secret if its input is blank. Changing mode
requires both keys. Keys remain in the app's existing private configuration, outside
the actual webroot, with file permissions 0600. Never commit or share real keys.

The restricted key in each mode needs Payment Intents Write (includes retrieval), Charges
Read (expanded charge/refunds), Disputes Read, and Account Read (setup account check).
Checkout Sessions Read is also needed to reconcile old embedded checkouts. Domain
registration can be done in the dashboard; Payment Method Domains Write is only
needed for the setup helper to register it automatically. The helper reports when
domain registration needs attention. Checkout Sessions Write alone is insufficient.

Register the actual guest hostname `requests.goeventdj.com` in the sandbox and live
account separately. Confirm Cards, Link, Amazon Pay, Cash App Pay and Google Pay are
enabled in the correct account. Apple Pay and Google Pay are card wallets, and their
buttons depend on the guest's device, browser and wallet setup.

## Confirmation without webhooks

At the owner's request, the new sandbox flow does not require or create a webhook.
The guest status endpoint retrieves the PaymentIntent server-side and checks its ID,
amount, received amount, currency, mode and event/request attribution before recording
a tip. Browser success or redirect query parameters never mark a tip paid.
Idempotency keys reuse the same intent after retries. Existing legacy webhook support
remains available for older checkouts; this change does not delete Stripe endpoints.

Run the background reconciler once a minute, even when no guests are browsing:

```sh
php /path/to/repository/private/reconcile_tips.php /path/to/actual/public_html
```

The webroot argument is needed if Cloudways nests the repository. The script is CLI
only, skips non-Express configurations, and never puts a credential in the command.
Migration `005-tip-reconciliation.sql` is installed by setup or the CLI. Each run
checks up to 100 tips from the selected mode, oldest checked first, within 180 days.
It recovers a missing create response, records completed payments, and refreshes
refund/dispute information. The exit status is nonzero if any checks fail. Monitor
cron failures; a stopped scheduler can leave the app ledger stale after guests close
their browsers. Stripe remains the payment source of truth. Older adjustments need
manual reconciliation. Webhooks remain Stripe's recommended delivery mechanism.

## Validation

Run the PHP integration tests, setup tests, legacy DOM tests and Express DOM tests.
The PHP tests use the real Stripe SDK with a mock transport and SQLite. DOM tests
mock Stripe Elements; they do not prove real wallet availability or bank behavior.
Complete sandbox tests on the registered HTTPS domain before enabling Express live:
successful card, decline, authentication, wallet cancel, duplicate click, redirect
return, browser closure with cron confirmation, and refund/dispute reconciliation.

References: https://docs.stripe.com/elements/express-checkout-element/accept-a-payment
and https://docs.stripe.com/payments/payment-element/control-billing-details-collection.
