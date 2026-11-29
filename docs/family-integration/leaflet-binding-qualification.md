# S07d2: first-party Leaflet binding and clustering qualification

S07d2b integrates the independently authored React 19 binding into the local application at `d18901d90962a9b2e8d526209c7047459a76346c`. All 26 application/legacy-renderer import sites and 16 test files now use the first-party binding and cluster adapter. The default build excludes `react-leaflet`, `@react-leaflet/core` and `react-leaflet-cluster`; their declarations and lock entries are removed. GL/provider compatibility (S07d2c) and publication closure (S07d3) remain open. Nothing is deployed or changed in Supabase.

## Choice and implementation basis

The old [React Leaflet 2.8.0 license](https://raw.githubusercontent.com/PaulLeCam/react-leaflet/v2.8.0/LICENSE) is MIT, but its [declared React peers](https://raw.githubusercontent.com/PaulLeCam/react-leaflet/v2.8.0/package.json) support React 16/17 rather than our React 19. No downgrade, unsupported peer override or old package installation was attempted. The retired modern binding's terms remain recorded at the historical checkpoint in `map-terms-decision.md`.

The first-party binding uses current application call sites as its contract and the [Leaflet 1.9.4 public API](https://leafletjs.com/reference-1.9.4.html) for implementation. No modern React Leaflet implementation source was copied or adapted. New binding source carries the website's AGPL-3.0-only identifier; Leaflet's BSD-2-Clause notice is preserved. The existing `leaflet.markercluster@1.5.3` is promoted to an explicit direct dependency without changing its resolved version or integrity. Its MIT license is verified against the cached SRI archive.

The binding supplies MapContainer, Marker, TileLayer, FeatureGroup, Polyline, Polygon, Circle, CircleMarker, GeoJSON, Popup, Tooltip, useMap and useMapEvents. Each mounted map and nested group owns its scope. Refs expose real Leaflet objects to existing controllers and drag helpers. Events unsubscribe on replacement/unmount; React 19 callback-ref cleanup owns map lifetime, including StrictMode replay. No global mutable map registry is introduced. React portals preserve text safety and interactive popup/tooltip content while retaining open overlays across content updates.

Construction options remain construction options: CRS changes require a new map key; ordinary rerenders preserve the camera. Pane, interactive/keyboard flags, overlay binding options, GeoJSON conversion/feature callbacks and tile construction policies are initial options. Integration retains the existing keyed/remount behavior. This is the application's supported contract, not a general replacement for every React Leaflet API.

## Clustering, cleanup and import migration

The adapter uses the [markercluster 1.5.3 public API](https://github.com/Leaflet/Leaflet.markercluster/tree/v1.5.3). It owns the pending-layer queue and cooperative loading schedule, while disabling the plugin's uncancellable chunk timer. Unmount and Leaflet's `unload` event cancel pending additions and clear the group before the plugin loses its map. No plugin source is patched and no private method is called. Current application clustering options, reveal helpers and actual marker refs are retained.

A real-object regression caught an unrelated label update resetting a fanned-out marker to its stored coordinates. Marker updates now compare previous declared coordinates, preserving the temporary fan during ordinary rerenders. The test failed before the fix and passes after it. Browser checks also verify the fan survives a parent label change.

The 42 migrated files change import/mock module paths only, with formatting where required. An AST comparison normalizing those paths proves their remaining code, JSX and existing assertions are unchanged. This includes the legacy renderer, which remains excluded from the existing client TypeScript/lint policy but is included in the fresh Vite build. No test, quality allowance or exclusion is weakened.

## Verification and practical limits

The same regression selection passes against both the original application imports and the candidate: **98 files, 1,538 passing tests and the same 38 existing skips**. This includes 24 real-Leaflet binding/cluster tests and 1,514 existing regressions across maps, planner, Journey, shared maps, paddle/ferrata layers and Family settings. The original selection also includes the independently tested new binding; it does not imply the original app used that binding.

The standalone browser fixture exercises actual desktop mouse and phone touch dragging, map lifecycle and overlays, cluster reveal, fan preservation on redraw, cancellation during a 1,200-pin load and successful remount completion. It emits only fixture JavaScript/CSS and uses the previously qualified website CSP. Both viewports pass with zero page errors, CSP violations and external requests. These are component/browser checks, not hosted Family, official-app or production-flow acceptance. Run `cd client && npm run check:leaflet-binding -- <fresh-private-output> <qualified-website-dist>` with Node 24.

Client TypeScript and standalone strict types for the new code/tests/fixture pass. New binding/fixture lint has zero warnings/errors. The touched application/test files retain exactly the same 212 existing warnings by file/rule/severity. Layering, offline, size, format, theme, RTL and duplication gates pass without baseline changes. The new scope has no unused-code findings; the raw scoped inventory still reports 157 file entries elsewhere. No full-suite or full-workspace warning/strict/unused-code ratchet is claimed.

The committed default build verifies 182 packages and 2,980 dependency/metadata/notice files across 394 chunks. Relative to S07d2a, only the three retired packages disappear; every remaining resolved version and integrity is unchanged. All 13 CSS files are byte-identical. The emitted graph has no foreign project or stock Node modules. The 445-file artifact scan passes. Mapbox and MapLibre remain in separate lazy chunks with no mixed-engine chunk; neither engine nor any provider choice is changed by this batch.

The build previously listed markercluster's MIT label with an empty notice body. It now supplies the exact verified copyright/license text in the existing third-party document, preserving complete upstream notices and refusing missing, duplicate, version-drifted or unfamiliar sections. Seventeen legal-asset tests, eleven provenance-tool tests and 34 desktop/phone legal-document checks pass, including online/offline delivery and exact decoder-source downloads. No new legal endpoint or weaker CSP is introduced.

Exact commits, hashes, paired results and scope limits are in `evidence/trek-521/s07d2b-leaflet-integration.json`, with separate default-build and fixture provenance receipts. Earlier S07d2a evidence remains an unchanged historical prototype checkpoint.

## Next work

[S07d2c1](gl-provider-qualification.md) preserves provider styles and aligns preview terrain. [S07d2c2](maplibre-renderer-qualification.md) now qualifies real MapLibre renderer/protocol primitives and preserves the Leaflet workflows through the shared harness. Application-level provider parity remains required before transition.

S07d2c resolves GL/provider compatibility. The planner, Journey and settings preview currently select separate lazy engines. Mapbox Standard configuration, account/token handling, attribution, native/offline tile paths and saved styles require explicit treatment; aliasing imports alone does not establish feature parity. S07d3 then closes component/excerpt source obligations and exact publisher behavior. The private-backend guard remains active. No outside-chat action is needed for the next local GL/provider work.
