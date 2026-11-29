import type { ProjectionSpecification, RasterDEMSourceSpecification, TerrainSpecification } from 'maplibre-gl';
import { elevationSource } from './elevationSource';

export const MAPLIBRE_TERRAIN_SOURCE = 'family-mapzen-terrain';
interface SurfaceMap {
  on(type: 'style.load', listener: () => void): unknown;
  off(type: 'style.load', listener: () => void): unknown;
  isStyleLoaded(): boolean | void;
  setProjection(projection: ProjectionSpecification): unknown;
  getSource(id: string): unknown;
  addSource(id: string, source: RasterDEMSourceSpecification): unknown;
  setTerrain(terrain: TerrainSpecification): unknown;
}

/** Caller rebuilds when a preference changes; reapply opt-ins on style reload. */
export function bindMaplibreSurface(map: SurfaceMap, globe: boolean, terrain: boolean): () => void {
  if (!globe && !terrain) return () => {};
  const apply = () => {
    if (globe) map.setProjection({ type: 'globe' });
    if (terrain) {
      if (!map.getSource(MAPLIBRE_TERRAIN_SOURCE)) map.addSource(MAPLIBRE_TERRAIN_SOURCE, elevationSource());
      map.setTerrain({ source: MAPLIBRE_TERRAIN_SOURCE, exaggeration: 1 });
    }
  };
  map.on('style.load', apply);
  if (map.isStyleLoaded()) apply();
  return () => {
    map.off('style.load', apply);
  };
}
