// SPDX-License-Identifier: AGPL-3.0-only
// Independently authored against Leaflet 1.9's public API; no React Leaflet source.
import L from 'leaflet';
import { createContext, useContext, useEffect, useImperativeHandle, useState, type ReactNode, type Ref } from 'react';

export interface BindingScope {
  map: L.Map;
  container: LayerContainer;
  source?: L.Layer;
}

/** Public membership operations, also usable by an owned cooperative loader. */
export interface LayerContainer {
  addLayer(layer: L.Layer): void;
  removeLayer(layer: L.Layer): void;
}

export interface LayerProps<T extends L.Layer> {
  children?: ReactNode;
  eventHandlers?: L.LeafletEventHandlerFnMap;
  ref?: Ref<T>;
}

export const Scope = createContext<BindingScope | null>(null);

export function useBindingScope(): BindingScope {
  const scope = useContext(Scope);
  if (!scope) throw new Error('Leaflet bindings require a MapContainer');
  return scope;
}

export function useMap(): L.Map {
  return useBindingScope().map;
}

export function useEvents(target: L.Evented, handlers?: L.LeafletEventHandlerFnMap) {
  useEffect(() => {
    if (!handlers) return;
    target.on(handlers);
    return () => {
      target.off(handlers);
    };
  }, [target, handlers]);
}

export function useMapEvents(handlers: L.LeafletEventHandlerFnMap): L.Map {
  const map = useMap();
  useEvents(map, handlers);
  return map;
}

export function useLayer<T extends L.Layer>(factory: () => T, props: LayerProps<T>): T {
  const { container } = useBindingScope();
  const [layer] = useState<T>(factory);
  useImperativeHandle(props.ref, () => layer, [layer]);
  useEvents(layer, props.eventHandlers);
  useEffect(() => {
    container.addLayer(layer);
    return () => {
      container.removeLayer(layer);
    };
  }, [container, layer]);
  return layer;
}
