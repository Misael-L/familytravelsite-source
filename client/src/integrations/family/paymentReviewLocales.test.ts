import { expect, it } from 'vitest';
const modules = import.meta.glob('../../../../family-shared/src/i18n/*/budget.ts', {
  eager: true,
  import: 'default',
}) as Record<string, Record<string, string>>;
const keys = [
  'ended',
  'loadFailed',
  'failed',
  'approved',
  'rejected',
  'withdrawn',
  'submitted',
  'cancelled',
  'superseded',
  'uncertain',
  'confirmApprove',
  'confirmReject',
  'confirmWithdraw',
  'saving',
  'checking',
  'loading',
  'empty',
  'newRow',
  'changeRow',
  'removeRow',
  'allRow',
  'transferRow',
  'row',
  'back',
  'reviewApprove',
  'reviewReject',
  'reviewWithdraw',
  'readOnly',
  'withdrawHelp',
  'rejectHelp',
  'approveHelp',
  'held',
  'details',
  'proposedAll',
  'proposedTransfer',
  'proposedRemove',
  'proposedChange',
  'proposedNew',
  'settlementMissing',
  'noTransfers',
  'settlementHelp',
  'originalCurrency',
  'converted',
  'preserve',
  'deleteHelp',
  'loadedPayment',
  'currencyUnknown',
  'paymentHelp',
];
it('provides all payment review messages and complete row templates in all 23 Family locales', () => {
  expect(Object.keys(modules)).toHaveLength(23);
  for (const [locale, strings] of Object.entries(modules))
    for (const part of keys) {
      const key = 'costs.paymentReview.' + part;
      expect(strings[key], locale + '/' + key).toBeTypeOf('string');
      expect(strings[key].trim().length).toBeGreaterThan(0);
      expect(strings[key]).not.toContain('costs.paymentReview.');
      expect(strings[key].match(/\{[^}]+\}/g) ?? [], locale + '/' + key).toEqual(
        part.endsWith('Row') || part === 'row' ? ['{count}'] : []
      );
    }
});
