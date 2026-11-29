import { afterEach, expect, it, vi } from 'vitest';
import { pickGlRenderer } from '../components/Map/glSupport';
import {
  renderFromEffective,
  renderFromNestSettings,
} from '../integrations/family/legacy/components/Map/resolveMapRender';
import { builtinEffectiveMapSettings } from '../integrations/family/legacy/data/supabase/familyMaps';
import { mapEngineAvailable, mapProviderForBuild } from './mapDistribution';

afterEach(() => vi.unstubAllGlobals());

it('projects only Mapbox and keeps Leaflet and MapLibre choices', () => {
  vi.stubGlobal('__FAMILY_MAPLIBRE_ONLY__', true);
  expect(mapProviderForBuild('mapbox-gl')).toBe('maplibre-gl');
  expect(mapProviderForBuild('leaflet')).toBe('leaflet');
  expect(mapProviderForBuild('maplibre-gl')).toBe('maplibre-gl');
  expect(mapEngineAvailable('mapbox-gl')).toBe(false);
  expect(pickGlRenderer('mapbox-gl', undefined, () => true)).toBe('maplibre-gl');
  expect(pickGlRenderer('mapbox-gl', 'fixture', () => false)).toBeNull();
});

it('projects an enabled Family alternative without changing saved selection or credentials', () => {
  const settings = {
    ...builtinEffectiveMapSettings('family-fixture', 'person-fixture'),
    enabledOptionIds: ['osm', 'mapbox-standard', 'openfreemap-bright'] as const,
    selectedOptionId: 'mapbox-standard' as const,
    effectiveOptionId: 'mapbox-standard' as const,
    mapboxPublicToken: 'fixture-mapbox-token',
  };
  const saved = structuredClone(settings);
  vi.stubGlobal('__FAMILY_MAPLIBRE_ONLY__', true);
  const projected = renderFromEffective({ ...settings, enabledOptionIds: [...settings.enabledOptionIds] });
  expect(projected).toMatchObject({
    engine: 'maplibre-gl',
    optionId: 'openfreemap-bright',
    retainedOptionId: 'mapbox-standard',
    mapboxToken: null,
  });
  expect(settings).toEqual(saved);
  vi.stubGlobal('__FAMILY_MAPLIBRE_ONLY__', false);
  expect(renderFromEffective({ ...settings, enabledOptionIds: [...settings.enabledOptionIds] })).toMatchObject({
    engine: 'mapbox-gl',
    mapboxToken: 'fixture-mapbox-token',
  });
});

it('uses the existing builtin fallback when Family has enabled no MapLibre option', () => {
  vi.stubGlobal('__FAMILY_MAPLIBRE_ONLY__', true);
  const projected = renderFromEffective({
    ...builtinEffectiveMapSettings('family-fixture', 'person-fixture'),
    enabledOptionIds: ['osm', 'mapbox-standard'],
    effectiveOptionId: 'mapbox-standard',
  });
  expect(projected).toMatchObject({ optionId: 'osm', engine: 'leaflet', retainedOptionId: 'mapbox-standard' });
});

it('retains both legacy style slots and uses only the MapLibre style in this profile', () => {
  vi.stubGlobal('__FAMILY_MAPLIBRE_ONLY__', true);
  const settings = Object.freeze({
    map_provider: 'mapbox-gl' as const,
    mapbox_access_token: 'fixture',
    mapbox_style: 'mapbox://styles/mapbox/standard-satellite',
    maplibre_style: 'https://tiles.openfreemap.org/styles/bright',
    map_tile_url: '',
  });
  expect(renderFromNestSettings(settings)).toMatchObject({ engine: 'maplibre-gl', styleUrl: settings.maplibre_style });
  expect(settings.map_provider).toBe('mapbox-gl');
  expect(settings.mapbox_style).toBe('mapbox://styles/mapbox/standard-satellite');
});
