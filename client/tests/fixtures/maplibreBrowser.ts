import { applyBasemapLanguage } from '../../src/components/Map/basemapLabels';
import { OPENFREEMAP_DEFAULT_STYLE } from '../../src/components/Map/glProviders';
import '../../src/validationRuntime';
import { labelsStyle } from './basemapLabelsScene';
import { createLibraryMarkerProbes } from './libraryMarkerProbes';
// Real pinned engine/public helpers only; never imported by the application.
import type { Map as GlMap, Marker, StyleSpecification } from 'maplibre-gl';
import gl from '../../src/components/Map/engines/maplibre';
import { buildGlMap } from '../../src/components/Map/glSupport';
import { addMaplibreBuildings } from '../../src/components/Map/maplibreBuildings';
import { bindMaplibreSurface, MAPLIBRE_TERRAIN_SOURCE } from '../../src/components/Map/maplibreSurface';
import { offlineProtocol, toOfflineUrl } from '../../src/native/offlineTiles';
import { VECTOR_CACHE } from '../../src/sync/glPrefetcher';
import { mapCanvasOptions } from '../../src/utils/mapDisplaySettings';
import './maplibreBrowser.css';
import { openMapTilesScene } from './maplibreBuildingsScene';
import { CACHE_ORIGIN, CENTER, sceneStyle } from './maplibreScene';
import { createPinProbes } from './renderPinProbes';

function startFixture(root: HTMLElement) {
  const controls = document.createElement('nav');
  controls.className = 'gl-controls';
  const container = document.createElement('div');
  container.className = 'gl-map';
  const output = document.createElement('output');
  output.className = 'gl-status';
  output.dataset.testid = 'gl-state';
  root.append(controls, container, output);
  let map: GlMap | null = null,
    marker: Marker | null = null;
  let probes: ReturnType<typeof createPinProbes> | null = null;
  let library: ReturnType<typeof createLibraryMarkerProbes> | null = null;
  let unbindSurface = () => {};
  let surfaceFlags = { globe: false, terrain: false };
  let epoch = 0,
    removed = 0,
    drags = 0,
    lateResizes = 0,
    styleLoads = 0;
  let labelLanguage: string | null = null;
  let cached = false,
    missingRejected = false;
  const errors: string[] = [];
  const protocolRequests: string[] = [];
  const sample = () => {
    const current = map;
    const canvas = current?.getCanvas();
    const context = canvas?.getContext('webgl2');
    const terrainSpec = current?.getStyle()?.sources[MAPLIBRE_TERRAIN_SOURCE];
    output.textContent = JSON.stringify({
      localizedLabels:
        current?.isStyleLoaded() && current.getLayer('city')
          ? ['city', 'road-ref'].map((id) => ({
              id,
              labels: [
                ...new Set(
                  current
                    .queryRenderedFeatures({ layers: [id] })
                    .map((feature) =>
                      feature.layer.type === 'symbol' ? String(feature.layer.layout?.['text-field']) : ''
                    )
                ),
              ].sort(),
            }))
          : [],
      camera: current
        ? {
            center: current.getCenter().toArray(),
            zoom: current.getZoom(),
            pitch: current.getPitch(),
            bearing: current.getBearing(),
          }
        : null,
      library: library?.snapshot(),
      projectedPins: probes?.snapshot(),
      epoch,
      styleLoads,
      removed,
      drags,
      lateResizes,
      cached,
      protocolRequests,
      missingRejected,
      errors,
      ready: !!current?.loaded(),
      zoom: current?.getZoom(),
      pitch: current?.getPitch(),
      projection: current ? (current.getProjection()?.type ?? 'mercator') : null,
      terrain: !!current?.getTerrain(),
      surfaceFlags,
      applicationTerrain: current?.getTerrain()?.source === MAPLIBRE_TERRAIN_SOURCE,
      terrainAttribution: terrainSpec?.type === 'raster-dem' ? terrainSpec.attribution : null,
      applicationBuildings: !!current?.getLayer('trek-openmaptiles-buildings'),
      applicationHeight: current?.getLayer('trek-openmaptiles-buildings')
        ? current.getPaintProperty('trek-openmaptiles-buildings', 'fill-extrusion-height')
        : null,
      elevation: current?.queryTerrainElevation(CENTER),
      labels:
        current?.isStyleLoaded() && current.getLayer('labels')
          ? [...new Set(current.queryRenderedFeatures({ layers: ['labels'] }).map((f) => f.properties.name))].sort()
          : [],
      buildingFeatures:
        current?.isStyleLoaded() && (current.getLayer('buildings') || current.getLayer('trek-openmaptiles-buildings'))
          ? current.queryRenderedFeatures({
              layers: [current.getLayer('trek-openmaptiles-buildings') ? 'trek-openmaptiles-buildings' : 'buildings'],
            }).length
          : 0,
      pin: marker?.getLngLat().toArray(),
      canvas: canvas ? [canvas.width, canvas.height] : null,
      webgl2: !!context,
      antialias: context?.getContextAttributes()?.antialias,
      canvasCount: container.querySelectorAll('canvas').length,
    });
  };
  const remove = () => {
    unbindSurface();
    unbindSurface = () => {};
    library?.remove();
    library = null;
    probes?.remove();
    probes = null;
    const old = map;
    map = null;
    marker = null;
    if (old) {
      removed++;
      old.remove();
    }
    sample();
  };
  const create = (
    style: StyleSpecification | string = sceneStyle(location.origin),
    quality = false,
    surface = { globe: false, terrain: false }
  ) => {
    remove();
    epoch++;
    const current = buildGlMap(
      () =>
        new gl.Map({
          container,
          style,
          center: CENTER,
          zoom: 14,
          attributionControl: { compact: true },
          aroundCenter: false,
          fadeDuration: 0,
          ...mapCanvasOptions('maplibre-gl', quality),
        })
    );
    if (!current) throw Error('Real WebGL2 renderer is unavailable');
    map = current;
    surfaceFlags = surface;
    unbindSurface = bindMaplibreSurface(current, surface.globe, surface.terrain);
    probes = createPinProbes(current, gl);
    library = createLibraryMarkerProbes(current, gl);
    const pin = document.createElement('button');
    pin.textContent = 'Pin';
    pin.className = 'gl-pin';
    marker = new gl.Marker({ element: pin, draggable: true }).setLngLat(CENTER).addTo(current);
    marker.on('dragend', () => {
      drags++;
      sample();
    });
    const popup = new gl.Popup().setText('<img src=x onerror=alert(1)>');
    marker.setPopup(popup);
    current.addControl(new gl.NavigationControl());
    current.on('error', (e) => {
      errors.push(e.error.message);
      sample();
    });
    current.on('idle', () => queueMicrotask(sample));
    current.on('style.load', () => {
      styleLoads++;
      sample();
    });
    current.on('moveend', sample);
    current.on('resize', () => {
      if (map !== current) lateResizes++;
      sample();
    });
    sample();
  };
  const button = (name: string, action: () => void) => {
    const element = document.createElement('button');
    element.textContent = name;
    element.addEventListener('click', action);
    controls.append(element);
  };
  button('Sample map', sample);
  button('Antialias on', () => create(undefined, true));
  button('Antialias off', () => create(undefined, false));
  button('Open popup', () => marker?.togglePopup());
  button('3D buildings', () => {
    map?.setLayoutProperty('buildings', 'visibility', 'visible');
    map?.jumpTo({ pitch: 55 });
  });
  button('Application buildings', () => {
    create(openMapTilesScene(location.origin));
    map?.once('load', () => {
      if (!map) return;
      addMaplibreBuildings(map);
      map.jumpTo({ pitch: 45 });
    });
  });
  button('Language labels', () => {
    void (async () => {
      const cache = await caches.open(VECTOR_CACHE);
      await cache.put(
        `${CACHE_ORIGIN}/labels.json`,
        new Response(
          JSON.stringify({
            tilejson: '3.0.0',
            tiles: [`${location.origin}/labels/{z}/{x}/{y}.pbf`],
            minzoom: 0,
            maxzoom: 16,
          })
        )
      );
      labelLanguage = 'fr';
      create(labelsStyle(location.origin));
      map?.once('load', () => {
        if (map) applyBasemapLanguage(map, 'maplibre-gl', OPENFREEMAP_DEFAULT_STYLE, labelLanguage ?? 'en');
      });
    })().catch((error) => {
      errors.push(String(error));
      sample();
    });
  });
  for (const language of ['de', 'br', 'zhTw']) {
    button(`Label ${language}`, () => {
      labelLanguage = language;
      if (map) applyBasemapLanguage(map, 'maplibre-gl', OPENFREEMAP_DEFAULT_STYLE, language);
    });
  }
  button('Reload label style', () => {
    if (!map) return;
    map.once('style.load', () => {
      if (map) applyBasemapLanguage(map, 'maplibre-gl', OPENFREEMAP_DEFAULT_STYLE, labelLanguage ?? 'en');
    });
    map.setStyle(labelsStyle(location.origin), { diff: false });
  });
  button('Terrain', () => map?.setTerrain({ source: 'dem', exaggeration: 1 }));
  for (const [label, globe, terrain] of [
    ['Application globe', true, false],
    ['Application relief', false, true],
    ['Application globe relief', true, true],
    ['Application flat', false, false],
  ] as const) {
    button(label, () => {
      cached = false;
      create(sceneStyle(location.origin), false, { globe, terrain });
      map?.once('load', () =>
        map?.jumpTo({ center: globe ? [10, 20] : CENTER, zoom: globe ? 1.1 : 14, pitch: globe ? 0 : 55 })
      );
    });
  }
  button('Reload application surface', () => map?.setStyle(sceneStyle(location.origin), { diff: false }));
  button('Globe', () => {
    map?.setTerrain(null);
    map?.setProjection({ type: 'globe' });
    map?.jumpTo({ center: [10, 20], zoom: 1.1, pitch: 0 });
  });
  button('Mercator', () => {
    map?.setTerrain(null);
    map?.setProjection({ type: 'mercator' });
    map?.jumpTo({ center: CENTER, zoom: 14, pitch: 0 });
  });
  button('Library globe', () => {
    create();
    map?.once('load', () => library?.globe());
  });
  button('Library reverse', () => library?.reverse());
  button('Library hide', () => library?.hide());
  button('Library show', () => library?.show());
  button('Library terrain', () => library?.terrain());
  button('Library ridge', () => library?.ridge());
  button('Library flat', () => library?.flat());
  button('Clear bookings', () => library?.clearBookings());
  button('Probe globe pins', () => probes?.globe());
  button('Reverse globe pins', () => probes?.reverse());
  button('Probe dateline pin', () => probes?.dateline());
  button('Probe pole pin', () => probes?.pole());
  button('Probe pin cadence', () => probes?.cadence());
  button('Probe terrain pins', () => probes?.terrain());
  button('Probe ridge pins', () => probes?.ridge());
  button('Probe flat pins', () => probes?.flat());
  button('Restore terrain pins', () => probes?.restoreTerrain());
  button('Resize map', () => {
    container.style.inlineSize = container.style.inlineSize ? '' : '70%';
  });
  button('Remove map', remove);
  button('Create map', () => {
    cached = false;
    create();
  });
  button('Use cached style', () => {
    void useCachedStyle().catch((error) => {
      errors.push(String(error));
      sample();
    });
  });
  async function useCachedStyle() {
    const cache = await caches.open(VECTOR_CACHE);
    await cache.put(`${CACHE_ORIGIN}/style.json`, new Response(JSON.stringify(sceneStyle(CACHE_ORIGIN))));
    for (const path of ['/fixture-font.ttf', '/dem/0/0/0.png']) {
      const response = await fetch(path);
      if (!response.ok) throw Error('Missing fixture resource');
      await cache.put(CACHE_ORIGIN + path, response);
    }
    // Explicit protocol qualification in a browser, not an emulated native platform.
    gl.addProtocol('trek-offline', (params, controller) => {
      protocolRequests.push(params.url);
      return offlineProtocol(params, controller);
    });
    cached = true;
    create(toOfflineUrl(`${CACHE_ORIGIN}/style.json`));
  }
  button('Probe missing resource', () => {
    void offlineProtocol(
      { url: toOfflineUrl(`${CACHE_ORIGIN}/missing.png`), type: 'arrayBuffer' },
      new AbortController()
    )
      .then(() => {
        errors.push('Uncached resource unexpectedly resolved');
        sample();
      })
      .catch(() => {
        missingRejected = true;
        sample();
      });
  });
  create();
}

const root = document.getElementById('root');
if (!root) throw Error('Fixture root is required');
startFixture(root);
