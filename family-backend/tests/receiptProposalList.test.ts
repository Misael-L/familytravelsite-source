import { expect, it } from 'vitest';
import wire from './receiptCommandsSqlFixture.json';
import { parseReceiptProposalList } from '../src/lib/costs/receiptCommands';
function list() {
  const p = wire.proposal;
  return { format: 'family.expense-receipt-proposals.v1', scope: p.scope, native_controls: false,
    proposals: [{ id: p.proposal_id, expense_id: p.original.expense_id, file_id: p.original.file_id,
      action: p.original.action, author_person_id: p.author_person_id, command_sha256: p.command_sha256, can_review: true }] };
}
it('retains exact receipt identity in a frozen proposal queue', () => {
  const raw = list(), parsed = parseReceiptProposalList(raw);
  expect(parsed).toEqual(raw); expect(Object.isFrozen(parsed.proposals[0])).toBe(true);
  raw.proposals[0].action = 'attach'; expect(parsed.proposals[0].action).toBe(wire.proposal.original.action);
});
it.each(['legacy', 'missing-file', 'duplicate', 'extra', 'foreign-layer', 'invalid-id'] as const)('refuses %s queue evidence', mode => {
  const raw = list();
  if (mode === 'legacy') raw.format = 'family.expense-proposals.v1';
  if (mode === 'missing-file') delete (raw.proposals[0] as { file_id?: string }).file_id;
  if (mode === 'duplicate') raw.proposals.push(raw.proposals[0]);
  if (mode === 'extra') Object.assign(raw.proposals[0], { note: 'Unspecified data' });
  if (mode === 'foreign-layer') raw.scope = { ...raw.scope, layer: 'draft' };
  if (mode === 'invalid-id') raw.proposals[0].file_id = 'native-12';
  expect(() => parseReceiptProposalList(raw)).toThrow();
});
