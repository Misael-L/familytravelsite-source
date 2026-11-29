import type { Map as GlMap } from 'maplibre-gl';
import { makePlacePin, type PlacePin } from '../../src/components/Map/renderPlacePin';
import { CENTER } from './maplibreScene';

type Point = { id: string; lng: number; lat: number };
const GROUND = { id: 'ground', lng: CENTER[0] + 0.004, lat: CENTER[1] - 0.002 };

/** Real application pins and a separate SDK marker, attached to the real canvas. */
export function createPinProbes(map: GlMap, engine: Pick<typeof import('maplibre-gl'), 'Marker'>) {
  const layer = document.createElement('div');
  layer.className = 'render-pin-layer';
  map.getCanvasContainer().append(layer);
  let pins: Array<{ id: string; handle: PlacePin; identity: number }> = [];
  let identity = 0;
  let reference: InstanceType<typeof engine.Marker> | null = null;
  let coveredReference: InstanceType<typeof engine.Marker> | null = null;
  let groundPixel: number[] | null = null;
  let maxReferenceDrift = 0;
  let cadence: { before: string; immediate: string } | null = null;
  const setPoints = (points: Point[]) => {
    pins.forEach(({ handle }) => handle.remove());
    reference?.remove();
    reference = null;
    coveredReference?.remove();
    coveredReference = null;
    groundPixel = null;
    pins = points.map((point) => {
      const el = document.createElement('button');
      el.className = 'render-pin';
      el.dataset.probe = point.id;
      el.textContent = point.id;
      return { id: point.id, identity: ++identity, handle: makePlacePin(map, layer, el, point.lng, point.lat) };
    });
  };
  const draw = () => {
    pins.forEach(({ handle }) => handle.reposition());
    if (coveredReference) coveredReference.setLngLat(coveredReference.getLngLat());
    if (!reference) return;
    // SDK markers update on move/idle; compare the two implementations at the
    // same rendered terrain frame using only its public coordinate setter.
    const oldCenter = center(reference.getElement());
    const canvasBox = map.getCanvas().getBoundingClientRect();
    const p = map.project([GROUND.lng, GROUND.lat]);
    maxReferenceDrift = Math.max(
      maxReferenceDrift,
      Math.hypot(oldCenter[0] - canvasBox.x - p.x, oldCenter[1] - canvasBox.y - p.y)
    );
    reference.setLngLat([GROUND.lng, GROUND.lat]);
    const canvas = map.getCanvas();
    const context = canvas.getContext('webgl2');
    if (!context) return;
    const ratio = canvas.width / canvas.clientWidth;
    const pixel = new Uint8Array(4);
    context.readPixels(
      Math.round(p.x * ratio),
      canvas.height - 1 - Math.round(p.y * ratio),
      1,
      1,
      context.RGBA,
      context.UNSIGNED_BYTE,
      pixel
    );
    groundPixel = [...pixel];
  };
  map.on('render', draw);
  map.on('idle', draw);
  const snapshot = () => {
    const canvasBox = map.getCanvas().getBoundingClientRect();
    return {
      cadence,
      coveredReference: coveredReference?.getElement().classList.contains('maplibregl-marker-covered') ?? null,
      groundPixel,
      maxReferenceDrift,
      groundElevation: reference ? map.queryTerrainElevation([GROUND.lng, GROUND.lat]) : null,
      reference: reference ? center(reference.getElement()) : null,
      pins: pins.map(({ id, handle, identity }) => {
        const position = handle.getLngLat();
        const projected = map.project([position.lng, position.lat]);
        const actual = center(handle.el);
        return {
          id,
          identity,
          position,
          visible: handle.el.style.display !== 'none',
          actual,
          projected: [canvasBox.x + projected.x, canvasBox.y + projected.y],
          transform: handle.el.style.transform,
        };
      }),
    };
  };
  return {
    snapshot,
    globe() {
      setPoints([
        { id: 'near', lng: 0, lat: 0 },
        { id: 'far', lng: 180, lat: 0 },
      ]);
      map.setTerrain(null);
      map.setProjection({ type: 'globe' });
      map.jumpTo({ center: [0, 0], zoom: 1.1, pitch: 0 });
    },
    reverse() {
      map.jumpTo({ center: [180, 0] });
    },
    dateline() {
      setPoints([{ id: 'dateline', lng: -179.9, lat: 35 }]);
      map.jumpTo({ center: [179.9, 35] });
    },
    pole() {
      setPoints([{ id: 'pole', lng: 180, lat: 89.999 }]);
      map.jumpTo({ center: [0, 80] });
    },
    cadence() {
      map.setProjection({ type: 'mercator' });
      map.jumpTo({ center: CENTER, zoom: 14, pitch: 0 });
      setPoints([GROUND]);
      const before = pins[0].handle.el.style.transform;
      map.jumpTo({ center: [CENTER[0] + 0.002, CENTER[1]] });
      cadence = { before, immediate: pins[0].handle.el.style.transform };
    },
    terrain() {
      map.setProjection({ type: 'mercator' });
      map.jumpTo({ center: CENTER, zoom: 14, pitch: 50 });
      setPoints([GROUND]);
      if (!map.getSource('probe-ground')) {
        map.addSource('probe-ground', {
          type: 'geojson',
          data: {
            type: 'Feature',
            properties: {},
            geometry: { type: 'Point', coordinates: [GROUND.lng, GROUND.lat] },
          },
        });
        map.addLayer({
          id: 'probe-ground',
          type: 'circle',
          source: 'probe-ground',
          paint: {
            'circle-color': 'magenta',
            'circle-radius': 8,
            'circle-pitch-alignment': 'map',
          },
        });
        map.addSource('probe-dem', {
          type: 'raster-dem',
          encoding: 'terrarium',
          tileSize: 256,
          maxzoom: 14,
          tiles: [`${location.origin}/probe-dem/{z}/{x}/{y}.png`],
        });
      }
      const el = document.createElement('span');
      el.className = 'render-reference';
      reference = new engine.Marker({ element: el, anchor: 'center', subpixelPositioning: true })
        .setLngLat([GROUND.lng, GROUND.lat])
        .addTo(map);
      map.setTerrain({ source: 'probe-dem', exaggeration: 1 });
    },
    ridge() {
      const behind = { id: 'behind-ridge', lng: CENTER[0], lat: CENTER[1] + 0.006 };
      map.setProjection({ type: 'mercator' });
      map.jumpTo({ center: CENTER, zoom: 13, pitch: 75 });
      setPoints([{ id: 'before-ridge', lng: CENTER[0], lat: CENTER[1] }, behind]);
      if (!map.getSource('ridge-dem'))
        map.addSource('ridge-dem', {
          type: 'raster-dem',
          encoding: 'terrarium',
          tileSize: 256,
          maxzoom: 14,
          tiles: [`${location.origin}/ridge-dem/{z}/{x}/{y}.png`],
        });
      const el = document.createElement('span');
      el.className = 'render-reference ridge-reference';
      coveredReference = new engine.Marker({ element: el, anchor: 'center', opacity: 1, opacityWhenCovered: 0 })
        .setLngLat([behind.lng, behind.lat])
        .addTo(map);
      map.setTerrain({ source: 'ridge-dem', exaggeration: 1 });
    },
    flat() {
      map.setTerrain(null);
    },
    restoreTerrain() {
      map.setTerrain({ source: 'probe-dem', exaggeration: 1 });
    },
    remove() {
      map.off('render', draw);
      map.off('idle', draw);
      pins.forEach(({ handle }) => handle.remove());
      pins = [];
      reference?.remove();
      reference = null;
      coveredReference?.remove();
      coveredReference = null;
      layer.remove();
    },
  };
}

function center(el: HTMLElement): [number, number] {
  const box = el.getBoundingClientRect();
  return [box.x + box.width / 2, box.y + box.height / 2];
}
