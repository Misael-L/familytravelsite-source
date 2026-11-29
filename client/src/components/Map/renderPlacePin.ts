import { haversineKm } from '../../utils/geo';

/** Only the projection surface used by render-cadence DOM pins. */
interface RenderPinMap {
  project?(point: [number, number]): { x: number; y: number };
  unproject?(point: [number, number]): { lng: number; lat: number };
  getProjection?(): { type?: unknown } | undefined;
  getTerrain?(): unknown;
}

/** The Mapbox path accepts a 3-tuple carrying terrain altitude. */
type PinPosition = [number, number] | [number, number, number] | { lng: number; lat: number };

export interface PlacePin {
  el: HTMLElement;
  remove: () => void;
  getLngLat: () => { lng: number; lat: number };
  setLngLat: (value: PinPosition) => void;
  /** Re-reads the map and writes this pin's screen position. No-op for a library marker. */
  reposition: () => void;
}

/** A pin we place ourselves, in the map's render cadence. */
export function makePlacePin(
  map: RenderPinMap,
  layer: HTMLElement,
  el: HTMLElement,
  lng: number,
  lat: number
): PlacePin {
  let position = { lng, lat };
  let removed = false;
  let hidden = false;
  let displayBeforeHide = el.style.display;
  const setVisible = (visible: boolean): void => {
    if (visible === !hidden) return;
    if (visible) el.style.display = displayBeforeHide;
    else {
      displayBeforeHide = el.style.display;
      el.style.display = 'none';
    }
    hidden = !visible;
  };
  el.style.position = 'absolute';
  el.style.top = '0';
  el.style.left = '0';
  el.style.pointerEvents = 'auto';
  el.style.willChange = 'transform';
  layer.appendChild(el);
  const reposition = (): void => {
    if (removed) return;
    if (
      !Number.isFinite(position.lng) ||
      !Number.isFinite(position.lat) ||
      Math.abs(position.lat) > 90 ||
      !map.project
    ) {
      setVisible(false);
      return;
    }
    const p = map.project([position.lng, position.lat]);
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) {
      setVisible(false);
      return;
    }
    // Reverse the pixel to the visible globe/terrain surface. A point behind
    // the globe or a nearer ridge cannot round-trip to its original location.
    // The shared distance handles world copies/poles; twenty metres absorbs
    // numerical/terrain-mesh interpolation differences. Flat maps skip the ray.
    const surfaceCheck = map.getProjection?.()?.type === 'globe' || !!map.getTerrain?.();
    const surface = surfaceCheck ? map.unproject?.([p.x, p.y]) : null;
    const visible = !surfaceCheck || (!!surface && haversineKm(position, surface) <= 0.02);
    setVisible(visible);
    if (!visible) return;
    el.style.transform = `translate(-50%, -50%) translate(${p.x}px, ${p.y}px)`;
  };
  reposition();
  return {
    el,
    remove: () => {
      removed = true;
      el.remove();
    },
    getLngLat: () => ({ ...position }),
    setLngLat: (value) => {
      position = Array.isArray(value) ? { lng: value[0], lat: value[1] } : { lng: value.lng, lat: value.lat };
      reposition();
    },
    reposition,
  };
}
