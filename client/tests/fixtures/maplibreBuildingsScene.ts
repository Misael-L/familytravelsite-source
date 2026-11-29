import type { GeoJSONSourceSpecification, StyleSpecification } from 'maplibre-gl';

/** Synthetic OpenMapTiles-shaped data; not a copy of any provider tile. */
export const buildingFeature = {
  type: 'Feature',
  properties: { render_height: 80, render_min_height: 4 },
  geometry: {
    type: 'Polygon',
    coordinates: [
      [
        [2.3512, 48.8556],
        [2.3532, 48.8556],
        [2.3532, 48.8576],
        [2.3512, 48.8576],
        [2.3512, 48.8556],
      ],
    ],
  },
} satisfies Exclude<GeoJSONSourceSpecification['data'], string>;

export function openMapTilesScene(base: string): StyleSpecification {
  return {
    version: 8,
    sources: {
      tiles: {
        type: 'vector',
        tiles: [`${base}/buildings/{z}/{x}/{y}.pbf`],
        maxzoom: 16,
        attribution: 'Synthetic qualification data',
      },
    },
    layers: [
      { id: 'background', type: 'background', paint: { 'background-color': 'aliceblue' } },
      { id: 'building', type: 'fill', source: 'tiles', 'source-layer': 'building', paint: { 'fill-color': 'coral' } },
    ],
  };
}
