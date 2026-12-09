import { expect, it } from 'vitest';
const modules = import.meta.glob('../../../../family-shared/src/i18n/*/budget.ts', {
  eager: true,
  import: 'default',
}) as Record<string, Record<string, string>>;
const keys = [
  'title',
  'help',
  'load',
  'refresh',
  'save',
  'check',
  'retry',
  'stop',
  'withdraw',
  'another',
  'pending',
  'stopped',
  'prepared',
  'saved',
  'invalid',
  'failed',
  'expired',
  'readonly',
  'draft',
  'unknown',
  'cancellation_pending',
  'history',
];
it('provides every planning-control message in all23 Family locales', () => {
  expect(Object.keys(modules)).toHaveLength(23);
  for (const [locale, strings] of Object.entries(modules))
    for (const part of keys) {
      const key = 'costs.planning.' + part;
      expect(strings[key], locale + '/' + key).toBeTypeOf('string');
      expect(strings[key].trim().length).toBeGreaterThan(2);
      expect(strings[key]).not.toContain('costs.planning.');
      expect(strings[key]).not.toMatch(/\{[^}]+\}/);
    }
});
