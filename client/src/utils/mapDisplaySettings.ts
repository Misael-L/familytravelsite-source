import type { Settings } from '../types';

type DisplaySettings = Pick<
  Settings,
  | 'mapbox_3d_enabled'
  | 'mapbox_quality_mode'
  | 'maplibre_3d_enabled'
  | 'maplibre_quality_mode'
  | 'maplibre_globe_enabled'
  | 'maplibre_terrain_enabled'
>;

/** Display choices belong to their engine; choosing a basemap never copies them. */
export function map3dEnabled(settings: DisplaySettings, provider: string): boolean {
  return provider === 'maplibre-gl'
    ? settings.maplibre_3d_enabled === true
    : provider === 'mapbox-gl' && settings.mapbox_3d_enabled !== false;
}

export function mapAntialiasEnabled(settings: DisplaySettings, provider: string): boolean {
  return provider === 'maplibre-gl'
    ? settings.maplibre_quality_mode === true
    : provider === 'mapbox-gl' && settings.mapbox_quality_mode === true;
}

export function mapGlobeEnabled(settings: DisplaySettings, provider: string): boolean {
  return provider === 'maplibre-gl' && settings.maplibre_globe_enabled === true;
}

export function mapTerrainEnabled(settings: DisplaySettings, provider: string): boolean {
  return provider === 'maplibre-gl' && settings.maplibre_terrain_enabled === true;
}

export function mapDisplayPatch(provider: string, enable3d: boolean, quality: boolean): DisplaySettings {
  if (provider === 'maplibre-gl') {
    return { maplibre_3d_enabled: enable3d, maplibre_quality_mode: quality };
  }
  if (provider === 'mapbox-gl') {
    return { mapbox_3d_enabled: enable3d, mapbox_quality_mode: quality };
  }
  return {};
}

/** MapLibre 6 moved context attributes off the top-level Mapbox options. */
export function mapCanvasOptions(provider: string, quality: boolean) {
  return provider === 'maplibre-gl' ? { canvasContextAttributes: { antialias: quality } } : { antialias: quality };
}
