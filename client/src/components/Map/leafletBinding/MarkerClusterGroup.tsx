// SPDX-License-Identifier: AGPL-3.0-only
import L from 'leaflet';
import 'leaflet.markercluster';
import { useEffect, useImperativeHandle, useState } from 'react';
import { LayerChildren } from './LayerChildren';
import { clusterMembership, type ClusterGroup, type ClusterOptions } from './clusterMembership';
import { useBindingScope, useEvents, type LayerProps } from './scope';

type ClusterEvents = L.LeafletEventHandlerFnMap & { clusterclick?: L.LeafletMouseEventHandlerFn };

export default function MarkerClusterGroup({
  children,
  eventHandlers,
  ref,
  ...options
}: ClusterOptions & Omit<LayerProps<ClusterGroup>, 'eventHandlers'> & { eventHandlers?: ClusterEvents }) {
  const { container, map } = useBindingScope();
  const [owned] = useState(() => {
    const factory = L as typeof L & { markerClusterGroup(options: ClusterOptions): ClusterGroup };
    // The component owns yielding/cancellation; the plugin must never start its own timer.
    const {
      chunkedLoading: _chunked,
      chunkInterval: _interval,
      chunkDelay: _delay,
      chunkProgress: _progress,
      ...pluginOptions
    } = options;
    const group = factory.markerClusterGroup({ ...pluginOptions, chunkedLoading: false });
    return { group, membership: clusterMembership(group, options) };
  });
  useImperativeHandle(ref, () => owned.group, [owned]);
  useEvents(owned.group, eventHandlers);
  useEffect(() => {
    const stop = () => owned.membership.deactivate();
    // Leaflet fires unload before detaching layers. Clear while the plugin still
    // has a map, since its public clearLayers leaves its old tree when detached.
    map.on('unload', stop);
    container.addLayer(owned.group);
    owned.membership.activate();
    return () => {
      map.off('unload', stop);
      owned.membership.deactivate();
      container.removeLayer(owned.group);
    };
  }, [container, map, owned]);
  return (
    <LayerChildren layer={owned.group} container={owned.membership}>
      {children}
    </LayerChildren>
  );
}
