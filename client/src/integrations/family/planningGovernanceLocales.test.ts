import { expect, it } from 'vitest';
const modules = import.meta.glob('../../../../family-shared/src/i18n/*/budget.ts', {
  eager: true,
  import: 'default',
}) as Record<string, Record<string, string>>;
const keys = [
  'title',
  'help',
  'cancelHelp',
  'loadForm',
  'submit',
  'list',
  'empty',
  'proposal',
  'open',
  'author',
  'approve',
  'reject',
  'withdraw',
  'note',
  'submitted',
  'decided',
  'superseded',
  'proposedCounts',
  'currentCounts',
  'missing',
  'changed',
  'history',
  'requestProposal',
  'requestReview',
  'requestWithdrawal',
  'requested',
  'refresh',
  'blocked',
  'statusPending',
  'statusApproved',
  'statusRejected',
  'statusWithdrawn',
  'noteSaved',
  'send',
  'discard',
];
it('provides every planning governance message in all23 Family locales', () => {
  expect(Object.keys(modules)).toHaveLength(23);
  for (const [locale, strings] of Object.entries(modules))
    for (const part of keys) {
      const key = 'costs.planningGovernance.' + part;
      expect(strings[key], locale + '/' + key).toBeTypeOf('string');
      expect(strings[key].trim().length).toBeGreaterThan(0);
      expect(strings[key]).not.toContain('costs.planningGovernance.');
      expect(strings[key]).not.toMatch(/\{[^}]+\}/);
    }
});
