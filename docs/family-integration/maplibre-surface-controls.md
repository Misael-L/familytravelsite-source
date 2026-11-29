# S07d2c3c3b: independent globe and terrain controls

Commit `e72176990c4afb89f35043a167739d00aa762d5a` adds separate MapLibre globe and terrain preferences to the Family desktop and phone settings screens. The preview, planner and Journey map use those preferences. Both default to off, persist on the device, and remain separate from tilted buildings, antialiasing and Mapbox settings. No database change or Family command is needed.

The surface binding applies the selected projection and relief after each style load and removes its listener on teardown. Changing either preference rebuilds the map through its existing lifecycle. Turning relief off removes the additional elevation requests; globe alone does not load elevation tiles. Tour and application views share the existing Terrarium descriptor, native offline URL path and elevation attribution. The existing tour exaggeration remains independently controlled.

Four regression cases reproduced missing renderer/settings behavior before implementation. The final selection passes 616 tests in 35 files with no skips. Another 25 locale tests and 17 legal-asset tests pass. New labels exist in all 28 catalogs. Actual settings tests exercise persistence, reload and provider separation at the SDK/transport boundary.

The real MapLibre browser selection passes 68 desktop/phone checks, including combined globe/terrain rendering, disabling relief and style reload. All 22 existing terrain-hook checks also pass after sharing the elevation descriptor. These fixtures serve generated tile data and block other external requests. Both browser selections report zero page errors and zero CSP violations. The phone viewport is emulation, not native hardware qualification.

Included-client TypeScript passes. Six-file scoped strict checking has zero scope errors and one dependency diagnostic outside that scope; this is not a whole-workspace strict claim. Paired targeted lint retains 113 existing warnings and zero errors. Final fixture/helper lint has zero warnings/errors. All ten affected quality gates pass. Two oversized-file allowances decrease through coherent helper extraction, and one formatted test leaves the format baseline; no allowance increases.

The build from that exact commit verifies the same 182 packages and 2,980 package source/metadata/notice files against cached registry archives. It emits 397 chunks. All 13 CSS files and the security headers match the preceding terrain checkpoint. The legal documents match their sources, the GL split check passes, and the artifact scan passes across 448 scanner-covered files. The compiled sign-in page renders under the unchanged CSP with service workers and external services blocked.

The adjacent [evidence record](evidence/trek-521/s07d2c3c3b-surface-controls.json) contains source hashes, the qualified scope and individual browser checks. The [runtime provenance](evidence/trek-521/s07d2c3c3b-runtime-provenance.json) records exact emitted hashes. This is a local fixture build, not a production release or live authentication test.

## Remaining work

The Mapbox Standard/style distribution decision and S07d3 source-publication review remain open. Recovery, staged/production acceptance and the existing gated Family workflows remain in the delivery ledger. The v5.2.1 merge is deferred under the owner's instruction. Cloudflare, Supabase and public source publication are unchanged.
