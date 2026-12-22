# Go Event DJ Song Requests

[Guest board](https://requests.goeventdj.com/requests) · [DJ controls](https://requests.goeventdj.com/admin) · [QR sign](https://requests.goeventdj.com/qr)

The Cloudflare release source is codex/side-a-requests. The public Worker go-event-dj-requests serves the four compiled Astro views. Its BACKEND binding points only to go-event-dj-requests-backend. Preserve this binding, production hostname, HTTP redirect, API routes, authenticated QR check, event tokens and webhook request bodies. The backend owns the database, private media, provider configuration, request limits and reconciliation job. Do not deploy the repository as a static directory.

## Build and verify

Use Node 24 and the website's installed Astro, compiler and esbuild dependencies. Set DJ_SITE_ROOT to vividtempo/gobizflow-platform at codex/go-event-dj-directions (reviewed 35c6910eb245fc4c9082b1ea5014dacfae299467) and GED_LAUNCH_ROOT to the checkout containing production/backend/edge.js from codex/ged-cloudflare-launch-20261217.

```sh
node tools/render.mjs
node tests/design-system.mjs
node tools/build-edge.mjs
node tests/screens.mjs
node tests/guest-layout.mjs
```

The browser checks use Playwright, Chrome and local fixtures. Set CHROMIUM_EXECUTABLE_PATH for the guest layout test. Run the PHP WASM, jsdom and notification tests under tests/ too. Verify the Stripe archive hash against private/stripe_setup.php before extracting into private/stripe-php for the PHP suite.

Publish only the matched edge.js module and the allowlisted asset manifest in dist/upload.json with Worker-first routing and HTML handling disabled. Never upload dist as a directory. Verify every asset checksum, API access controls, tip mode, QR protection and the scheduled job after release. Roll back using the matched Worker version and assets. Preserve the current backend and records.

## Portal Sandbox

[Guest requests](https://gobizflow-portal.vividtempo.workers.dev/app?station=requests) · [DJ queue](https://gobizflow-portal.vividtempo.workers.dev/app?station=dj) · [QR display](https://gobizflow-portal.vividtempo.workers.dev/app?station=request-tv)

Use the signed-in owner workspace. Booking hours are Central time. Overlap pauses access. Configure test tips under Go Event DJ → Brand Settings → API & Connections. The portal stores Sandbox requests and credentials separately. It does not mirror live bookings, tips or guest lists.

## Behavior

- Guests can see pending, accepted, and played songs for the current event. A paused event keeps its board visible. Declined songs, names, and dedications are private to the DJ.
- A browser can set one upvote or downvote per song and change its choice while voting is open. A determined user can reset cookies; this is not a verified identity system.
- DJ login is password-based with 8-hour HttpOnly session and CSRF protection. A request-rate limiter applies to logins, submissions and votes. Strong password and HTTPS are mandatory.
- Requests are stored persistently in MySQL. An event may be closed or archived without deleting its history.
- Guest queue refresh: 12 seconds. DJ dashboard refresh: 12 seconds. No music playback or streaming.
- The QR image uses an external HTTPS QR generation service (`api.qrserver.com`), which sees the public request URL. Replace it with server-side generated QR later if that is undesirable.
- Booking, contact, review, and tip buttons appear when a URL is saved in DJ Settings. The existing five custom link slots remain available.
