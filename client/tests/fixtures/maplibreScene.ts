// Synthetic, local-only renderer data. No Family records or provider tiles.
import type { StyleSpecification } from 'maplibre-gl';

export const CENTER: [number, number] = [2.3522, 48.8566];
export const LABELS = ['Paris', 'القاهرة', 'ירושלים'];
export const CACHE_ORIGIN = 'https://tiles.openfreemap.org/maplibre-fixture';

export function sceneStyle(base: string): StyleSpecification {
  return {
    version: 8,
    'font-faces': { Fixture: `${base}/fixture-font.ttf` },
    sources: {
      labels: {
        type: 'geojson',
        attribution: 'Synthetic qualification data',
        data: {
          type: 'FeatureCollection',
          features: LABELS.map((name, i) => ({
            type: 'Feature',
            properties: { name },
            geometry: { type: 'Point', coordinates: [CENTER[0] + (i - 1) * 0.006, CENTER[1] + 0.002] },
          })),
        },
      },
      route: {
        type: 'geojson',
        data: {
          type: 'Feature',
          properties: {},
          geometry: {
            type: 'LineString',
            coordinates: [
              [CENTER[0] - 0.01, CENTER[1] - 0.001],
              [CENTER[0] + 0.01, CENTER[1] - 0.001],
            ],
          },
        },
      },
      building: {
        type: 'geojson',
        data: {
          type: 'Feature',
          properties: { height: 80 },
          geometry: {
            type: 'Polygon',
            coordinates: [
              [
                [CENTER[0] - 0.001, CENTER[1] - 0.001],
                [CENTER[0] + 0.001, CENTER[1] - 0.001],
                [CENTER[0] + 0.001, CENTER[1] + 0.001],
                [CENTER[0] - 0.001, CENTER[1] + 0.001],
                [CENTER[0] - 0.001, CENTER[1] - 0.001],
              ],
            ],
          },
        },
      },
      dem: {
        type: 'raster-dem',
        tiles: [`${base}/dem/{z}/{x}/{y}.png`],
        tileSize: 256,
        maxzoom: 0,
        encoding: 'terrarium',
      },
    },
    layers: [
      { id: 'background', type: 'background', paint: { 'background-color': 'aliceblue' } },
      { id: 'route', type: 'line', source: 'route', paint: { 'line-color': 'royalblue', 'line-width': 5 } },
      {
        id: 'buildings',
        type: 'fill-extrusion',
        source: 'building',
        layout: { visibility: 'none' },
        paint: { 'fill-extrusion-height': ['get', 'height'], 'fill-extrusion-color': 'coral' },
      },
      {
        id: 'labels',
        type: 'symbol',
        source: 'labels',
        layout: {
          'text-field': ['get', 'name'],
          'text-font': ['Fixture'],
          'text-size': 18,
          'text-allow-overlap': true,
        },
        paint: { 'text-color': 'black' },
      },
    ],
  };
}
