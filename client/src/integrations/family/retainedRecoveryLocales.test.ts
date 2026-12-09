import { expect, it } from 'vitest';
import { retainedRecoveryParts } from './retainedRecoveryMessages';
const modules = import.meta.glob('../../../../family-shared/src/i18n/*/common.ts', {
  eager: true,
  import: 'default',
}) as Record<string, Record<string, string>>;
it('provides complete standalone recovery phrases in all 23 Family locales', () => {
  expect(Object.keys(modules)).toHaveLength(23);
  expect(retainedRecoveryParts).toHaveLength(29);
  for (const [locale, strings] of Object.entries(modules))
    for (const part of retainedRecoveryParts) {
      const key = 'family.recovery.' + part;
      expect(strings[key], locale + '/' + key).toBeTypeOf('string');
      expect(strings[key].trim()).not.toBe('');
      expect(strings[key]).not.toContain('family.recovery.');
      expect(strings[key]).not.toMatch(/\{[^}]+\}/);
    }
});
