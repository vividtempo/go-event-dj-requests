# Shared Go Event DJ design

`public_html/static/style.css` is the single source of first-party appearance for the guest page, DJ Control Center, TV display, QR sign, settings dialogs, and tip controls. Each HTML entry point loads that same file. The former `tv.css`, `tv-settings.css`, and `tips.css` are comment-only compatibility stubs and are no longer linked.

## Reference and tokens

The visual reference is Go Event DJ's supplied **Services** and **Questions Worth Asking** website sections, rather than the old request-app component styling.

| Property | Shared value |
| --- | --- |
| Navy / deep navy | `#010E3B` / `#000924` |
| Primary red / supporting blue | `#D8315B` / `#1955BD` |
| Text / muted text | `#FFFFFF` / `#8B95B4` |
| Font | Self-hosted Montserrat, 400 and 700 faces |
| Page heading | 28–44px, 1.1 line height, -0.8px tracking |
| Body / card heading line height | 1.72 / 1.35 |
| Card | Blue at 5.5% opacity, blue border at 18%, 12px radius |
| Featured card | Red/blue translucent gradient, red border at 42% |
| Card padding | 27px 25px; 23px 20px on phones |
| Primary button | Red, 7px radius, minimum 50px height |

The website requests 800-weight headings but loads only Montserrat 400 and 700. The app deliberately mirrors those available faces so headings resolve like the reference. Loading a different variable weight range changes the rendered look even if the CSS weight is identical. The included font is covered by `static/fonts/OFL.txt`.

## Shared components

Cards (`.panel`, `.request`, `.queue-card`, `.tip-ranking`, `.tip-metric`) share one surface rule. Buttons, inputs, badges, labels, song typography, focus states, and dialog backdrops are global. Appearance changes belong in these rules or the initial `:root` token block.

Feature sections compose those components. TV rules change columns, spacing, and type scale for viewing distance, while keeping the same surfaces and font treatments. TV pages show five songs per group, or two below 700px; longer lists rotate at the configured interval. Guest names and dedications remain DJ-only.

Print uses a white background and dark logo. Vendor logos, album artwork, uploaded slides, and third-party wallet buttons retain their own artwork. Browser theme color and the existing payment Appearance bridge read the shared CSS tokens instead of maintaining another palette.

## Preventing divergence

Run `node tests/design-system.mjs`. CI runs it on pull requests and main. It rejects extra page stylesheets, inline styling, JavaScript color literals, and CSS component color literals outside the global token block. Do not bypass that check to make a one-screen adjustment.

Use browser previews to verify typography and spacing as well as colors. Check guest/DJ controls on narrow phones, and TV landscape, portrait, empty/closed states, and image slides. A passing structure check cannot determine whether a design looks like the reference.
