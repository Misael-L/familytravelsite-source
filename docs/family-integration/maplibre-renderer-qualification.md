# S07d2c2: real MapLibre renderer qualification

The pinned MapLibre 6.16.0 engine now passes a local desktop/phone qualification using its real WebGL2 renderer and generated tile worker. This checkpoint also fixes declared font files missing from offline preparation and protocol rewriting. The website still offers its existing providers; application controls and the final provider route remain S07d2c3 work. Nothing is deployed or changed in Supabase.

## What the browser fixture establishes

The fixture imports the production MapLibre engine, `buildGlMap` and `offlineProtocol`. It uses synthetic GeoJSON, an in-memory terrain tile and an existing repository font. It builds independently with public-directory copying disabled and uses the qualified website's unchanged CSP. No Family data, sign-in or live provider credential is involved.

Both desktop Chrome and a phone touch viewport exercise twelve checkpoints: real worker/WebGL2 startup, clickable attribution, literal popup text, actual mouse/touch marker dragging, navigation zoom, an 80-metre building extrusion, a terrain surface measuring 1,234 metres, a globe/Mercator round trip, container resizing, map removal/recreation, cached fonts/terrain and rejection of an uncached resource. Removal terminates the worker and removes its canvas; the resize observer does not act on a detached map. Latin, Arabic and Hebrew fixture labels render; the saved screenshots were visually inspected. That is limited script/font coverage, not universal basemap-language acceptance.

Cache Storage is seeded explicitly and the real offline protocol is registered for the browser probe. This tests the handler with real renderer requests; it does not emulate an iOS device or qualify the native availability gate. Exactly two synthetic HTTPS requests per viewport are deliberately aborted: the network-first style request and an uncached-resource probe. Cached font/terrain requests remain on the protocol. No external request completes, and both viewports report zero page errors and CSP violations.

Run with Node 24: `cd client && npm run check:maplibre-browser -- <fresh-private-output> <qualified-website-dist>`. The private sidecars retain the main and generated-worker module graphs. The shared harness captures `generateBundle`, because Vite does not invoke a worker bundle's `writeBundle` hook. A guard requires the actual worker graph, not only its URL import. Offline SRI verification covers both emitted JavaScript chunks and their package sources.

## Offline font correction

The first probe showed cached styles requesting their `font-faces` files over HTTPS. The old document rewriter covered sources, tiles, glyphs and sprites but omitted the newer declared-font field. Offline preparation also omitted those files. Rendering could silently fall back to a different local font, so merely checking label strings was insufficient.

The shared font visitor handles shorthand URLs and ranged declarations, preserves Unicode-range metadata and leaves malformed/non-URL values intact without mutating the style. The protocol rewrites the declared HTTPS URLs. Preparation caches referenced families, deduplicates file URLs, reuses cached responses and uses the existing request pool/CORS policy. Unused families and embedded data fonts are not downloaded.

Two regression cases fail before the correction and pass after it. The browser probe additionally requires a declared font request through the protocol and refuses an escaped HTTPS font request. The previously qualified provider-style preservation and preview-terrain fixes remain covered by the broader regression selection.

## Verification and limits

The focused selection passes **411 tests in 20 files, without skips**. Included client TypeScript and standalone strict checks for the new helper/fixtures pass. Seven touched/new TypeScript files have zero ESLint errors or warnings; the browser-driver scripts retain their existing ESLint exclusion and are exercised by Node/Chrome. All nine affected quality gates pass without baseline changes. The scoped unused-code inventory has no findings in the new scope; no full-workspace warning/strict/unused-code ratchet is claimed.

The existing Leaflet desktop/phone workflows also pass after harness extraction. Their 24 body assertions are AST-identical, and both fixture assets remain byte-identical to S07d2b. This includes real dragging, cluster reveal/redraw, cancellation during a 1,200-pin load and remount completion.

The fresh default website build retains 182 packages with unchanged versions/integrities and all 13 CSS assets byte-for-byte. Its graph excludes the fixtures, foreign project sources and stock Node service. GL split and artifact checks pass. Exact source identities, source/asset hashes, commands and separate website/GL/Leaflet provenance receipts are recorded in `evidence/trek-521/s07d2c2-maplibre-renderer.json`.

These are renderer/protocol primitives and local application regressions. They do not enable MapLibre's new controls in the app, reproduce Mapbox Standard, establish service/distribution rights, or qualify hosted Family flows and the official native binary.

## Next gate

S07d2c3 must choose a distributable provider route, wire and verify application-level controls, styles, terrain data, language choices and offline behavior while preserving saved settings. The engine evidence supports that implementation; it does not replace it. S07d3 then closes the exact source-publication obligations, followed by hosted/recovery gates and the later native-device acceptance phase. The private-backend publisher guard remains active. The next local integration work needs no outside-chat action.
