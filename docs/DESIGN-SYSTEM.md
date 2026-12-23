# Shared Go Event DJ design

`public_html/static/style.css` is the single source of first-party appearance for the guest page, DJ Control Center, TV display, QR sign, settings dialogs, and tip controls. Each HTML entry point loads that same file. The former `tv.css`, `tv-settings.css`, and `tips.css` are comment-only compatibility stubs and are no longer linked.

## Reference and tokens

Run `node tools/render.mjs` with DJ_SITE_ROOT pointing at a reviewed checkout of `codex/go-event-dj-directions`. The Record layout supplies record-base.css, record.css, the variable fonts and the Logo, Arrow, Sleeve and RecordLabel components. The renderer compiles the sleeve behavior into an external script, converts the two supported arrow angles to classes, and uses locally served brand files. The request app keeps its own head and navigation so marketing scripts and booking forms stay off private pages.

Edit the Astro components in astro/. Mast and Rail provide the app's shared navigation and section structure. Keep app variables between the App tokens and Record components markers in style.css. Write shared controls after the BASE, TYPE, AND SHARED COMPONENTS marker. Regenerate the four screens, stylesheet and sleeve.js together. Run the design, guest layout, TV, payment and screen checks before publishing.

## Shared components

Queue.astro uses RecordSection.astro to adapt the site's Services and Questions sections. The renderer scopes the original component rules with PostCSS. The cream section holds the song list, search, tabs and numbered controls. The navy section holds the event totals and ranking disclosures. Use the Record action for the primary song command and line actions for secondary commands. Keep the command and track templates in Astro so JavaScript can populate them with text and bind event handlers. Buttons, inputs, badges, labels, song typography, focus states, and dialog backdrops are global. Appearance changes belong in these rules or the initial `:root` token block.

Feature sections compose those components. TV rules change columns, spacing, and type scale for viewing distance, while keeping the same surfaces and font treatments. TV pages show five songs per group, or two below 700px; longer lists rotate at the configured interval. Guest names and dedications remain DJ-only.

Print uses a white background and dark logo. Vendor logos, album artwork, uploaded slides, and third-party wallet buttons retain their own artwork. Browser theme color and the existing payment Appearance bridge read the shared CSS tokens instead of maintaining another palette.

## Preventing divergence

Run `node tests/design-system.mjs`. CI runs it on pull requests and main. It rejects extra page stylesheets, inline styling, JavaScript color literals, and CSS component color literals outside the global token block. Do not bypass that check to make a one-screen adjustment.

Use browser previews to verify typography and spacing as well as colors. Check guest/DJ controls on narrow phones, and TV landscape, portrait, empty/closed states, and image slides. A passing structure check cannot determine whether a design looks like the reference.
