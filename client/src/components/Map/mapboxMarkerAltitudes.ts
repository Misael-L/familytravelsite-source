import type { PlacePin } from './renderPlacePin';

interface TerrainMap {
  queryTerrainElevation?: (point: [number, number]) => unknown;
}

/** Preserve the existing Mapbox-only throttle and altitude threshold. */
export function createMapboxAltitudeSync(map: TerrainMap, markers: () => ReadonlyMap<number, PlacePin>): () => void {
  let lastAltUpdate = 0;
  return () => {
    const now = performance.now();
    if (now - lastAltUpdate < 80) return; // ~12Hz is plenty
    lastAltUpdate = now;
    markers().forEach((marker) => {
      const ll = marker.getLngLat();
      let alt = 0;
      try {
        const e = typeof map.queryTerrainElevation === 'function' ? map.queryTerrainElevation([ll.lng, ll.lat]) : null;
        if (typeof e === 'number' && Number.isFinite(e)) alt = e;
      } catch {
        /* terrain not ready */
      }
      const curAlt = (ll as typeof ll & { alt?: number }).alt ?? 0;
      if (Math.abs(curAlt - alt) > 0.25) {
        // mapbox-gl accepts a third altitude element at runtime, but its typings
        // only model the 2-tuple form — PinPosition spells the runtime shape out.
        marker.setLngLat([ll.lng, ll.lat, alt]);
      }
    });
  };
}
