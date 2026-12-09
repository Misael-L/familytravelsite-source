import { expect, it } from 'vitest';
const modules = import.meta.glob('../../../../family-shared/src/i18n/*/budget.ts', {
  eager: true,
  import: 'default',
}) as Record<string, Record<string, string>>;
const keys = [
  'changed',
  'name',
  'total',
  'whoPaid',
  'paidBy',
  'useTotal',
  'noSplit',
  'shareFor',
  'itemName',
  'itemAmount',
  'itemPerson',
  'removeItem',
  'addItem',
  'addReceiptFiles',
  'uploadHelp',
  'removeReceipt',
  'mixedReceipts',
  'add',
  'edit',
  'closeForm',
  'saveExpense',
  'proposeExpense',
  'saveChanges',
  'proposeChanges',
  'saveAs',
  'expense',
  'proposal',
  'invalid',
  'unavailable',
  'heldHelp',
  'ended',
  'conversion',
  'targetHelp',
  'sameCurrency',
  'preview',
  'receiptsHelp',
  'saveDirect',
  'saved',
  'proposalSaved',
  'refreshSaved',
  'refreshProposal',
  'held',
  'unconfirmed',
  'opening',
  'openFailed',
  'currencyRequired',
  'prefillUnsupported',
  'changeDenied',
  'targetChanged',
];
it('provides complete expense-form messages and interpolation templates in all 23 Family locales', () => {
  expect(Object.keys(modules)).toHaveLength(23);
  for (const [locale, strings] of Object.entries(modules))
    for (const part of keys) {
      const key = 'costs.expenseForm.' + part;
      expect(strings[key], locale + '/' + key).toBeTypeOf('string');
      expect(strings[key].trim().length).toBeGreaterThan(0);
      expect(strings[key]).not.toContain('costs.expenseForm.');
      const expected =
        part === 'itemPerson'
          ? ['{person}', '{count}']
          : ['paidBy', 'shareFor'].includes(part)
            ? ['{person}']
            : ['itemName', 'itemAmount', 'removeItem', 'removeReceipt'].includes(part)
              ? ['{count}']
              : [];
      expect((strings[key].match(/\{[^}]+\}/g) ?? []).sort(), locale + '/' + key).toEqual(expected.sort());
    }
});
