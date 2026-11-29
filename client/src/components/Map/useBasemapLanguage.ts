import { useCallback, useEffect, useRef } from 'react';
import { useSettingsStore } from '../../store/settingsStore';
import { applyBasemapLanguage, type BasemapLabelMap } from './basemapLabels';
import type { GlMapProvider } from './glProviders';

/** Bind once per map, reapply after style loads and language changes, detach on teardown. */
export function useBasemapLanguage() {
  const language = useSettingsStore((state) => state.settings.language);
  const current = useRef<{ update: () => void } | null>(null);
  const latestLanguage = useRef(language);
  useEffect(() => {
    latestLanguage.current = language;
    current.current?.update();
  }, [language]);

  const bind = useCallback((map: BasemapLabelMap, provider: GlMapProvider, style: string) => {
    let active = true;
    const binding = {
      update: () => {
        if (active) applyBasemapLanguage(map, provider, style, latestLanguage.current);
      },
    };
    current.current = binding;
    map.on('load', binding.update);
    map.on('style.load', binding.update);
    binding.update();
    return () => {
      active = false;
      map.off('load', binding.update);
      map.off('style.load', binding.update);
      if (current.current === binding) current.current = null;
    };
  }, []);

  return bind;
}
