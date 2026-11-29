# S07d2c3c3a: tour terrain resources and credits

The terrain/provider review found two prerequisites in the existing tour map. Elevation credits were only available inside an expanded grade legend, which is absent on paddle maps and maps without a route profile. The tour style and dynamically added DEM sources also bypassed the native offline resource path used by the other MapLibre views. This checkpoint fixes those gaps without changing a saved provider, adding a service or introducing new globe/terrain preferences.

## Elevation data and attribution

The existing terrain source is the Mapzen Terrarium dataset hosted by the [AWS Open Data registry](https://registry.opendata.aws/terrain-tiles/). Its [provider attribution document](https://github.com/tilezen/joerd/blob/master/docs/attribution.md) lists credits for the contributing elevation datasets. The complete required provider list is now in `NOTICE.md`, which the existing legal-assets build distributes verbatim at `/legal/DATA-NOTICE.md`.

Both DEM source copies carry the elevation attribution. An always-present link above the tour controls makes those credits reachable without a grade legend, including paddle/empty-profile views. Existing CyclOSM/OpenHikingMap credit and donation links remain alongside it; the row can wrap on a narrow screen. The existing grade legend credit remains available too. This corrects the attribution path; it does not settle the separate Mapbox SDK/visual-product distribution question.

## Resource handling

The existing `offlineStyle` helper now rewrites URL and inline styles when the native offline path is active. Inline source/sprite/font resources use the same existing document rewriter without mutating the original style. Browser and native-online styles retain their direct resource URLs, including the existing device workaround that leaves application schemes off online.

Tour construction and style swaps already call `styleFor`; that function now passes the selected style through the shared helper. Both dynamically added DEM sources do the same for their tile URL. `loadedTemplates` converts protocol URLs back to HTTPS before handing them to the existing `fetch` prefetcher. Terrain encoding, tile size, source zooms, relief and view-only provider exclusions are preserved.

This is resource-path qualification, not a claim that every tour is fully cached. The existing corridor prefetch warms HTTP resources and does not guarantee a complete persistent offline package. Native hardware, stored-copy availability and cold misses retain their later acceptance gates.

## Verification

Four new cases fail before the corrections: native offline tour resources, source attribution and two no-legend UI cases. The focused selection passes 607 tests in 34 files without skips, including the existing terrain controls, route layers, offline protocol and map regressions. Seventeen legal-asset tests pass.

A retained browser fixture uses the production `useTerrainMap` hook and its real MapLibre engine. Generated provider responses exercise eleven checkpoints per desktop/phone viewport: startup, Terrarium source settings, the attribution link and exact notice bytes, relief changes, raster/vector style swaps, restored layers, a single deduplicated credit, worker teardown and remount. No provider or Family request reaches the network. All 58 earlier renderer checkpoints remain green. The compiled website sign-in page also passes its unchanged CSP.

The adjacent [evidence record](evidence/trek-521/s07d2c3c3a-terrain-resources.json) records source hashes, checks and build provenance. The new terrain fixture explicitly loads interpreter setup before its schema-bearing graph; its asynchronous boundary is fixture-only. Actual UI cases use an SDK boundary; real-renderer hook checks use generated data and viewport emulation. Neither establishes hosted authentication or official-app/device acceptance.

## Next

The subsequent [S07d2c3c3b checkpoint](maplibre-surface-controls.md) adds application globe/terrain controls outside the tour view and rechecks this terrain hook. The distributable GL/provider/style decision remains in S07d2c3c. S07d3 source-publication review and hosted/recovery gates follow. Production, Supabase, provider selection and public source publication are unchanged.
