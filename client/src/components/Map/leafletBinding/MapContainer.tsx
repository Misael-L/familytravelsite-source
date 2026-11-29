// SPDX-License-Identifier: AGPL-3.0-only
import L from 'leaflet';
import { useCallback, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { Scope } from './scope';

export interface MapContainerProps extends L.MapOptions {
  children?: ReactNode;
  className?: string;
  id?: string;
  style?: CSSProperties;
  bounds?: L.LatLngBoundsExpression;
  boundsOptions?: L.FitBoundsOptions;
}

/** Map options describe construction; a changed CRS needs a new React key. */
export function MapContainer({ children, className, id, style, bounds, boundsOptions, ...options }: MapContainerProps) {
  const [initial] = useState(() => ({ options, bounds, boundsOptions }));
  const [map, setMap] = useState<L.Map | null>(null);
  const attach = useCallback(
    (node: HTMLDivElement | null) => {
      if (!node) return;
      const instance = L.map(node, initial.options);
      if (initial.bounds) instance.fitBounds(initial.bounds, initial.boundsOptions);
      setMap(instance);
      // React 19 invokes ref cleanup on unmount and in its StrictMode replay.
      return () => {
        instance.remove();
        setMap(null);
      };
    },
    [initial]
  );
  const scope = useMemo(() => (map ? { map, container: map } : null), [map]);
  return (
    <div ref={attach} className={className} id={id} style={style}>
      {scope && <Scope value={scope}>{children}</Scope>}
    </div>
  );
}
