# S07d2c3c2: library marker surfaces and Journey coordinates

This local checkpoint fixes Journey entries being discarded on the equator or prime meridian and makes MapLibre's covered marker state hide locations from normal hit testing, keyboard focus and accessibility exposure. It also resolves a browser-policy prerequisite found while qualifying the actual booking overlay. No database, production service, saved provider, map control or public source publication is changed.

## Coordinates and missing locations

Both Journey renderers used `if (e.lat && e.lng)`, rejecting valid zero coordinates. They now use the existing shared Journey coordinate validator. Private renderer inputs allow null, matching the entry contract's existing nullable location fields; a missing location remains absent. Validation narrows unknown inputs to finite numbers within latitude/longitude bounds, and rejects missing values, strings and invalid ranges.

Five new component cases fail against the old renderers. They cover zero/boundary coordinates with both injected GL providers and the Leaflet fallback, plus invalid values in both paths. The previous test data that called `(0,0)` a missing location now uses null, as the domain contract requires. No stored coordinate or backend schema is rewritten.

## Covered marker behavior

The pinned SDK documents the public [`maplibregl-marker-covered` class](https://maplibre.org/maplibre-gl-js/docs/API/classes/Marker/). It defaults to dimming a covered marker to 20% opacity, which leaves an invisible location's interactive element in normal browser hit testing and focus navigation. A real-renderer regression reproduces that state before the style fix.

An engine-local stylesheet applies `visibility: hidden` and disables pointer events while the class is present. The SDK removes the class when a location is visible again. This restores the existing element without rewriting its application-owned `display`, coordinates, handlers or identity. The style loads with the MapLibre engine and does not change Mapbox or Leaflet styles.

The SDK already refreshes library markers when the terrain/map reaches idle. Real settled-terrain checks place the default bottom/center anchors and booking endpoints within one CSS pixel of the public ground projection. No application render loop, altitude rewrite, timer or marker recreation is added to compensate for transient tile loading. This is settled-map acceptance; it does not claim every intermediate terrain-loading frame is aligned.

## Browser validation prerequisite

The booking overlay's shared-contract dependency exposed Zod's optional dynamic-code capability probe under the existing strict CSP. Catching the rejection still produced a browser policy event. The app now configures the supported [`jitless` interpreter mode](https://zod.dev/compile) in a bootstrap module before application/schema imports. The fixture uses that same module before its shared-contract imports. The build keeps the configuration in the Zod vendor group, so it executes before schema-bearing application chunks; a source-first import in the main entry alone runs too late after vendor splitting. A retained cold-bootstrap regression checks the actual compiled sign-in page, separately from the widget fixture.

The real browser checks the actual Journey entry update contract: zero and null coordinates remain accepted, while an out-of-range latitude is rejected. The CSP remains unchanged and reports no violations. No validation contract, error locale, dependency version or server configuration is changed.

## Qualification and boundaries

The [qualification record](evidence/trek-521/s07d2c3c2-library-surfaces.json) contains the exact committed sources, test results, build/module provenance, CSS/header comparison and commands. All twenty-three previous renderer checkpoints remain. Six more checkpoints per desktop/phone viewport cover validation under the CSP, hidden covered markers, camera reversal and application layer hiding, passive terrain anchors, the actual booking callback/teardown, and ridge hiding/restoration.

The fixture uses native SDK button markers with the application's bottom/center anchor settings and the actual `ReservationMapboxOverlay` manager on MapLibre. The manager is still Mapbox-typed; two explicit structural casts are confined to the fixture. The booking callbacks, sources, layers, DOM markers and cleanup run through production code. Actual Journey component wiring is covered by the existing SDK-boundary tests; this fixture is not a full Journey page or hosted Family flow. Phone viewport emulation does not establish native-device acceptance.

Only generated local vector/terrain data, typed test bookings and local font assets are used. External requests remain blocked. The cold-bootstrap record checks and retains the exact fixture origin by SHA-256, keeping endpoint literals out of the public source evidence without changing scanner rules. The fixture reads public SDK APIs, DOM geometry and the documented covered class; it does not patch marker updates or inspect private SDK internals. Screenshots and rendered-state records confirm covered/facing transitions, while worker/canvas removal and the earlier offline/font/building/label checks remain included.

## Remaining work

Actual terrain/provider-data controls and the distributable GL/style route remain before S07d3 source-publication review, hosted Edge/Auth, recovery/staging and official-app/device acceptance. No provider or Mapbox-specific visual choice is silently replaced. No outside-chat action is needed for the next local batch.
