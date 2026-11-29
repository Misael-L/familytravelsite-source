import type { RasterDEMSourceSpecification } from 'maplibre-gl';
import { offlineStyle } from '../../native/offlineTiles';

export const ELEVATION_CREDIT = { label: 'Mapzen Terrain Tiles', href: '/legal/DATA-NOTICE.md' } as const;

/** Shared with the tour map: same provider, encoding, offline path and credits. */
export function elevationSource(): RasterDEMSourceSpecification {
  return {
    type: 'raster-dem',
    tiles: [offlineStyle('https://elevation-tiles-prod.s3.amazonaws.com/terrarium/{z}/{x}/{y}.png')],
    tileSize: 256,
    encoding: 'terrarium',
    maxzoom: 15,
    attribution: `<a href="${ELEVATION_CREDIT.href}">${ELEVATION_CREDIT.label}</a>`,
  };
}
