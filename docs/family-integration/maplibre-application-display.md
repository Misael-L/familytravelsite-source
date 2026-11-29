# S07d2c3a: Family MapLibre display integration

Current manual pin/surface follow-up: [S07d2c3b1](map-pin-surface-qualification.md). The sections below preserve the S07d2c3a display checkpoint.

This checkpoint implements the first application slice of S07d2c3 at `fca7bbdad05078a41a23b41132a5865a468a30f8` (display integration `ed849b57f`, fixture pins `7ee812b78`, canvas API correction `fca7bbdad`). Family's desktop and phone settings now offer separate MapLibre **Tilted 3D view** and **Smoother map edges** controls. Planner, Journey and the settings preview consume those choices. Both controls start off, retaining the previous MapLibre camera/antialias defaults. No production, Supabase, source-publication or provider-selection change is made.

## Save boundary and corrected behavior

The previous renderer paths always read `mapbox_quality_mode`, including when MapLibre was selected, and sent the legacy top-level `antialias` option. MapLibre 6 ignores that option: its actual WebGL setting is `canvasContextAttributes.antialias`. The new shared canvas-options helper maps each provider to its supported API. A red-before-green renderer regression and a real WebGL context on/off round trip guard this boundary. Family's picker also hid all display controls for MapLibre. The new provider-aware settings model separates both engines' choices; changing provider does not copy flags, style URLs, tokens or named map selections.

These are device performance/display preferences, so they use the existing Family settings facade and local storage, not new database columns or a new RPC. `fta_maplibre_3d_enabled` and `fta_maplibre_quality_mode` are independent of the existing Mapbox keys. The Family settings store hydrates and saves them locally. Named map selection still uses `update_my_map_preference`; the existing refusal of raw provider/style writes remains in place. No new flags are added to the stock server's settings form or posted through that form.

The picker reads the store directly instead of maintaining a mirrored pair of React states. It restores the previous displayed values on a failed save while the same actor is current. Two integration cases operate the real desktop and phone settings screens through the Family facade: they toggle MapLibre controls, inspect the exact outgoing patches, assert no additional Supabase RPC, reload through the real settings store and switch to Mapbox. The original Mapbox values and globe preference survive.

## Geometry and camera policy

`addMaplibreBuildings` reuses the selected OpenFreeMap style's OpenMapTiles vector building source. Liberty's own `building-3d` layer is preserved, including its appearance/filter. For styles with only building footprints, such as Bright and Positron, the helper adds an extrusion below labels, reuses the footprint colour, respects `hide_3d`, and reads `render_height` and `render_min_height`. Heights are bounded against negative/missing values and bases above the roof. It never adds a second tile source or service. Unsupported styles are left intact.

The enabled view pitches the camera to 45 degrees in the preview/planner and in fullscreen Journey. Existing Journey framing and focus behavior use the same choice. The antialias switch changes antialiasing alone for MapLibre; it does not advertise globe projection or terrain. Turning the tilted view off preserves style-owned layers, as the existing Mapbox path does, and restores the unpitched camera. This is why the label describes a tilted view rather than promising to remove every style-owned extrusion.

Mapbox's terrain predicates, Standard handling, globe option, language configuration and altitude synchronization remain provider-specific. MapLibre does not acquire Mapbox's DEM, source URLs, token writes or Standard API calls. The settings preview now shares the existing `initialMapStyle` native/offline rewrite used by planner and Journey.

Planner DOM pins retain their render-cadence positioning. That helper and the typed test fixtures were extracted from their oversized files instead of raising limits. The source/test size allowances shrink. This extraction does not add globe occlusion or terrain altitude support.

## Qualification and limits

The adjacent [evidence record](evidence/trek-521/s07d2c3a-application-display.json) records the committed build, test selections, browser results, gates, source hashes and package provenance. The actual Family screens and application renderers are exercised at mocked transport/SDK boundaries. A separate real-engine browser run draws buildings from synthetic OpenMapTiles-shaped vector tiles with the production helper, in desktop and phone viewports. It preserves all previous renderer/protocol checkpoints, measures the actual antialias context attribute while switching it on/off, and checks worker/canvas teardown (fourteen checkpoints per viewport). These fixtures contain no Family records or provider tiles.

Both new labels have translations in all 28 locales. The shared locale parity and formatting checks pass. The included client TypeScript check, strict checks for the new helpers/fixtures and targeted lint are recorded separately; legacy Family files remain excluded by the existing lint/type configuration and are covered through the integration tests and fresh build. The two synthetic tile-generation tools are explicitly pinned at the exact versions already present in the lock. The updated lock validates with npm in offline mode without fetching or changing package contents. New-scope unused/unlisted findings are zero; no whole-workspace warning/strict-ratchet result is claimed.

S07d2c3 remains in progress. Next work must qualify planner pin occlusion/altitude before globe or terrain, implement application basemap-language behavior, and resolve the retained Mapbox-specific visual choices and distribution route. The existing SDK/protocol fixture success does not establish that application parity, official-app acceptance, or new service/distribution rights. S07d3 source-publication review, hosted Edge/Auth checks and S08 recovery/staging remain later gates. No outside-chat action is needed for the next local batch.
