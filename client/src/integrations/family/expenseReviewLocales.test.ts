import { expect, it } from 'vitest';
const modules = import.meta.glob('../../../../family-shared/src/i18n/*/budget.ts', {
  eager: true,
  import: 'default',
}) as Record<string, Record<string, string>>;
const keys = [
  'title',
  'close',
  'help',
  'reload',
  'empty',
  'create',
  'change',
  'remove',
  'loading',
  'readOnly',
  'note',
  'approve',
  'reject',
  'approved',
  'rejected',
  'uncertain',
  'held',
  'loadFailed',
  'failed',
  'details',
  'removalHelp',
  'removeAmount',
  'proposedAmount',
  'currentAmount',
  'noSavedExpense',
  'rateBasis',
  'rateTime',
  'notRecorded',
  'formerTraveler',
  'retainedReceipts',
  'retainedReceipts.one',
  'booking',
  'bookingNone',
  'proposedPayers',
  'proposedShares',
  'proposedItems',
  'equalShare',
  'ended',
];
it('provides every expense proposal review message in all23 Family locales', () => {
  expect(Object.keys(modules)).toHaveLength(23);
  for (const [locale, strings] of Object.entries(modules))
    for (const part of keys) {
      const key = 'costs.expenseReview.' + part;
      expect(strings[key], locale + '/' + key).toBeTypeOf('string');
      expect(strings[key].trim().length).toBeGreaterThan(0);
      expect(strings[key]).not.toContain('costs.expenseReview.');
      const expected = [
        'create',
        'change',
        'remove',
        'formerTraveler',
        'retainedReceipts',
        'retainedReceipts.one',
      ].includes(part)
        ? ['{count}']
        : [];
      expect(strings[key].match(/\{[^}]+\}/g) ?? [], locale + '/' + key).toEqual(expected);
    }
});
