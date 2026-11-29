import { afterEach, describe, expect, it, vi } from 'vitest';
import { makePlacePin } from './renderPlacePin';

function fixture(projection = 'globe') {
  const layer = document.createElement('div');
  document.body.append(layer);
  const el = document.createElement('button');
  el.textContent = 'Trip place';
  el.style.display = 'flex';
  const map = {
    project: vi.fn(() => ({ x: 160, y: 120 })),
    unproject: vi.fn(() => ({ lng: 0, lat: 0 })),
    getProjection: vi.fn(() => ({ type: projection })),
    getTerrain: vi.fn<() => unknown>(() => null),
  };
  return { layer, el, map };
}

afterEach(() => document.body.replaceChildren());

describe('render-cadence place pins', () => {
  it('hides the back of the globe and restores the pin when the camera reaches it', () => {
    const { layer, el, map } = fixture();
    const pin = makePlacePin(map, layer, el, 180, 0);
    expect(el).not.toBeVisible();
    expect(el.style.display).toBe('none');
    map.unproject.mockReturnValue({ lng: 180, lat: 0 });
    map.project.mockReturnValue({ x: 90, y: 70 });
    pin.reposition();
    expect(el).toBeVisible();
    expect(el.style.display).toBe('flex');
    expect(el.style.transform).toContain('translate(90px, 70px)');
    expect(pin.getLngLat()).toEqual({ lng: 180, lat: 0 });
  });

  it.each([
    { label: 'antimeridian', at: [180, 35], surface: [-180, 35] },
    { label: 'world copy', at: [540, -20], surface: [-180, -20] },
    { label: 'pole', at: [0, 90], surface: [180, 90] },
    { label: 'projection rounding', at: [15, 45], surface: [15.00001, 45.00001] },
  ])('keeps a visible $label pin', ({ at, surface }) => {
    const { layer, el, map } = fixture();
    map.unproject.mockReturnValue({ lng: surface[0], lat: surface[1] });
    makePlacePin(map, layer, el, at[0], at[1]);
    expect(el).toBeVisible();
  });

  it('hides a terrain point behind a nearer ridge and restores it when terrain is removed', () => {
    const { layer, el, map } = fixture('mercator');
    map.getTerrain.mockReturnValue({ source: 'dem' });
    map.unproject.mockReturnValue({ lng: 10, lat: 45 });
    const pin = makePlacePin(map, layer, el, 10, 45.01);
    expect(el).not.toBeVisible();
    map.getTerrain.mockReturnValue(null);
    pin.reposition();
    expect(el).toBeVisible();
  });

  it('keeps the Mercator frame path free of globe ray queries', () => {
    const { layer, el, map } = fixture('mercator');
    const pin = makePlacePin(map, layer, el, 3, 2);
    expect(el).toBeVisible();
    expect(map.unproject).not.toHaveBeenCalled();
    map.project.mockReturnValue({ x: 20, y: 30 });
    pin.reposition();
    expect(el.style.transform).toContain('translate(20px, 30px)');
    expect(map.unproject).not.toHaveBeenCalled();
  });

  it('hides invalid projections and coordinates without leaving an interactive stale pin', () => {
    const { layer, el, map } = fixture('mercator');
    const pin = makePlacePin(map, layer, el, 3, 2);
    map.project.mockReturnValue({ x: Number.NaN, y: 40 });
    pin.reposition();
    expect(el).not.toBeVisible();
    expect(el.style.transform).not.toContain('NaN');
    map.project.mockClear();
    pin.setLngLat([Number.POSITIVE_INFINITY, 4]);
    expect(map.project).not.toHaveBeenCalled();
    pin.setLngLat([6, 91]);
    expect(map.project).not.toHaveBeenCalled();
    map.project.mockReturnValue({ x: 60, y: 40 });
    pin.setLngLat([6, 4]);
    expect(el).toBeVisible();
  });

  it('does not project again after removal even if a queued frame still holds the handle', () => {
    const { layer, el, map } = fixture('mercator');
    const pin = makePlacePin(map, layer, el, 3, 2);
    pin.remove();
    pin.remove();
    map.project.mockClear();
    pin.reposition();
    pin.setLngLat([5, 6]);
    expect(el).not.toBeInTheDocument();
    expect(map.project).not.toHaveBeenCalled();
  });

  it('hides globe pins if the projection cannot be reversed', () => {
    const { layer, el, map } = fixture();
    makePlacePin({ project: map.project, getProjection: map.getProjection }, layer, el, 180, 0);
    expect(el).not.toBeVisible();
  });
});
