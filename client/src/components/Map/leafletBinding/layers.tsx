// SPDX-License-Identifier: AGPL-3.0-only
import L from 'leaflet';
import { useEffect, useRef } from 'react';
import { LayerChildren } from './LayerChildren';
import { useBindingScope, useLayer, type LayerProps } from './scope';

export type MarkerProps = L.MarkerOptions & LayerProps<L.Marker> & { position: L.LatLngExpression };

export function Marker({ position, children, eventHandlers, ref, ...options }: MarkerProps) {
  const marker = useLayer(() => L.marker(position, options), { eventHandlers, ref });
  const declaredPosition = useRef(L.latLng(position));
  useEffect(() => {
    const next = L.latLng(position);
    if (declaredPosition.current.equals(next)) return;
    declaredPosition.current = next;
    // Clustering temporarily moves spiderfied markers. Equal declarative values
    // must not collapse that fan when a label, selection or icon rerenders.
    if (!marker.getLatLng().equals(next)) marker.setLatLng(next);
  }, [marker, position]);
  useEffect(() => {
    if (options.icon && marker.options.icon !== options.icon) marker.setIcon(options.icon);
    marker.setOpacity(options.opacity ?? 1);
    marker.setZIndexOffset(options.zIndexOffset ?? 0);
    if (options.draggable) marker.dragging?.enable();
    else marker.dragging?.disable();
  }, [marker, options.icon, options.opacity, options.zIndexOffset, options.draggable]);
  useEffect(() => {
    L.setOptions(marker, { alt: options.alt ?? 'Marker', title: options.title ?? '' });
    const element = marker.getElement();
    if (!element) return;
    element.title = options.title ?? '';
    if (element instanceof HTMLImageElement) element.alt = options.alt ?? 'Marker';
  }, [marker, options.alt, options.title, options.icon]);
  return <LayerChildren layer={marker}>{children}</LayerChildren>;
}

export type TileLayerProps = L.TileLayerOptions & LayerProps<L.TileLayer> & { url: string };

export function TileLayer({ url, children, eventHandlers, ref, ...options }: TileLayerProps) {
  const layer = useLayer(() => L.tileLayer(url, options), { eventHandlers, ref });
  const { map } = useBindingScope();
  const attribution = useRef(options.attribution);
  useEffect(() => {
    layer.setUrl(url);
  }, [layer, url]);
  useEffect(() => {
    layer.setOpacity(options.opacity ?? 1);
    layer.setZIndex(options.zIndex ?? 1);
  }, [layer, options.opacity, options.zIndex]);
  useEffect(() => {
    const before = attribution.current;
    if (before === options.attribution) return;
    if (map.hasLayer(layer) && before) map.attributionControl?.removeAttribution(before);
    L.setOptions(layer, { attribution: options.attribution });
    attribution.current = options.attribution;
    if (map.hasLayer(layer) && options.attribution) map.attributionControl?.addAttribution(options.attribution);
  }, [map, layer, options.attribution]);
  return <LayerChildren layer={layer}>{children}</LayerChildren>;
}

export function FeatureGroup({
  children,
  eventHandlers,
  ref,
  ...options
}: L.LayerOptions & LayerProps<L.FeatureGroup>) {
  const layer = useLayer(() => L.featureGroup([], options), { eventHandlers, ref });
  return <LayerChildren layer={layer}>{children}</LayerChildren>;
}

type PathProps<T extends L.Path> = L.PathOptions & LayerProps<T> & { pathOptions?: L.PathOptions };
type LineProps<T extends L.Path> = PathProps<T> & {
  positions: Parameters<typeof L.polyline>[0];
};

function usePathStyle(layer: L.Path, style?: L.PathOptions) {
  useEffect(() => {
    if (style) layer.setStyle(style);
  }, [layer, style]);
}

export function Polyline({ positions, children, eventHandlers, ref, pathOptions, ...options }: LineProps<L.Polyline>) {
  const layer = useLayer(() => L.polyline(positions, { ...options, ...pathOptions }), { eventHandlers, ref });
  useEffect(() => {
    layer.setLatLngs(positions);
  }, [layer, positions]);
  usePathStyle(layer, pathOptions);
  return <LayerChildren layer={layer}>{children}</LayerChildren>;
}

export function Polygon({
  positions,
  children,
  eventHandlers,
  ref,
  pathOptions,
  ...options
}: PathProps<L.Polygon> & { positions: Parameters<typeof L.polygon>[0] }) {
  const layer = useLayer(() => L.polygon(positions, { ...options, ...pathOptions }), { eventHandlers, ref });
  useEffect(() => {
    layer.setLatLngs(positions);
  }, [layer, positions]);
  usePathStyle(layer, pathOptions);
  return <LayerChildren layer={layer}>{children}</LayerChildren>;
}

type CircleProps<T extends L.CircleMarker> = PathProps<T> & { center: L.LatLngExpression; radius: number };

export function Circle({
  center,
  radius,
  children,
  eventHandlers,
  ref,
  pathOptions,
  ...options
}: CircleProps<L.Circle>) {
  const layer = useLayer(() => L.circle(center, { ...options, ...pathOptions, radius }), { eventHandlers, ref });
  useEffect(() => {
    layer.setLatLng(center);
    layer.setRadius(radius);
  }, [layer, center, radius]);
  usePathStyle(layer, pathOptions);
  return <LayerChildren layer={layer}>{children}</LayerChildren>;
}

export function CircleMarker({
  center,
  radius,
  children,
  eventHandlers,
  ref,
  pathOptions,
  ...options
}: CircleProps<L.CircleMarker>) {
  const layer = useLayer(() => L.circleMarker(center, { ...options, ...pathOptions, radius }), { eventHandlers, ref });
  useEffect(() => {
    layer.setLatLng(center);
    layer.setRadius(radius);
  }, [layer, center, radius]);
  usePathStyle(layer, pathOptions);
  return <LayerChildren layer={layer}>{children}</LayerChildren>;
}

export function GeoJSON({
  data,
  children,
  eventHandlers,
  ref,
  ...options
}: L.GeoJSONOptions & LayerProps<L.GeoJSON> & { data: GeoJSON.GeoJsonObject }) {
  const layer = useLayer(() => L.geoJSON(undefined, options), { eventHandlers, ref });
  useEffect(() => {
    layer.clearLayers();
    layer.addData(data);
  }, [layer, data]);
  useEffect(() => {
    if (options.style) layer.setStyle(options.style);
  }, [layer, options.style]);
  return <LayerChildren layer={layer}>{children}</LayerChildren>;
}
