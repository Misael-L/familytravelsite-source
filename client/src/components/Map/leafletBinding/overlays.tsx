// SPDX-License-Identifier: AGPL-3.0-only
import L from 'leaflet';
import { useEffect, useImperativeHandle, useState } from 'react';
import { createPortal } from 'react-dom';
import { useBindingScope, useEvents, type LayerProps } from './scope';

export function Popup({ children, eventHandlers, ref, ...options }: L.PopupOptions & LayerProps<L.Popup>) {
  const { source } = useBindingScope();
  if (!source) throw new Error('Popup requires a parent Leaflet layer');
  const [content] = useState(() => document.createElement('div'));
  const [popup] = useState(() => L.popup(options).setContent(content));
  useImperativeHandle(ref, () => popup, [popup]);
  useEvents(popup, eventHandlers);
  useEffect(() => {
    source.bindPopup(popup);
    return () => {
      source.unbindPopup();
    };
  }, [source, popup]);
  useEffect(() => {
    popup.update();
  }, [popup, children]);
  return createPortal(children, content);
}

export function Tooltip({ children, eventHandlers, ref, ...options }: L.TooltipOptions & LayerProps<L.Tooltip>) {
  const { source } = useBindingScope();
  if (!source) throw new Error('Tooltip requires a parent Leaflet layer');
  const [content] = useState(() => document.createElement('div'));
  const [tooltip] = useState(() => L.tooltip(options).setContent(content));
  useImperativeHandle(ref, () => tooltip, [tooltip]);
  useEvents(tooltip, eventHandlers);
  useEffect(() => {
    source.bindTooltip(tooltip);
    return () => {
      source.unbindTooltip();
    };
  }, [source, tooltip]);
  useEffect(() => {
    tooltip.update();
  }, [tooltip, children]);
  return createPortal(children, content);
}
