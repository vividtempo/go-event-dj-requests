# Go Event DJ request app

The guest request page, DJ Control Center, TV display, QR sign, and dialogs are one product with one visual system. The design reference is the Go Event DJ website's Services and Questions Worth Asking sections. See `docs/DESIGN-SYSTEM.md`.

- Keep all first-party styling in `public_html/static/style.css`. Do not create feature stylesheets, inline styles, or JavaScript color palettes.
- Change the global tokens or shared components when adjusting appearance. Reuse `.panel`, `.queue-card`, `.btn`, `.badge`, `.song-title`, `.song-artist`, `.eyebrow`, and shared form controls. Do not recreate their appearance for a single screen.
- TV-specific rules may adapt layout and scale for viewing distance; they must use the same brand tokens, typography, surfaces, and components.
- Preserve the website's Montserrat font setup (400 and 700 available faces), exact brand colors, translucent surfaces, and card/button geometry. Changing colors alone is not a brand match.
- Preserve queue order, request limits, event scoping, privacy, and payment behavior during visual work.
- Run `node tests/design-system.mjs` and JavaScript syntax checks. Run `tests/tv-dom.mjs` with jsdom available for TV renderer changes. Inspect guest and DJ mobile/desktop layouts and TV at 1280x720 and 1920x1080; include 4K when changing TV scale.
- Do not deploy preview fixtures, credentials, or local configuration. Preserve the existing Cloudways deployment path and private configuration.
