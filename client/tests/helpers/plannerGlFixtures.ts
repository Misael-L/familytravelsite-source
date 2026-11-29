import { vi } from 'vitest';
import { buildPlace } from './factories';

export interface FakeMarker {
  element: HTMLElement;
  lngLat: number[] | null;
  setLngLat: (ll: number[]) => FakeMarker;
  getLngLat: () => { lng: number; lat: number };
  addTo: (map: unknown) => FakeMarker;
  remove: () => void;
  getElement: () => HTMLElement;
}

export interface FakePopup {
  setLngLat: (ll: unknown) => FakePopup;
  setHTML: (html: string) => FakePopup;
  setText: (text: string) => FakePopup;
  setDOMContent: (node: HTMLElement) => FakePopup;
  addTo: (map: unknown) => FakePopup;
  remove: () => void;
}

/** Map tests need the joined category fields in addition to the saved place. */
export function buildMapPlace<T extends Record<string, unknown>>(overrides?: T) {
  return {
    ...buildPlace(),
    category_name: null,
    category_color: null,
    category_icon: null,
    ...overrides,
  };
}

export function makePlannerMarkerDouble(opts?: { element?: HTMLElement }): FakeMarker {
  const element = opts?.element ?? document.createElement('div');
  const marker: FakeMarker = {
    element,
    lngLat: null,
    setLngLat: vi.fn((ll: number[]) => {
      marker.lngLat = ll;
      return marker;
    }),
    getLngLat: vi.fn(() => ({ lng: Number(marker.lngLat?.[0] ?? 0), lat: Number(marker.lngLat?.[1] ?? 0) })),
    addTo: vi.fn((_map: unknown) => marker),
    remove: vi.fn(),
    getElement: vi.fn(() => element),
  };
  return marker;
}

export function makePlannerPopupDouble(): FakePopup {
  const popup: FakePopup = {
    setLngLat: vi.fn((_ll: unknown) => popup),
    setHTML: vi.fn((_html: string) => popup),
    setText: vi.fn((_text: string) => popup),
    setDOMContent: vi.fn((_node: HTMLElement) => popup),
    addTo: vi.fn((_map: unknown) => popup),
    remove: vi.fn(),
  };
  return popup;
}

interface BoundsDouble {
  extend: ReturnType<typeof vi.fn<(point: unknown) => BoundsDouble>>;
}

export function makePlannerBoundsDouble() {
  let instances: BoundsDouble[] = [];
  return {
    get instances() {
      return instances;
    },
    clear: () => {
      instances = [];
    },
    create: () => {
      const bounds: BoundsDouble = { extend: vi.fn((_point: unknown) => bounds) };
      instances.push(bounds);
      return bounds;
    },
  };
}

/** Stable public-method double for planner renderer integration tests. */
export function makePlannerMapDouble(glCanvasContainer: HTMLElement) {
  return {
    on: vi.fn(),
    off: vi.fn(),
    once: vi.fn(),
    loaded: vi.fn().mockReturnValue(true),
    fitBounds: vi.fn(),
    flyTo: vi.fn(),
    jumpTo: vi.fn(),
    getZoom: vi.fn().mockReturnValue(10),
    getCenter: vi.fn(() => ({ lng: 0, lat: 0 })),
    addControl: vi.fn(),
    removeControl: vi.fn(),
    remove: vi.fn(),
    addSource: vi.fn(),
    getSource: vi.fn().mockReturnValue(null),
    addLayer: vi.fn(),
    // Every overlay that adds a layer takes it away again on cleanup; a real
    // MapLibre/Mapbox map has both halves, and a double with only the adding half
    // fails the teardown rather than the behaviour under test.
    removeLayer: vi.fn(),
    removeSource: vi.fn(),
    setLayoutProperty: vi.fn(),
    getStyle: vi.fn().mockReturnValue({ layers: [] }),
    isStyleLoaded: vi.fn().mockReturnValue(true),
    getCanvasContainer: vi.fn(() => glCanvasContainer),
    getLayer: vi.fn().mockReturnValue(null),
    queryRenderedFeatures: vi.fn().mockReturnValue([]),
    querySourceFeatures: vi.fn().mockReturnValue([]),
    unproject: vi.fn(() => ({ lng: 2.3522, lat: 48.8566 })),
    getProjection: vi.fn(() => ({ type: 'mercator' })),
    getTerrain: vi.fn<() => unknown>(() => null),
    // The MapLibre place pins position themselves with this, so a mock without it
    // never exercises the path the real map takes.
    project: vi.fn((lngLat: [number, number]) => ({ x: lngLat[0] * 10, y: lngLat[1] * 10 })),
    getBounds: vi.fn(() => ({ getSouth: () => 0, getWest: () => 0, getNorth: () => 1, getEast: () => 1 })),
    easeTo: vi.fn(),
    getCanvas: vi.fn(() => document.createElement('canvas')),
    getBearing: vi.fn(() => 0),
    setTerrain: vi.fn(),
    setProjection: vi.fn(),
    setConfigProperty: vi.fn(),
    queryTerrainElevation: vi.fn((): number | null => null),
  };
}
