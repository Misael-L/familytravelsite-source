import type { ExpressionSpecification } from 'maplibre-gl';
import { basemapLanguage, isOpenFreeMapStyle, type GlMapProvider } from './glProviders';
import { isStandardFamily } from './mapboxSetup';

interface LabelLayer {
  id: string;
  type: string;
  source?: string;
  layout?: Record<string, unknown>;
}

export interface BasemapLabelMap {
  isStyleLoaded(): boolean | void;
  getStyle():
    | {
        sources?: Record<string, { type: string; url?: string }>;
        layers?: readonly LabelLayer[];
      }
    | undefined;
  setLayoutProperty(id: string, name: 'text-field', value: ExpressionSpecification): unknown;
  setConfigProperty?(importId: string, name: string, value: string): unknown;
  on(event: 'load' | 'style.load', handler: () => void): unknown;
  off(event: 'load' | 'style.load', handler: () => void): unknown;
}

const nameKey = (value: unknown): value is string =>
  typeof value === 'string' && /^(?:name|name:[\w-]+|name_en|name_de)$/.test(value);

// Recognize the name-only patterns in Liberty/Bright/Positron, not arbitrary
// expressions or literal labels. Replacing individual gets in a bilingual concat
// would repeat the chosen translation. Road refs and formatted suffixes stay intact.
function isNameField(value: unknown): boolean {
  if (typeof value === 'string') return /^\{(?:name|name:[\w-]+|name_en|name_de)\}$/.test(value);
  if (!Array.isArray(value)) return false;
  if (value[0] === 'get') return value.length === 2 && nameKey(value[1]);
  if (value[0] === 'coalesce') {
    return value.slice(1).some(isNameField) && value.slice(1).every((part) => part === '' || isNameField(part));
  }
  if (value[0] === 'concat') {
    return (
      value.slice(1).some(isNameField) &&
      value.slice(1).every((part) => isNameField(part) || (typeof part === 'string' && /^\s*$/.test(part)))
    );
  }
  return isCaseNameField(value);
}

function isCaseNameField(value: unknown[]): boolean {
  if (value[0] !== 'case' || value.length !== 4 || !Array.isArray(value[1])) return false;
  const condition = value[1];
  if (condition[0] === 'all' && Array.isArray(condition[1]) && condition[1][0] === 'has') {
    const key = condition[1][1];
    return (
      nameKey(key) &&
      JSON.stringify(condition) === JSON.stringify(['all', ['has', key], ['!=', ['get', key], '']]) &&
      JSON.stringify(value[2]) === JSON.stringify(['get', key]) &&
      (value[3] === '' || isNameField(value[3]))
    );
  }
  return condition[0] === 'has' && nameKey(condition[1]) && isNameField(value[2]) && isNameField(value[3]);
}

export function basemapNameExpression(language: string | undefined): ExpressionSpecification {
  const requested = basemapLanguage(language);
  const code = /^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/.test(requested) ? requested : 'en';
  const variants =
    code === 'zh-Hans'
      ? ['zh-Hans', 'zh-CN', 'zh']
      : code === 'zh-Hant'
        ? ['zh-Hant', 'zh-TW', 'zh']
        : [code, code.split('-')[0]];
  const keys = [
    ...new Set([
      ...variants.map((variant) => `name:${variant}`),
      ...(code === 'en' || code === 'de' ? [`name_${code}`] : []),
      'name',
      'name:latin',
    ]),
  ];
  // A string-only fallback chain is valid in formatted text-field contexts too.
  // Plain coalesce stops at ""; null branches in a case fail formatted validation.
  let field: ExpressionSpecification | string = '';
  for (const key of keys.reverse()) {
    field = ['case', ['all', ['has', key], ['!=', ['get', key], '']], ['get', key], field];
  }
  return field as ExpressionSpecification;
}

function translatedField(field: unknown, name: ExpressionSpecification): unknown {
  if (isNameField(field)) return name;
  if (!Array.isArray(field) || field[0] !== 'format') return field;
  return field.map((part, index) => (index % 2 === 1 ? translatedField(part, name) : part));
}

export function applyBasemapLanguage(
  map: BasemapLabelMap,
  provider: GlMapProvider,
  style: string,
  language: string | undefined
): void {
  if (!map.isStyleLoaded()) return;
  if (provider === 'mapbox-gl') {
    if (isStandardFamily(style)) {
      // Older SDK/style configurations may not expose Standard's import config.
      try {
        map.setConfigProperty?.('basemap', 'language', basemapLanguage(language));
      } catch {
        return;
      }
    }
    return;
  }
  if (!isOpenFreeMapStyle(style)) return;
  const document = map.getStyle();
  const names = basemapNameExpression(language);
  for (const layer of document?.layers ?? []) {
    if (layer.type !== 'symbol' || !layer.source) continue;
    const source = document?.sources?.[layer.source];
    // Includes the existing native offline protocol; never rewrite Family GeoJSON,
    // plugin layers or another provider's schema by guessing at their label fields.
    if (source?.type !== 'vector' || !isOpenFreeMapStyle(source.url?.replace(/^trek-offline:\/\//, 'https://')))
      continue;
    const field = layer.layout?.['text-field'];
    const translated = translatedField(field, names);
    if (translated !== field) map.setLayoutProperty(layer.id, 'text-field', translated as ExpressionSpecification);
  }
}
