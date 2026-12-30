import { expect, it } from 'vitest';
import { getFamilyLocaleLoader } from '../../i18n/familyLocaleLoaders';
const modules = import.meta.glob('../../../../family-shared/src/i18n/*/dashboard.ts', {
  eager: true,
  import: 'default',
}) as Record<string, Record<string, string>>;
const locales = [
  'en',
  'de',
  'es',
  'fr',
  'hu',
  'it',
  'tr',
  'ru',
  'zh',
  'zh-TW',
  'nl',
  'id',
  'ar',
  'br',
  'cs',
  'pl',
  'ja',
  'ko',
  'uk',
  'gr',
  'sv',
  'vi',
  'ca',
];
const states = [
  'cancellation_pending',
  'cancellation_pendingText',
  'cancelled',
  'cancelledText',
  'cancel',
  'unknown',
  'includes',
];
it('covers every supported Family locale with complete recovery state messages', () => {
  expect(Object.keys(modules)).toHaveLength(locales.length);
  for (const locale of locales) {
    const strings = modules[`../../../../family-shared/src/i18n/${locale}/dashboard.ts`];
    expect(strings).toBeDefined();
    for (const state of states) {
      const key = 'dashboard.confirm.copy.planning.' + state;
      expect(strings[key], `${locale}/${key}`).toBeTypeOf('string');
      expect(strings[key].trim().length).toBeGreaterThan(3);
      expect(strings[key]).not.toContain('dashboard.');
      expect(strings[key]).not.toMatch(/\{[^}]+\}/);
    }
  }
});

it('describes guest-aware copying in every supported locale', () => {
  for (const strings of Object.values(modules)) {
    const text = strings['dashboard.confirm.copy.guest.people'];
    expect(text).toBeTypeOf('string');
    expect(text.length).toBeGreaterThan(30);
    expect(text).not.toContain('dashboard.');
  }
});

it('serves the guest explanation from the compiled Family locale packages', async () => {
  for (const locale of locales) {
    const load = getFamilyLocaleLoader(locale);
    expect(load).toBeDefined();
    if (!load) throw Error('Missing Family locale loader');
    const strings = (await load()).default;
    expect(strings['dashboard.confirm.copy.guest.people']).toBe(
      modules[`../../../../family-shared/src/i18n/${locale}/dashboard.ts`]['dashboard.confirm.copy.guest.people']
    );
  }
});
