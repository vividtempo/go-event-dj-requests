# Go Event DJ embedded tips — sandbox build

This build adds optional tipping inside the song-request form, directly below the dedication/message. It was prepared from `vividtempo/go-event-dj-requests` commit `19b510b00fe5540ea459886648abec7ba0c46d98`. Stripe remains disabled until configured, and this release rejects live API keys.

## Guest experience

1. Choose a song and enter an optional name/message.
2. Choose $0, $2, $5, $10, $20, or Custom ($1–$500 USD). $0 is the default.
3. Send the request. If a tip was selected, Embedded Checkout appears in the same widget. The request stays submitted if payment is cancelled or fails.
4. Approve the payment immediately using a card or an eligible Apple Pay/Google Pay wallet. Link is also allowed when enabled. No future/off-session charge is set up. A tip does not promise song acceptance or affect queue order.
5. A verified webhook records the payment even if the guest closes their browser. The inline confirmation polls the private, browser-owned tip record.

The original external tip URL remains a fallback while Stripe is disabled. When enabled, the separate external tip button is hidden. The user's latest layout instruction supersedes the earlier standalone Tip the DJ button and reusable Payment Link concept.

## Stripe plan and architecture

Stripe's connected `stripe_implementation_planner` accepted guide `iguide_61VsBg29NjKH5pkYU41B3Abgg1wNY`, choosing Embedded Checkout (`embedded_web_0001`, `origin_context=web`). Each tip creates its own Checkout Session with `ui_mode=embedded_page`, `redirect_on_completion=never`, and eligible payment methods filtered to card/Link. Apple Pay and Google Pay are card wallets. Issuer authentication can still require a bank challenge; no separate Cash App account or Cash App flow is used.

GED records event, browser-derived guest identity, optional self-reported name, selected song request, USD amount, and payment attempt before contacting Stripe. Stripe metadata contains only opaque tip/event/request IDs. A stable idempotency key prevents retrying the same attempt from creating extra sessions. No card details reach GED's server.

The official Stripe PHP SDK 23.1.0 is used. Its default API version is `2026-11-18.endive`. The local deliverable includes its unmodified runtime and license in `private/stripe-php`. Repository installs can run `composer install --no-dev` (dependencies are configured to `private/vendor`) instead. Stripe.js loads directly from Stripe.

The user confirmed **no tax added to these tips**. `automatic_tax.enabled=false`. Adaptive Pricing is disabled so the guest-selected USD amount and ledger reconcile exactly. These choices are explicit, not a tax determination.

## Sandbox installation

The owner authorized deployment to the existing **Go Event DJ Requests** Cloudways app at `requests.goeventdj.com` for sandbox testing. This release only accepts test keys and checks the connected Go Event DJ sandbox account. It cannot accept live payments.

1. Deploy the repository using the app's existing Cloudways Git deployment. Preserve its current layout and private config. A full app backup was completed before this change.
2. Sign in at `/admin`, choose **Settings → Stripe sandbox tips**, and enter the sandbox publishable and secret API keys. Keys are stored in a PHP config outside the actual webroot, with owner-only file permissions; no secret is returned by the settings API.
3. Choose **Save & enable sandbox tips**. The server installs the checksum-verified official SDK archive if necessary, verifies the sandbox account, applies the additive tips migration, creates a signed webhook destination, and registers the hostname for wallets. Any wallet-registration error is reported separately.
4. Create or activate a sample event, open `/requests`, select a song, and choose a tip directly below the message. Submit the request and complete payment in the embedded widget. Use Stripe test card `4242 4242 4242 4242`, a future expiry and any CVC.
5. Test successful and declined payments, authentication challenges, cancellation, repeated clicks, delayed webhooks and refunds. Check guest/event attribution in the DJ analytics. Supported-device wallet testing is separate.

The settings endpoint requires an authenticated DJ and CSRF token for changes. Existing keys can be retained by leaving inputs blank. The optional webhook-secret field supports an already configured destination; otherwise setup creates one automatically. Disabling tips hides embedded payment controls and restores the existing external tip link behavior.

The bundled `private/stripe-php-23.1.0.tar.gz` comes from the official Stripe PHP tag and is verified before extraction. Its SHA-256 is `4e33bf6a59e8b148a3fa47541c3e81d8181e9d651c24f137074cde5f6fbc54db`. Composer installation is also supported. The production PHP runtime needs PDO MySQL, cURL, mbstring and Phar/gzip support for automatic SDK installation.

The Stripe ChatGPT connection does not provide the server secret key. A completed payment still requires the owner's sandbox keys and a successful server webhook.

## Analytics and reconciliation

The authenticated DJ queue shows browser visits, tagged QR browsers, QR browsers that requested songs, browsers selecting a tip, confirmed payments, gross USD tips, refunds and disputed/at-risk amounts. A guest summary links tipped amounts to that browser's song-request count and optional name. Amounts are **before Stripe processing fees**; 'after refunds' is not bank payout/net profit.

Use `/requests?source=table-tent` in table-tent QR codes. Source attribution is a browser-supplied tag, not proof of a physical scan. Visits are deduplicated per event/browser. Existing records are not retroactively reconstructed. Clearing cookies or changing devices produces a different browser identity; names are self-reported. Private notes, names and tip amounts do not appear on the public queue.

Signed webhooks fetch current Stripe objects rather than trusting browser success callbacks or stale event snapshots. Amount, currency, mode and internal IDs must match. Duplicate deliveries are harmless; failed processing is not acknowledged and can retry. Refunds use the cumulative current refund amount, and dispute events use current dispute status. The database retains the original event even when a new event becomes active.

## Validation completed and remaining

- Stripe's connected API successfully created an unpaid $5 sandbox embedded Checkout Session with no redirect, card/Link filtering and no tax. No charge was created.
- PHP/SQLite adapter checks cover real SDK signature validation, sandbox enforcement, amount/CSRF checks, song attribution, retry idempotency, unpaid completions, duplicates, stale events, partial refunds, dispute state, mismatch rejection and guest analytics.
- Existing scheduling and push regression suites pass through the production PHP router using a SQLite adapter.
- DOM interaction tests cover exact under-message placement, free requests, custom amounts, double submission, same-widget checkout, request attribution, retry identity and confirmation.
- The revised request form was visually inspected in the in-app browser. Standalone Playwright browser launch was blocked by the desktop sandbox; no automated pixel/layout pass is claimed.
- Still required: actual MySQL/Cloudways migration smoke test, server keys, webhook delivery, real Stripe iframe rendering, complete sandbox card/3DS/decline/refund flows, and supported-device wallet payments.

## Sources

- [Stripe Embedded Checkout](https://docs.stripe.com/payments/accept-a-payment?payment-ui=checkout&ui=embedded-page)
- [Wallet rendering and domain requirements](https://docs.stripe.com/testing/wallets?ui=embedded-page)
- [Webhook fulfillment](https://docs.stripe.com/checkout/fulfillment)
- [Integration security and CSP](https://docs.stripe.com/security/guide)
- [Stripe PHP v23.1.0](https://github.com/stripe/stripe-php/releases/tag/v23.1.0)
