// SPDX-License-Identifier: AGPL-3.0-only
import type L from 'leaflet';
import type { LayerContainer } from './scope';

export interface ClusterMarker extends L.Marker {
  getChildCount(): number;
  getAllChildMarkers(): L.Marker[];
  getBounds(): L.LatLngBounds;
  spiderfy(): void;
  unspiderfy(): void;
}

export interface ClusterGroup extends L.FeatureGroup {
  addLayers(layers: L.Layer[]): this;
  removeLayers(layers: L.Layer[]): this;
  getVisibleParent(marker: unknown): L.Marker | null;
  refreshClusters(): this;
  zoomToShowLayer(marker: L.Marker, callback?: () => void): void;
}

/** Options used by our call sites and their public markercluster counterparts. */
export interface ClusterOptions extends L.LayerOptions {
  maxClusterRadius?: number | ((zoom: number) => number);
  iconCreateFunction?: (cluster: ClusterMarker) => L.Icon | L.DivIcon;
  spiderfyOnMaxZoom?: boolean;
  spiderfyDistanceMultiplier?: number;
  showCoverageOnHover?: boolean;
  zoomToBoundsOnClick?: boolean;
  animate?: boolean;
  animateAddingMarkers?: boolean;
  removeOutsideVisibleBounds?: boolean;
  disableClusteringAtZoom?: number;
  singleMarkerMode?: boolean;
  spiderLegPolylineOptions?: L.PolylineOptions;
  chunkedLoading?: boolean;
  chunkInterval?: number;
  chunkDelay?: number;
  chunkProgress?: (processed: number, total: number, elapsed: number) => void;
}

/**
 * Own the pending work instead of using the plugin's uncancellable addLayers timer.
 * Every plugin call is synchronous and uses public methods; no plugin/global patch.
 */
export function clusterMembership(
  group: ClusterGroup,
  options: ClusterOptions
): LayerContainer & {
  activate(): void;
  deactivate(): void;
} {
  const members = new Set<L.Layer>();
  const pending = new Set<L.Layer>();
  let active = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let processed = 0;
  let started = 0;
  const schedule = () => {
    if (!active || timer !== undefined || !pending.size) return;
    timer = setTimeout(flush, Math.max(0, options.chunkDelay ?? 50));
  };
  const flush = () => {
    timer = undefined;
    if (!active || !pending.size) return;
    const tickStarted = performance.now();
    do {
      const batch = Array.from(pending).slice(0, 200);
      for (const layer of batch) pending.delete(layer);
      group.addLayers(batch);
      processed += batch.length;
      if (!active) return; // a layeradd callback can remove the owning view
      options.chunkProgress?.(processed, processed + pending.size, performance.now() - started);
    } while (
      pending.size &&
      (!options.chunkedLoading || performance.now() - tickStarted < Math.max(0, options.chunkInterval ?? 200))
    );
    schedule();
  };
  return {
    addLayer(layer) {
      if (members.has(layer)) return;
      members.add(layer);
      if (!pending.size && timer === undefined) {
        processed = 0;
        started = performance.now();
      }
      pending.add(layer);
      schedule();
    },
    removeLayer(layer) {
      members.delete(layer);
      pending.delete(layer);
      group.removeLayer(layer);
    },
    activate() {
      active = true;
      processed = 0;
      started = performance.now();
      for (const layer of members) if (!group.hasLayer(layer)) pending.add(layer);
      schedule();
    },
    deactivate() {
      active = false;
      if (timer !== undefined) clearTimeout(timer);
      timer = undefined;
      pending.clear();
      group.clearLayers();
    },
  };
}
