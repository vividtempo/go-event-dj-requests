# Go Event DJ inline tips

Guests select an optional tip directly below the song request message, submit their request, and approve payment in Stripe Embedded Checkout inside the widget. No later charge is scheduled. A tip does not change queue ranking or guarantee playback. A successful payment changes the heading to “Request sent. Tip confirmed.”

## Live setup

The owner confirmed a successful $20 sandbox payment and requested live setup. Sign in at `/admin`, select **Settings → Stripe tips**, choose **Live — real payments**, enter the Go Event DJ live publishable and server keys, and save. Stripe must report that the account can accept charges before live payments are enabled. Both keys must match the selected mode. Changing modes clears the previous webhook secret and registers a separate webhook. The exact hostname is registered for eligible wallets.

Prefer a restricted key where practical: Checkout Sessions write; Payment Intents, Charges, Disputes, Balance and account details read; webhook endpoints and payment method domains write for automatic setup. A standard secret key is also supported. Never paste keys into chat or commit them. The settings API requires a DJ session and CSRF token. Secrets are written outside the actual webroot with owner-only permissions and are never returned by the API. The existing private configuration filename is retained for compatibility even in live mode.

## Payments and accounting

Each attempt is saved before contacting Stripe and uses a stable idempotency key. Stripe metadata contains opaque tip/event/request IDs; guest names and browser identity remain in GED. Signed webhooks reconcile current Stripe objects, verify payment amount, currency, mode and attribution, and record payment independently of the guest's browser. Duplicate events are harmless. Refund/dispute reconciliation is retained internally but removed from the event dashboard at the owner's request.

The additive `livemode` column marks existing tips as sandbox. The app applies migration 004 only if the column is absent. Live tip totals, rankings and request indicators exclude sandbox payments. Sandbox and live credentials cannot be mixed. No tax is added, as requested. USD amounts are fixed; Adaptive Pricing is disabled.

The app pins Stripe PHP SDK 24.0.0 to API version 2026-11-18.endive. The bundled official archive is checked against SHA-256 `fa96358f3bed9f37e3d5bab8eed63fdcaa07db88aae9b24b44aa030d48263db5` before installation. Composer is also supported. Stripe.js loads from Stripe.

## Event dashboard

The dashboard shows Requests, Attendees, Tipped requests and Total tips for the event, followed by Top requesters and Top tippers. Attendees are estimated unique app guests, not verified physical attendees. Changing browsers or clearing cookies creates a different guest. Guest numbers match the DJ queue; names are self-reported. Older requests without browser attribution count toward total requests but cannot be assigned to a requester ranking.

Only the authenticated DJ queue receives a `has_tip` flag and displays a small “Tip received” icon. Tip amounts remain in analytics, and no payment data is added to the public queue. Queue ranking remains unchanged.

## Deployment and verification

Use the existing Cloudways Git deployment for Go Event DJ Requests, not the separate planner app. Preserve the public_html/private layout and existing private config. The owner authorized deployment to the actual request app for testing and subsequently requested live mode.

The owner’s screenshot shows a confirmed $20 sandbox tip and corresponding event analytics. Local checks cover webhook signatures and reconciliation, payment-mode isolation, the request indicator, analytics identity, and the corrected confirmation UI. No additional sandbox payments or live charges were created during the live-mode update. Actual live activation still requires the owner's live keys.

Before switching an existing installation, install the new Composer dependencies or run `php tools/prepare-stripe.php` in the staged release and verify `tip_ready()` with test credentials. Keep the prior SDK directory for rollback. Do not overwrite payment settings.
