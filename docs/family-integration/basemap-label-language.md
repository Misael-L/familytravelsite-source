# S07d2c3c1: basemap label language

This local checkpoint adds UI-language selection to the OpenFreeMap labels used by the planner, Journey and map-settings preview. A shared lifecycle hook applies the current language after loading, after a style reload and when the language changes. It detaches its listeners before map removal and ignores queued work for a disposed map. Language changes preserve the existing map, camera and pins.

Mapbox Standard and Standard Satellite retain their existing import-configuration path. Classic Mapbox styles retain their current labels; this change does not substitute another renderer or change any saved provider/style choice. Raster Leaflet labels remain part of the provider's image tiles. No new map controls, preference fields, dependencies, provider endpoints or CSP allowances are introduced.

## Label contract

The implementation uses the public [`setLayoutProperty` language path](https://maplibre.org/maplibre-gl-js/docs/examples/change-a-maps-language/) and the documented [OpenMapTiles name fields](https://openmaptiles.org/docs/schema/). It changes only name-only text fields in symbol layers backed by an OpenFreeMap vector source, including the existing native offline-protocol form of that source URL. Family GeoJSON labels, plugin sources, road references, literal labels and unsupported custom expressions are left alone. Formatted label sections keep their options and non-name suffixes.

Liberty and Bright each have twenty supported name layers; Positron has sixteen. The three remaining symbol text fields in each document are road references and remain unchanged. Qualification reads the current public style documents, records their hashes and proves that only the name fields change through repeated language switches. Full styles and provider tiles are not copied into this repository.

TREK's Brazilian Portuguese and Greek codes map to `pt` and `el`. Chinese uses script-specific names, regional aliases and then the general Chinese name. Regional locales can fall back to their base language. Missing or empty translations fall back to the local name and then its Latin form; translated content is limited by the provider's tile attributes. The helper emits a string-only expression so it remains valid inside the renderer's formatted text fields. It replaces an existing bilingual name expression as a unit, avoiding duplicated translations in its two branches.

The helper recognizes its own generated expressions, so switching languages a second time also works. It reads the current style on each update instead of caching a stale copy across style replacement. The hook reads language through the normal settings store shared by desktop and phone. It creates no global bus or additional map instance.

## Verification

The [qualification record](evidence/trek-521/s07d2c3c1-basemap-language.json) captures the exact implementation commit, source hashes, commands, public-style hashes, test results and build provenance. Three new view-flow assertions fail against the previous view implementation and pass with the shared binding. Helper cases cover repeated translation, language aliases, unsupported fields, formatted suffixes, offline URLs and provider isolation. Lifecycle cases cover late load, style reload, language changes, queued callbacks and map replacement.

The real MapLibre browser qualification retains all twenty prior renderer checkpoints and adds three language checkpoints in each desktop/phone viewport. Generated local vector tiles exercise selected French and German names, empty/missing translations, Portuguese fallback and Traditional Chinese selection. Assertions inspect the evaluated text fields of actual rendered features, preserve road references and verify an unchanged camera and map identity through language changes and a complete style reload. Worker/canvas teardown, existing globe/terrain pins, offline resources, attribution and CSP checks remain included. This is renderer and viewport qualification, not hosted Family or native-device acceptance.

The existing Family integration tests exercise the actual desktop/phone settings and admin preview through mocked transport/SDK boundaries. Their map double now implements the public style-readiness/listener methods used by the shared language hook. That is test infrastructure, not a new backend or authentication path.

## Remaining work

S07d2c3c remains in progress. Actual terrain/provider-data controls, Journey/reservation library-marker acceptance and a distributable provider route still precede S07d3 publication review and the hosted/recovery/native gates. Mapbox Standard product parity and service/distribution terms remain separate decisions. Production, Supabase and source publication are unchanged. No outside-chat action is needed for the next local batch.
