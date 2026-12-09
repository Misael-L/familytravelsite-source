import { expect, it } from 'vitest';
import { domainRecoveryMessage, domainRecoveryParts, renderRecoveryMessage } from './retainedRecoveryMessages';
const modules = import.meta.glob('../../../../family-shared/src/i18n/*/common.ts', {
  eager: true,
  import: 'default',
}) as Record<string, Record<string, string>>;
it('provides all financial and packing recovery templates with the same placeholders in all 23 Family locales', () => {
  expect(Object.keys(modules)).toHaveLength(23);
  expect(domainRecoveryParts).toHaveLength(59);
  const english = modules['../../../../family-shared/src/i18n/en/common.ts'];
  for (const [locale, strings] of Object.entries(modules))
    for (const part of domainRecoveryParts) {
      const key = 'family.recovery.domain.' + part;
      expect(strings[key], locale + '/' + key).toBeTypeOf('string');
      expect(strings[key].trim()).not.toBe('');
      expect(strings[key]).not.toContain('family.recovery.');
      expect((strings[key].match(/\{[^}]+\}/g) ?? []).sort(), locale + '/' + key).toEqual(
        (english[key].match(/\{[^}]+\}/g) ?? []).sort()
      );
    }
});
it('keeps literal template-like names separate from nested translated subjects', () => {
  const t = (key: string, params?: Record<string, string | number>) =>
    key === 'family.recovery.domain.parentQuestion' ? 'Restore parent bag ' + params?.name + '?' : key;
  const name = 'family.recovery.original A$&B العربية';
  expect(renderRecoveryMessage(domainRecoveryMessage('parentQuestion', { name }), t)).toBe(
    'Restore parent bag ' + name + '?'
  );
});
