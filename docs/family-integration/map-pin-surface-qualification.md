# S07d2c3b1: planner pin visibility on globe and terrain

This local checkpoint at `393701753ed82e1460549db8dd348c9ae957c4fa` fixes the planner's hand-positioned MapLibre pins and qualifies their surface behavior before advanced globe/terrain controls are exposed. The same handle serves place, cluster, POI, plugin, route-via, waypoint, assistant and profile-focus pins. No production, database, provider-selection, source-publication or UI-preference change is made.

## Rendering contract

The pinned MapLibre implementation already passes terrain into its public `project()` operation. Pins should use that ground projection directly rather than inventing another altitude offset. The missing part was visibility: projecting a point behind the globe or a nearer terrain ridge can still produce screen coordinates.

For an active globe or terrain surface, the helper reverses the projected pixel through public `unproject()`. That yields the visible surface at the pixel. The original coordinate must agree within twenty metres, using the existing great-circle distance helper; otherwise the pin is hidden with `display: none`, removing its hitbox and keyboard/assistive-technology exposure. This handles wrapped longitudes and poles and allows small numerical or terrain-mesh interpolation differences. Flat Mercator maps skip the reverse projection and distance query entirely.

This uses the [public Map API](https://maplibre.org/maplibre-gl-js/docs/API/classes/Map/), checked against the installed `maplibre-gl@6.16.0` source and declarations. It does not read the SDK's camera, transforms or terrain internals, subclass its markers, or add a second terrain data source to the application. The helper continues to run on the planner's existing render-frame listener; no pointer-rate `move` subscription is added.

A hidden pin retains its previous inline display value and can return as the camera turns or terrain is removed. Invalid coordinates, out-of-range latitude and non-finite projected pixels hide without leaving a clickable stale position. A removed handle ignores queued projection work. Pin coordinates, day/route links and saved Family data do not change.

## Evidence

The adjacent [qualification record](evidence/trek-521/s07d2c3b1-pin-surfaces.json) contains the exact source hashes, commands, committed build, package provenance, browser results and quality checks.

Ten helper cases cover globe hiding/restoration, the antimeridian, world copies, poles, rounding, terrain-ridge hiding/restoration, the flat-map fast path, invalid input, removal and an unavailable inverse projection. Four cases fail before the initial fix, and the separate terrain-ridge case fails before terrain visibility is wired. The existing real planner component test now exercises Mercator, globe and terrain through its actual pin-creation and render callback at a mocked SDK boundary. It confirms that the shared helper is used by the application and restores visibility on the next frame.

The real-engine browser fixture retains every prior renderer checkpoint and adds the actual production pin helper. Desktop and phone viewport runs each pass twenty aggregate checkpoints. They verify far-side globe hiding and camera reversal without recreating handles, dateline/polar projection, unchanged pin transforms during a camera move until the next rendered frame, and terrain alignment/removal/restoration. Hidden pins are excluded from normal browser role queries.

The synthetic Terrarium surface is deliberately non-flat: the centre is approximately 1,234 metres and the comparison point approximately 1,270 metres. The pin agrees within one CSS pixel with an SDK reference sampled on the same frame, while the expected magenta ground point is read from the actual WebGL framebuffer. A separate 1,200-metre synthetic ridge hides the far pin and agrees with the SDK's documented `maplibregl-marker-covered` class; removing terrain restores the existing handle. The SDK clamps the requested ridge camera pitch to its actual 60-degree maximum in this fixture.

The reference marker is explicitly refreshed with its public coordinate setter at render time. A passive move/idle reference can be several pixels behind after terrain loads; the diagnostic records that drift. This comparison establishes same-frame alignment, not automatic terrain synchronization of every library-marker path in Journey/reservations. Those paths and real provider data/controls still require their own acceptance before exposure. The public covered-marker class is documented in the [Marker API](https://maplibre.org/maplibre-gl-js/docs/API/classes/Marker/).

The fixture uses generated local DEM/vector data, the existing font asset and a loopback server, with all external requests blocked except the two intentional aborted cache-miss probes. No Family records, real provider tiles or new service credentials are used. Worker/canvas removal, offline font/terrain reads, missing-resource rejection, attribution, touch/mouse dragging, antialiasing and the earlier building helper remain checked. Phone viewport emulation does not establish native-device acceptance.

## Remaining work

This closes the manual planner-pin prerequisite of S07d2c3b. S07d2c3c still needs basemap-language/style behavior, actual terrain-data/control integration, library-marker acceptance and a distributable provider route. The existing Mapbox-specific choices and distribution question remain intact; no new service or source-distribution right is inferred. S07d3 publication review, hosted Edge/Auth, recovery/staging and official-device acceptance follow. No outside-chat action is needed for the next local batch.
