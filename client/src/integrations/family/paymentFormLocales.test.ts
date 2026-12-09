import { expect, it } from 'vitest';
const modules = import.meta.glob('../../../../family-shared/src/i18n/*/budget.ts', {
  eager: true,
  import: 'default',
}) as Record<string, Record<string, string>>;
const keys = [
  'ended',
  'loadFailed',
  'opening',
  'missingPayment',
  'noteTooLong',
  'validation.newConversion',
  'validation.historicalAmount',
  'validation.positiveAmount',
  'validation.tripCurrency',
  'validation.details',
  'reviewUnavailable',
  'proposalRefresh',
  'savedRefresh',
  'cancelled',
  'held',
  'unconfirmed',
  'reviewUndo',
  'reviewPayment',
  'confirmUndo',
  'recordPayment',
  'checking',
  'recording',
  'action',
  'direct',
  'propose',
  'proposalHelp',
  'amount',
  'replaceConversion',
  'keepConversion',
  'target',
  'chooseTripCurrency',
  'rate',
  'effective',
  'undoHelp',
  'date',
  'reviewFailed',
  'review',
  'proposedTransfers',
  'recordTransfers',
  'balanceHelp',
  'undoResult',
  'replacePayment',
];
it('provides every payment form and recovery message in all 23 Family locales', () => {
  expect(Object.keys(modules)).toHaveLength(23);
  for (const [locale, strings] of Object.entries(modules))
    for (const part of keys) {
      const key = 'costs.paymentForm.' + part;
      expect(strings[key], locale + '/' + key).toBeTypeOf('string');
      expect(strings[key].trim().length).toBeGreaterThan(0);
      expect(strings[key]).not.toContain('costs.paymentForm.');
      expect(strings[key].match(/\{[^}]+\}/g) ?? []).toEqual([]);
    }
});
