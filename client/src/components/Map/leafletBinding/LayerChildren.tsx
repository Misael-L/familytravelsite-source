// SPDX-License-Identifier: AGPL-3.0-only
import L from 'leaflet';
import { useMemo, type ReactNode } from 'react';
import { Scope, useBindingScope, type LayerContainer } from './scope';

export function LayerChildren({
  layer,
  children,
  container,
}: {
  layer: L.Layer;
  children?: ReactNode;
  container?: LayerContainer;
}) {
  const parent = useBindingScope();
  const scope = useMemo(
    () => ({
      map: parent.map,
      container: container ?? (layer instanceof L.LayerGroup ? layer : parent.container),
      source: layer,
    }),
    [parent.map, parent.container, layer, container]
  );
  return <Scope value={scope}>{children}</Scope>;
}
