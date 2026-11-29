import type { ExpressionSpecification, StyleSpecification, SymbolLayerSpecification } from 'maplibre-gl';
import { describe, expect, it, vi } from 'vitest';
import { bilingualName } from '../../../tests/fixtures/basemapLabelsScene';
import { applyBasemapLanguage, basemapNameExpression } from './basemapLabels';
import { MAPBOX_DEFAULT_STYLE, OPENFREEMAP_DEFAULT_STYLE } from './glProviders';

function fixture() {
  const field = bilingualName();
  const layer: SymbolLayerSpecification = {
    id: 'city',
    type: 'symbol',
    source: 'tiles',
    'source-layer': 'place',
    layout: { 'text-field': field },
  };
  const style: StyleSpecification = {
    version: 8,
    sources: { tiles: { type: 'vector', url: 'https://tiles.openfreemap.org/planet' } },
    layers: [layer],
  };
  const map = {
    isStyleLoaded: vi.fn(() => true),
    getStyle: vi.fn(() => style),
    on: vi.fn(),
    off: vi.fn(),
    setConfigProperty: vi.fn(),
    setLayoutProperty: vi.fn((id: string, _property: string, value: ExpressionSpecification) => {
      const target = style.layers.find((item) => item.id === id);
      if (target?.type === 'symbol') target.layout = { ...target.layout, 'text-field': value };
    }),
  };
  return { map, layer, style, field };
}

describe('basemap language application', () => {
  it.each(['liberty', 'bright', 'positron'])('translates %s names and supports repeated switches', (preset) => {
    const { map, layer } = fixture();
    const style = `https://tiles.openfreemap.org/styles/${preset}`;
    applyBasemapLanguage(map, 'maplibre-gl', style, 'fr');
    expect(layer.layout?.['text-field']).toEqual(basemapNameExpression('fr'));
    applyBasemapLanguage(map, 'maplibre-gl', style, 'de');
    expect(layer.layout?.['text-field']).toEqual(basemapNameExpression('de'));
    expect(map.setConfigProperty).not.toHaveBeenCalled();
  });

  it('leaves refs, literal names, unknown expressions, Family and plugin layers untouched', () => {
    const { map, style, layer } = fixture();
    const fields = [
      ['to-string', ['get', 'ref']],
      ['literal', 'name'],
      ['upcase', ['get', 'name']],
      ['case', ['all', ['has', 'name'], ['>', ['zoom'], 4]], ['get', 'name'], ''],
      'Family trip',
    ];
    const untouched = fields.map((field, index) => ({
      ...layer,
      id: `other-${index}`,
      layout: { 'text-field': field },
    })) as SymbolLayerSpecification[];
    style.layers.push(
      ...untouched,
      { ...layer, id: 'trip', source: 'family' },
      { ...layer, id: 'plugin', source: 'plugin' }
    );
    style.sources.family = { type: 'geojson', data: { type: 'FeatureCollection', features: [] } };
    style.sources.plugin = { type: 'vector', url: 'https://example.com/tiles' };
    applyBasemapLanguage(map, 'maplibre-gl', OPENFREEMAP_DEFAULT_STYLE, 'ar');
    expect(map.setLayoutProperty.mock.calls.map(([id]) => id)).toEqual(['city']);
    expect(untouched.map((item) => item.layout?.['text-field'])).toEqual(fields);
  });

  it('preserves format options and ref suffixes around a translated name', () => {
    const { map, layer } = fixture();
    layer.layout = { 'text-field': ['format', bilingualName(' '), { 'font-scale': 1.1 }, ['get', 'ref'], {}] };
    applyBasemapLanguage(map, 'maplibre-gl', OPENFREEMAP_DEFAULT_STYLE, 'gr');
    expect(layer.layout?.['text-field']).toEqual([
      'format',
      basemapNameExpression('gr'),
      { 'font-scale': 1.1 },
      ['get', 'ref'],
      {},
    ]);
  });

  it('accepts legacy name tokens and already translated offline styles', () => {
    const { map, style, layer } = fixture();
    style.sources.tiles = { type: 'vector', url: 'trek-offline://tiles.openfreemap.org/planet' };
    layer.layout = { 'text-field': '{name}' };
    applyBasemapLanguage(map, 'maplibre-gl', OPENFREEMAP_DEFAULT_STYLE, 'br');
    expect(layer.layout?.['text-field']).toEqual(basemapNameExpression('br'));
  });

  it('waits for the style and leaves other provider styles unchanged', () => {
    const { map } = fixture();
    map.isStyleLoaded.mockReturnValue(false);
    applyBasemapLanguage(map, 'maplibre-gl', OPENFREEMAP_DEFAULT_STYLE, 'de');
    expect(map.getStyle).not.toHaveBeenCalled();
    map.isStyleLoaded.mockReturnValue(true);
    applyBasemapLanguage(map, 'maplibre-gl', MAPBOX_DEFAULT_STYLE, 'de');
    applyBasemapLanguage(map, 'mapbox-gl', 'mapbox://styles/mapbox/streets-v12', 'de');
    expect(map.setLayoutProperty).not.toHaveBeenCalled();
    expect(map.setConfigProperty).not.toHaveBeenCalled();
  });

  it('preserves Standard family config and tolerates unavailable import config', () => {
    const { map } = fixture();
    applyBasemapLanguage(map, 'mapbox-gl', MAPBOX_DEFAULT_STYLE, 'zhTw');
    expect(map.setConfigProperty).toHaveBeenCalledWith('basemap', 'language', 'zh-Hant');
    map.setConfigProperty.mockImplementation(() => {
      throw Error('unsupported import');
    });
    expect(() => applyBasemapLanguage(map, 'mapbox-gl', MAPBOX_DEFAULT_STYLE, 'en')).not.toThrow();
    expect(map.setLayoutProperty).not.toHaveBeenCalled();
  });

  it.each([
    ['br', ['name:pt']],
    ['gr', ['name:el']],
    ['zh', ['name:zh-Hans', 'name:zh-CN', 'name:zh']],
    ['zhTw', ['name:zh-Hant', 'name:zh-TW', 'name:zh']],
    ['fr-CA', ['name:fr-CA', 'name:fr']],
    ['de', ['name:de', 'name_de']],
    ['en', ['name:en', 'name_en']],
    ['invalid label', ['name:en', 'name_en']],
  ])('uses documented language keys for %s', (language, expected) => {
    let expression: unknown = basemapNameExpression(language);
    const keys: unknown[] = [];
    while (Array.isArray(expression) && expression[0] === 'case') {
      keys.push(expression[2]);
      expression = expression[3];
    }
    expect(keys).toEqual([...expected, 'name', 'name:latin'].map((key) => ['get', key]));
    expect(expression).toBe('');
  });
});
