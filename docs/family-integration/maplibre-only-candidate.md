# MapLibre-only Family candidate

The owner selected this route on November 28, 2026: prepare a MapLibre-only candidate and preserve saved Mapbox settings. Commit `0e755d6fd34d6d968e6f9872c77522f6e68d706e` implements that candidate. It has not been deployed.

`FAMILY_MAP_DISTRIBUTION=maplibre-only-v1` selects the build. The normal development build retains its existing dual-engine default; a Family release build must explicitly select the reviewed MapLibre-only profile. Unknown profile values fail. The emitted `family-map-profile.json` records the selected profile. The Vite plugin replaces the actual lazy GL entry and refuses any emitted Mapbox GL or Mapbox RTL runtime module, including a transitive import.

MapLibre is the candidate's only GL engine. Existing Leaflet views and fallback remain available. When a saved Family choice uses Mapbox, the render projection uses an enabled MapLibre option, or the existing builtin OSM fallback if the Family has enabled none. It does not change the stored Family choice, style slots, credential or device flags. It also skips legacy preference migration/token removal. Both settings screens explain which map is displayed while the Mapbox choice is retained. Admin previews use the same notice. The candidate does not reproduce Mapbox Standard or Mapbox satellite styles.

Planner, Journey and preview share the candidate binding. Defensive aliases for older consumers still inject MapLibre and prevent a retained Mapbox style URL from reaching its preview. Existing globe, terrain, building, language, marker and offline-resource behavior is retained.

## Verification

The focused selection passes 627 cases in 37 files; three additional lazy-binding cases pass in a separate file, giving 630 distinct cases with no skips. A final 26-case settings/binding recheck overlaps those selections and is not counted again. Twenty-five locale cases and four build-plugin cases pass. Labels exist in all 28 catalogs. Settings tests operate the actual desktop/phone screens with mocked SDK/transport boundaries; they confirm no preference write and no local token/provider deletion during the fallback.

Included-client TypeScript passes. Five-file strict checking, with the real test setup, has zero scope errors and 16 dependency diagnostics outside scope; no whole-workspace strict result is claimed. Paired lint on seven non-legacy TypeScript files has zero errors/warnings before and after. New source/tests are warning-free. All ten affected quality gates pass without increasing allowances.

The committed fixture build has zero Mapbox GL/RTL runtime modules. Cached archives verify 180 runtime packages and 2,973 package source/metadata/notice files across 396 chunks. The GL check passes with `--maplibre-only`, exact legal assets verify, and the 446-file distribution scan passes. Real SDK/hook fixtures pass 68 renderer checks and 22 tour checks under the candidate CSP, with generated tiles, viewport emulation and no page/CSP errors. The compiled sign-in check passes with external services and service workers blocked. These are local checks, not live authentication or native-device acceptance.

Fresh full/private-reference and website-only canonical builds produce 3,798 identical assets. The collector's 3,485 assets match the canonical output. Each extract resolves its own workspace source, and the reduced output has no raw private backend implementation or Mapbox runtime module. Dependencies are reused from verified caches rather than freshly installed.

The [candidate evidence](evidence/trek-521/s07d2c3c4-maplibre-only.json), [runtime provenance](evidence/trek-521/s07d2c3c4-runtime-provenance.json) and [component review](evidence/trek-521/s07d3a-component-review.json) bind the results to exact source and output hashes. Replay the existing canonical-build recipe with `FAMILY_MAP_DISTRIBUTION=maplibre-only-v1` included in its explicit synthetic build environment. A normal local collector run uses `node scripts/family/collect-runtime.mjs <fresh-output> --maplibre-only`.

## Next

The explicit website-only publisher is now locally qualified at `bd3288a1d`; its real fresh install/canonical build and controlled 3,798-file full/reduced comparison pass. The default whole-repository private-backend refusal remains. See the [publisher evidence](evidence/trek-521/s07d3b-website-publisher.json). Close remaining hosted preview/Auth inventory, then complete recovery, staging and security activation. Existing gated Family workflows remain unfinished. The v5.2.1 merge and official-app work remain deferred. Cloudflare, Supabase and public source publication are unchanged.
