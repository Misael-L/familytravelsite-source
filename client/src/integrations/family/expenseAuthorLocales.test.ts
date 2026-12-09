import { expect, it } from 'vitest';
const modules = import.meta.glob('../../../../family-shared/src/i18n/*/budget.ts', {
  eager: true,
  import: 'default',
}) as Record<string, Record<string, string>>;
it('provides all author status and confirmation messages in the23 Family locales', () => {
  expect(Object.keys(modules)).toHaveLength(23);
  for (const [locale, strings] of Object.entries(modules))
    for (const part of 'title help empty proposal pending approved rejected withdrawn uncertain more check withdraw confirmTitle confirmHelp confirm details'.split(
      ' '
    )) {
      const value = strings['costs.expenseAuthor.' + part];
      expect(value, locale + part).toBeTypeOf('string');
      expect(value.trim().length).toBeGreaterThan(0);
      expect(value.match(/\{[^}]+\}/g) ?? []).toEqual(part === 'proposal' ? ['{count}'] : []);
    }
});
