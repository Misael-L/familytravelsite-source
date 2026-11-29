import type { FillLayerSpecification, StyleSpecification } from 'maplibre-gl';
import { describe, expect, it, vi } from 'vitest';
import { addMaplibreBuildings } from './maplibreBuildings';

function fixture() {
  const footprint: FillLayerSpecification = {
    id: 'building',
    type: 'fill',
    source: 'tiles',
    'source-layer': 'building',
    paint: { 'fill-color': 'silver' },
  };
  const style: StyleSpecification = {
    version: 8,
    sources: { tiles: { type: 'vector', url: 'https://tiles.openfreemap.org/backup_planet' } },
    layers: [footprint, { id: 'labels', type: 'symbol', source: 'tiles' }],
  };
  const addLayer = vi.fn();
  const map = { getStyle: () => style, getLayer: vi.fn<() => unknown>(), addLayer };
  return { map, style, footprint, addLayer };
}

describe('OpenMapTiles building integration', () => {
  it('reuses the footprint source and colour, clamps heights and keeps labels above buildings', () => {
    const { map, style, addLayer } = fixture();
    const original = structuredClone(style);
    addMaplibreBuildings(map);
    expect(addLayer).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'fill-extrusion',
        source: 'tiles',
        'source-layer': 'building',
        minzoom: 14,
        filter: ['!', ['has', 'hide_3d']],
        paint: expect.objectContaining({
          'fill-extrusion-color': 'silver',
          'fill-extrusion-height': ['max', 0, ['coalesce', ['get', 'render_height'], 0]],
          'fill-extrusion-base': [
            'min',
            ['max', 0, ['coalesce', ['get', 'render_min_height'], 0]],
            ['max', 0, ['coalesce', ['get', 'render_height'], 0]],
          ],
        }),
      }),
      'labels'
    );
    expect(style).toEqual(original);
  });

  it('preserves the style-owned Liberty extrusion without adding or changing layers', () => {
    const { map, style, addLayer } = fixture();
    style.layers.push({
      id: 'building-3d',
      type: 'fill-extrusion',
      source: 'tiles',
      'source-layer': 'building',
      filter: ['!', ['has', 'hide_3d']],
      paint: { 'fill-extrusion-height': ['get', 'render_height'] },
    });
    const original = structuredClone(style);
    addMaplibreBuildings(map);
    expect(addLayer).not.toHaveBeenCalled();
    expect(style).toEqual(original);
  });

  it('leaves a disabled view untouched without even inspecting its style', () => {
    const { map } = fixture();
    const read = vi.spyOn(map, 'getStyle');
    addMaplibreBuildings(map, false);
    expect(read).not.toHaveBeenCalled();
    expect(map.addLayer).not.toHaveBeenCalled();
  });

  it('does not duplicate the injected layer or attach another service to an unsupported style', () => {
    const { map, style, footprint, addLayer } = fixture();
    map.getLayer.mockReturnValue({ id: 'trek-openmaptiles-buildings' });
    addMaplibreBuildings(map);
    expect(addLayer).not.toHaveBeenCalled();
    map.getLayer.mockReturnValue(undefined);
    delete footprint.paint;
    addMaplibreBuildings(map);
    expect(addLayer).not.toHaveBeenCalled();
    footprint.paint = { 'fill-color': 'silver' };
    style.sources.tiles = { type: 'geojson', data: { type: 'FeatureCollection', features: [] } };
    addMaplibreBuildings(map);
    expect(addLayer).not.toHaveBeenCalled();
  });
});
