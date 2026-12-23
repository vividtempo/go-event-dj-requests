# Event TV display

In **Events → TV Display** (or **Live Queue → TV Display**), open or copy the event's display link. Open that URL on the display computer, move its browser to the HDMI-connected TV, and select **Full screen**. The computer needs internet; the TV does not need Wi-Fi. Multiple browser screens may use the same link; each rotates independently.

The blue Record header shows the logo, event title, request status and counts. The cream song lists show Pending on Side A and Accepted on Side B. The navy panel holds the QR code and guest address. The display has no voting or moderation controls. Guests use the QR to vote or request on their phones.

- A blank custom display name follows the event's effective portal name; a custom title stays independent of portal sync.
- The request total counts all submitted song records for this event. The guest count counts distinct anonymous browser identities recorded as request submitters, not currently connected visitors. Older requests without recorded identities cannot contribute to the guest count. Different browsers count separately; duplicate-song votes do not create another submitter record.
- Only Pending and Accepted songs are shown, in the app's existing queue order. Longer lists page five rows per column at the configured interval (two per group on screens narrower than 700px).
- Upload up to 30 JPEG/PNG slides, 8 MB each (subject to the host's lower upload limit), maximum 7680 pixels on either side and 34 megapixels. Recommend 1920 × 1080 landscape. Images fit without cropping.
- Show/hide requests and individual slides, move slides up/down, remove slides, and choose 5–300 seconds per slide (default 15). Settings need Save; uploads and slide actions apply immediately.
- Playback loops requests → visible image slides → repeat. Requests alone remain on screen; image-only mode is supported. With nothing enabled, the display says no slides are selected.
- Displays check for changes every five seconds without reloading the page or resetting the current slide's timer. Images load before entering rotation. On transient connection failure, the last loaded playlist continues and a reconnecting indicator appears. Failed images retry after 30 seconds.
- The display link stays bound to its event. If another event becomes active or requests close, the QR caption no longer invites requests for the displayed event. The existing permanent guest QR still leads to the current active event.

## Deployment

`tv.php` is included by the existing router, with a separate `/tv/{64-character-token}` page and `/api/tv/{token}` feed. Opening TV settings as an authenticated administrator creates the additive `tv_displays` and `tv_slides` tables and initializes the event's random display token. No changes to existing payment, request or scheduling tables are needed. The DB account needs CREATE permission, as used by existing app upgrades.

All settings/uploads require admin session authentication and CSRF checks; revisions prevent overwriting another device's changes. Uploaded files are verified by actual MIME and image dimensions, assigned random filenames, stored under **private/tv-slides/** outside the webroot, and served through the event-scoped display route. Include this directory in application backups. It is excluded from Git. The display URL is a read-only share link; share it only with intended viewers.

The public payload explicitly omits guest names/identities, notes, tips, and moderation controls. QR rendering uses the same QR provider as the existing app. Guest cookies and presence are not created by the TV feed.

## Validation

- `PHP_WASM_DIR=/path/to/node_modules node tests/tv-display.mjs`: PHP syntax; real route auth/CSRF; event isolation; defaults/title sync; counts/privacy; stale edits; slide ordering/visibility; multipart upload and media retrieval; image validation; playlist timing.
- `JSDOM_DIR=/path/to/node_modules/jsdom node tests/tv-dom.mjs`: browser DOM behavior, pagination, safe text rendering, offline continuity, live playlist changes, image-only and empty states, admin controls.
- `PHP_WASM_DIR=/path/to/node_modules node tests/schedule.mjs`: existing scheduling and request regression tests. PHP tests use SQLite translation; production MySQL and physical TV/HDMI acceptance require live validation.
