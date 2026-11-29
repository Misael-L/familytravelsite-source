import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resetAllStores } from '../../../tests/helpers/store';
import { useSettingsStore } from '../../store/settingsStore';
import type { BasemapLabelMap } from './basemapLabels';
import { MAPBOX_DEFAULT_STYLE } from './glProviders';
import { useBasemapLanguage } from './useBasemapLanguage';

function fixture() {
  const handlers = new Map<string, Set<() => void>>();
  const map = {
    isStyleLoaded: vi.fn(() => false),
    getStyle: vi.fn(),
    setLayoutProperty: vi.fn(),
    setConfigProperty: vi.fn(),
    on: vi.fn((event: string, handler: () => void) => {
      if (!handlers.has(event)) handlers.set(event, new Set());
      handlers.get(event)?.add(handler);
    }),
    off: vi.fn((event: string, handler: () => void) => {
      handlers.get(event)?.delete(handler);
    }),
  } satisfies BasemapLabelMap;
  return { map, handlers, emit: (event: string) => handlers.get(event)?.forEach((handler) => handler()) };
}

const language = (value: string) =>
  act(() =>
    useSettingsStore.setState(({ settings }) => ({
      settings: { ...settings, language: value },
    }))
  );

beforeEach(() => resetAllStores());

describe('map language lifecycle', () => {
  it('uses the latest language at delayed load, on each change and after a style reload', () => {
    language('gr');
    const { map, emit } = fixture();
    const { result, unmount } = renderHook(useBasemapLanguage);
    let detach: () => void;
    act(() => {
      detach = result.current(map, 'mapbox-gl', MAPBOX_DEFAULT_STYLE);
    });
    expect(map.setConfigProperty).not.toHaveBeenCalled();
    language('fr');
    map.isStyleLoaded.mockReturnValue(true);
    act(() => emit('load'));
    expect(map.setConfigProperty).toHaveBeenLastCalledWith('basemap', 'language', 'fr');
    const bind = result.current;
    language('zhTw');
    expect(result.current).toBe(bind);
    expect(map.setConfigProperty).toHaveBeenLastCalledWith('basemap', 'language', 'zh-Hant');
    act(() => emit('style.load'));
    expect(map.setConfigProperty).toHaveBeenCalledTimes(3);
    act(() => detach());
    expect(map.off).toHaveBeenCalledWith('load', expect.any(Function));
    expect(map.off).toHaveBeenCalledWith('style.load', expect.any(Function));
    unmount();
  });

  it('does not touch a disposed map, even with an already queued callback', () => {
    const { map, handlers } = fixture();
    const { result } = renderHook(useBasemapLanguage);
    let detach: () => void;
    act(() => {
      detach = result.current(map, 'mapbox-gl', MAPBOX_DEFAULT_STYLE);
    });
    const queued = [...(handlers.get('load') ?? [])][0];
    act(() => detach());
    map.isStyleLoaded.mockReturnValue(true);
    language('de');
    act(() => queued?.());
    expect(map.setConfigProperty).not.toHaveBeenCalled();
  });

  it('late disposal of the old map does not disconnect its replacement', () => {
    const old = fixture(),
      next = fixture();
    const { result } = renderHook(useBasemapLanguage);
    let detachOld: () => void, detachNext: () => void;
    act(() => {
      detachOld = result.current(old.map, 'mapbox-gl', MAPBOX_DEFAULT_STYLE);
      detachNext = result.current(next.map, 'mapbox-gl', MAPBOX_DEFAULT_STYLE);
      detachOld();
    });
    next.map.isStyleLoaded.mockReturnValue(true);
    language('br');
    expect(next.map.setConfigProperty).toHaveBeenLastCalledWith('basemap', 'language', 'pt');
    expect(old.map.setConfigProperty).not.toHaveBeenCalled();
    act(() => detachNext());
  });
});
