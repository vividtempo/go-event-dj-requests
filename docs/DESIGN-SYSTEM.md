# Shared Go Event DJ design

`public_html/static/style.css` is the single source of first-party appearance for the guest page, DJ Control Center, TV display, QR sign, settings dialogs, and tip controls. Each HTML entry point loads that same file. The former `tv.css`, `tv-settings.css`, and `tips.css` are comment-only compatibility stubs and are no longer linked.

## Reference and tokens

Run tools/render.mjs with DJ_SITE_ROOT pointing at the reviewed Go Event DJ directions checkout. The generated part of style.css inherits the Record palette, type, easing and border tokens. It uses the site's variable Montserrat and DM Sans files. The app kit supplies SleeveArt and RecordLabel. Edit shared controls after the App tokens marker. Edit astro/ for page structure, then regenerate and review all four HTML files.

## Shared components

Cards (`.panel`, `.request`, `.queue-card`, `.tip-ranking`, `.tip-metric`) share one surface rule. Buttons, inputs, badges, labels, song typography, focus states, and dialog backdrops are global. Appearance changes belong in these rules or the initial `:root` token block.

Feature sections compose those components. TV rules change columns, spacing, and type scale for viewing distance, while keeping the same surfaces and font treatments. TV pages show five songs per group, or two below 700px; longer lists rotate at the configured interval. Guest names and dedications remain DJ-only.

Print uses a white background and dark logo. Vendor logos, album artwork, uploaded slides, and third-party wallet buttons retain their own artwork. Browser theme color and the existing payment Appearance bridge read the shared CSS tokens instead of maintaining another palette.

## Preventing divergence

Run `node tests/design-system.mjs`. CI runs it on pull requests and main. It rejects extra page stylesheets, inline styling, JavaScript color literals, and CSS component color literals outside the global token block. Do not bypass that check to make a one-screen adjustment.

Use browser previews to verify typography and spacing as well as colors. Check guest/DJ controls on narrow phones, and TV landscape, portrait, empty/closed states, and image slides. A passing structure check cannot determine whether a design looks like the reference.
