import type { ExpressionSpecification, GeoJSONSourceSpecification, StyleSpecification } from 'maplibre-gl';

// The three public presets share these name-only expressions. Synthetic features
// below exercise the documented OpenMapTiles schema, without copying any tiles.
export function bilingualName(separator = '\n'): ExpressionSpecification {
  return [
    'case',
    ['has', 'name:nonlatin'],
    ['concat', ['get', 'name:latin'], separator, ['get', 'name:nonlatin']],
    ['coalesce', ['get', 'name_en'], ['get', 'name']],
  ];
}

export const labelFeatures = {
  type: 'FeatureCollection',
  features: [
    {
      name: 'Local city',
      'name:latin': 'Local city',
      'name:nonlatin': 'Local script',
      'name:fr': 'Ville',
      'name:de': 'Stadt',
      'name:zh-Hant': '繁體',
      ref: 'A12',
    },
    { name: 'Fallback city', 'name:fr': '', 'name:de': 'Ort', ref: 'B34' },
  ].map((properties, index) => ({
    type: 'Feature',
    properties,
    geometry: { type: 'Point', coordinates: [2.35 + index * 0.009, 48.8566] },
  })),
} satisfies Exclude<GeoJSONSourceSpecification['data'], string>;

export function labelsStyle(base: string): StyleSpecification {
  return {
    version: 8,
    'font-faces': { Fixture: `${base}/fixture-font.ttf` },
    sources: { tiles: { type: 'vector', url: 'trek-offline://tiles.openfreemap.org/maplibre-fixture/labels.json' } },
    layers: [
      { id: 'background', type: 'background', paint: { 'background-color': 'aliceblue' } },
      {
        id: 'city',
        type: 'symbol',
        source: 'tiles',
        'source-layer': 'place',
        layout: {
          'text-field': bilingualName(),
          'text-font': ['Fixture'],
          'text-size': 20,
          'text-allow-overlap': true,
        },
      },
      {
        id: 'road-ref',
        type: 'symbol',
        source: 'tiles',
        'source-layer': 'place',
        layout: {
          'text-field': ['to-string', ['get', 'ref']],
          'text-font': ['Fixture'],
          'text-size': 14,
          'text-offset': [0, 2],
          'text-allow-overlap': true,
        },
      },
    ],
  };
}
