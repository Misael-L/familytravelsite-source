# S07d2c: GL provider compatibility

Current checkpoint: [S07d2c3c4](maplibre-only-candidate.md) qualifies the owner-selected MapLibre-only candidate while preserving saved Mapbox settings. Its 630 focused cases, 25 locale cases, four build-plugin cases and 90 renderer/hook browser checks pass. The exact build excludes Mapbox SDK/RTL runtime modules, and both canonical source extracts produce identical assets. Source publisher qualification and hosted/recovery gates remain. Production and Supabase are unchanged. The integration details below preserve the historical S07d2c1 checkpoint; subsequent linked records qualify the MapLibre features that were missing then.

S07d2c1 repairs provider settings and preview terrain before any engine change. It is locally tested at `1dec4201de8ed390227d74906e10c249b2e8c155` (including settings fix `b09ded3b6`); the current Mapbox and MapLibre engines, presets, tokens, styles, native hooks and saved provider selection remain in place. No deployment, database change or public source publication is made. S07d2c remains in progress.

## Settings defects and corrected behavior

The shared settings hook kept one style field for two providers. Switching providers normalized the currently displayed style instead of reading the destination's saved slot. That replaced a saved Mapbox style with Standard or a saved MapLibre style with Liberty. Unsaved edits also disappeared on a round trip. A separate save path treated Leaflet as Mapbox: saving Leaflet immediately after MapLibre could write the MapLibre URL into `mapbox_style`.

The form now retains separate drafts while mounted and loads each provider's own saved style when first selected. Returning through Leaflet preserves those drafts. Refreshing the settings clears stale drafts, matching the existing form-reset behavior. Saving Mapbox or MapLibre writes only its active GL style slot; saving Leaflet writes neither. Existing provider normalization, save-error handling and phone/desktop behavior remain covered. This prevents new overwrites; it does not inspect or repair any previously saved production value.

Four hook cases reproduce the defects before the fix and pass after it. Four additional cases operate the actual desktop and phone settings screens, switch providers in both directions, save, and inspect the outgoing patch. Those screen cases mock the map previews and settings transport, not the form hook. They are local DOM integration checks, not a real GPU, production settings-save or official-app acceptance run.

## Current integration and migration boundaries

`glLazy.tsx` has six lazy entry points: planner, Journey and settings preview, each paired with one engine. The verified default build includes all six and both engine packages. Provider choice affects construction and behavior, not just which dependency is imported.

- **Saved styles and defaults:** `glProviders.ts` keeps separate `mapbox_style` and `maplibre_style` slots. MapLibre styles are restricted to the current OpenFreeMap host/presets; a Mapbox style is normalized to the OpenFreeMap default under that provider. Preserving the stored value does not make it renderable in another engine. The settings repair preserves both slots and does not broaden the CSP or style allowlist.
- **Buildings and terrain:** the planner and Journey enable their existing 3D integration only for Mapbox. Classic-style setup uses Mapbox vector-building and DEM sources. The settings preview has its own setup path, which now uses the same terrain predicate as the planner/Journey. MapLibre's pinned API does expose terrain primitives, but this app does not currently wire an equivalent provider/data path.
- **Globe and quality:** current construction passes a globe/Mercator projection only for Mapbox, while MapLibre uses its provider-specific rotation option. MapLibre's pinned declarations also expose `setProjection`; that establishes an API entry point, not equivalent application behavior or a qualified globe view.
- **Standard configuration and language:** Mapbox Standard's basemap configuration and label-language calls are Mapbox-specific in the current code. The [Mapbox v3 guide](https://docs.mapbox.com/mapbox-gl-js/guides/migrate-to-v3/) documents that configuration model. It cannot be preserved by renaming a constructor or passing the same style URL to MapLibre. MapLibre 6's own text shaping is a separate path from Mapbox's RTL plugin.
- **Native and offline data:** MapLibre rewrites supported styles through `offlineStyle` and registers its native protocol. Mapbox uses a different native request transform/store. Offline fallback to the prepared OpenFreeMap styles is already explicit in `MapViewAuto` and `offlineBasemap.ts`. Neither a desktop DOM test nor a shared method name proves those paths equivalent on the official app.
- **Common map interactions:** planner/Journey marker, route and camera regressions remain green in the focused selection. Renderer construction, preview lifecycle, WebGL failure handling and offline choices are covered at their existing mocked boundaries. No real-engine visual parity is inferred from those results.

The [MapLibre public API](https://maplibre.org/maplibre-gl-js/docs/API/classes/Map/) and the installed `maplibre-gl@6.16.0` declarations provide a basis for qualifying its terrain/projection path. They do not establish support for the Mapbox Standard visual product, Mapbox-specific source URLs or the same service terms.

## Verification and next batches

Three more cases reproduced unwanted terrain on Streets, Light and Dark previews. They pass after the preview adopts the existing planner/Journey terrain predicate. The existing positive terrain test now uses Satellite rather than Streets, retaining its terrain/building assertions.

The focused provider/settings/renderer/offline selection passes **391 tests in 18 files, with no skips**, including eleven added regression/integration cases. Included client TypeScript passes. Targeted ESLint retains four existing warnings across the hook and preview and reports no errors or warnings in the three test files. Layering, offline, size, format, theme, RTL, duplication, desktop/phone feature pairing and skip gates pass without changing any baseline. No full-suite, full-workspace warning or strict-ratchet result is claimed.

The adjacent `evidence/trek-521/s07d2c1-provider-settings.json` records source, commands, hashes, build/provenance results and practical limits. The compatibility summary is also included in the [delivery-plan ledger](trek-v5.2.1-delivery-plan.json).

1. **S07d2c2:** renderer/protocol primitives are locally qualified in the linked checkpoint. Full application feature parity remains required in S07d2c3 before a provider transition; the native binary has its own later acceptance gate.
2. **S07d2c3:** select and qualify a distributable GL/provider route using that evidence. Any proposed change to a saved provider or Mapbox-specific visual choice must be concrete and reviewable. Retaining the proprietary SDK does not resolve the separate terms question recorded in `map-terms-decision.md`.
3. **S07d3:** complete component/source-publication obligations and exact publisher behavior after the map route is resolved. Hosted acceptance and recovery/staging remain later gates.

The next local fixture/parity work needs no owner action, live provider credential or production mutation.
