import { describe, expect, it, vi } from 'vitest';
import { bindMaplibreSurface, MAPLIBRE_TERRAIN_SOURCE } from './maplibreSurface';

function surface(loaded = true) {
  const sources = new Map<string, unknown>();
  const handlers = new Map<string, () => void>();
  const map = {
    on: vi.fn((name: string, handler: () => void) => {
      handlers.set(name, handler);
    }),
    off: vi.fn((name: string) => {
      handlers.delete(name);
    }),
    isStyleLoaded: vi.fn(() => loaded),
    setProjection: vi.fn(),
    getSource: vi.fn((id: string) => sources.get(id)),
    addSource: vi.fn((id: string, source: unknown) => {
      sources.set(id, source);
    }),
    setTerrain: vi.fn(),
  };
  return { map, sources, handlers };
}

describe('MapLibre surface preferences', () => {
  it('leaves existing default styles and network resources untouched with both options off', () => {
    const { map } = surface();
    const unbind = bindMaplibreSurface(map, false, false);
    expect(map.on).not.toHaveBeenCalled();
    expect(map.addSource).not.toHaveBeenCalled();
    expect(map.setProjection).not.toHaveBeenCalled();
    unbind();
  });

  it('globe alone never requests elevation data', () => {
    const { map } = surface();
    bindMaplibreSurface(map, true, false);
    expect(map.setProjection).toHaveBeenCalledWith({ type: 'globe' });
    expect(map.addSource).not.toHaveBeenCalled();
    expect(map.setTerrain).not.toHaveBeenCalled();
  });

  it('waits for the style, reuses the source, restores it on reload and removes its listener', () => {
    const { map, sources, handlers } = surface(false);
    const unbind = bindMaplibreSurface(map, true, true);
    expect(map.addSource).not.toHaveBeenCalled();
    handlers.get('style.load')?.();
    expect(map.addSource).toHaveBeenCalledTimes(1);
    handlers.get('style.load')?.();
    expect(map.addSource).toHaveBeenCalledTimes(1);
    sources.clear();
    handlers.get('style.load')?.();
    expect(map.addSource).toHaveBeenCalledTimes(2);
    expect(map.setTerrain).toHaveBeenLastCalledWith({ source: MAPLIBRE_TERRAIN_SOURCE, exaggeration: 1 });
    expect(map.addSource).toHaveBeenLastCalledWith(
      MAPLIBRE_TERRAIN_SOURCE,
      expect.objectContaining({
        encoding: 'terrarium',
        tileSize: 256,
        maxzoom: 15,
        attribution: expect.stringContaining('/legal/DATA-NOTICE.md'),
      })
    );
    unbind();
    expect(handlers.size).toBe(0);
  });

  it('terrain does not turn on globe projection', () => {
    const { map } = surface();
    bindMaplibreSurface(map, false, true);
    expect(map.setProjection).not.toHaveBeenCalled();
    expect(map.setTerrain).toHaveBeenCalledWith({ source: MAPLIBRE_TERRAIN_SOURCE, exaggeration: 1 });
  });
});
