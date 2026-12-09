import { expect, it } from 'vitest';
const modules = import.meta.glob('../../../../family-shared/src/i18n/*/budget.ts', {
  eager: true,
  import: 'default',
}) as Record<string, Record<string, string>>;
const keys = [
  'costs.expenseRemoval.review',
  'costs.expenseRemoval.submitProposal',
  'costs.expenseRemoval.checking',
  'costs.expenseRemoval.sending',
  'costs.expenseRemoval.details',
  'costs.expenseRemoval.removeHelp',
  'costs.expenseRemoval.proposalRemovalHelp',
  'costs.expenseRemoval.receiptLinks',
  'costs.expenseRemoval.receiptLinks.one',
  'costs.expenseRemoval.proposalReceiptLinks',
  'costs.expenseRemoval.proposalReceiptLinks.one',
  'costs.expenseRemoval.bookingHelp',
  'costs.expenseRemoval.paymentsHelp',
  'costs.expenseRemoval.proposalPaymentsHelp',
  'costs.expenseRemoval.mode',
  'costs.expenseRemoval.direct',
  'costs.expenseRemoval.propose',
  'costs.expenseRemoval.proposalHelp',
  'costs.expenseRemoval.confirmDirect',
  'costs.expenseRemoval.confirmProposal',
  'costs.expenseRemoval.reviewFailed',
  'costs.expenseRemoval.reviewUnavailable',
  'costs.expenseRemoval.unconfirmed',
  'costs.expenseRemoval.refreshRemoved',
  'costs.expenseRemoval.refreshProposed',
  'costs.expenseRemoval.cancelled',
  'costs.expenseRemoval.rejected',
  'costs.expenseRemoval.opening',
  'costs.expenseRemoval.loadFailed',
  'costs.expenseRemoval.denied',
  'costs.expenseRemoval.changed',
  'costs.uploadDraft.title',
  'costs.uploadDraft.counts',
  'costs.uploadDraft.counts.one',
  'costs.uploadDraft.help',
  'costs.uploadDraft.check',
  'costs.uploadDraft.cancel',
  'costs.uploadDraft.checked',
  'costs.uploadDraft.cancelTitle',
  'costs.uploadDraft.cancelHelp',
  'costs.uploadDraft.confirmCancel',
  'costs.uploadDraft.keep',
  'costs.uploadDraft.continueUploads',
  'costs.uploadDraft.prepareSave',
  'costs.uploadDraft.prepareHelp',
];
it('provides removal and draft messages with complete plural and interpolation templates in all 23 Family locales', () => {
  expect(Object.keys(modules)).toHaveLength(23);
  for (const [locale, strings] of Object.entries(modules))
    for (const key of keys) {
      expect(strings[key], locale + '/' + key).toBeTypeOf('string');
      expect(strings[key].trim()).not.toBe('');
      expect(strings[key]).not.toContain('costs.');
      const expected =
        key.includes('receiptLinks') || key.includes('proposalReceiptLinks')
          ? ['{count}']
          : key.startsWith('costs.uploadDraft.counts')
            ? ['{count}', '{registered}']
            : [];
      expect((strings[key].match(/\{[^}]+\}/g) ?? []).sort(), locale + '/' + key).toEqual(expected.sort());
    }
});
