import type { FillExtrusionLayerSpecification, StyleSpecification } from 'maplibre-gl';

/**
 * OpenFreeMap uses OpenMapTiles' render_height/render_min_height attributes.
 * Reuse the style's building source and colour; never add another tile service.
 * Liberty already has an extrusion, whose filters and appearance stay intact.
 */
interface BuildingsMap {
  getStyle(): StyleSpecification | undefined;
  getLayer(id: string): unknown;
  addLayer(layer: FillExtrusionLayerSpecification, beforeId?: string): unknown;
}

export function addMaplibreBuildings(map: BuildingsMap, enabled = true): void {
  if (!enabled) return;
  const style = map.getStyle();
  if (!style || map.getLayer('trek-openmaptiles-buildings')) return;
  if (style.layers.some((layer) => layer.type === 'fill-extrusion' && layer['source-layer'] === 'building')) {
    return;
  }
  const footprint = style.layers.find((layer) => layer.type === 'fill' && layer['source-layer'] === 'building');
  if (footprint?.type !== 'fill' || style.sources[footprint.source]?.type !== 'vector') return;
  const colour = footprint.paint?.['fill-color'];
  if (!colour) return;
  const layer: FillExtrusionLayerSpecification = {
    id: 'trek-openmaptiles-buildings',
    type: 'fill-extrusion',
    source: footprint.source,
    'source-layer': 'building',
    minzoom: 14,
    filter: ['!', ['has', 'hide_3d']],
    paint: {
      'fill-extrusion-color': colour,
      'fill-extrusion-height': ['max', 0, ['coalesce', ['get', 'render_height'], 0]],
      'fill-extrusion-base': [
        'min',
        ['max', 0, ['coalesce', ['get', 'render_min_height'], 0]],
        ['max', 0, ['coalesce', ['get', 'render_height'], 0]],
      ],
      'fill-extrusion-opacity': 0.8,
    },
  };
  map.addLayer(layer, style.layers.find((candidate) => candidate.type === 'symbol')?.id);
}
