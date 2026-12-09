import { parseExpenseScope } from '@family/backend/lib/costs/expenseContract';
import { parseExpensePlanningDeleteOutcome } from '@family/backend/lib/costs/expensePlanningDeleteCommand';
import { prepareExpensePlanningDeleteOriginal } from '@family/backend/lib/costs/expensePlanningDeleteContext';
import { expect, it } from 'vitest';
import wire from '../../../../family-backend/tests/expensePlanningDeleteCommandSqlFixture.json';
import { planningRemovalSnapshot } from '../../../tests/helpers/planningRemoval';
import { checkedExpensePlanningDeleteCurrent as check } from './expensePlanningDeleteCurrent';
const r = wire.records,
  p = prepareExpensePlanningDeleteOriginal({
    source_url: 'http://127.0.0.1:58071',
    operation_id: r.planned_original.operation_id,
    publication: 'direct',
    context: r.planned_original.context as Parameters<typeof prepareExpensePlanningDeleteOriginal>[0]['context'],
  }),
  scope = parseExpenseScope(p.command.scope),
  outcome = parseExpensePlanningDeleteOutcome(r.committed_outcome, p);
const current = () => planningRemovalSnapshot(p, outcome, scope);
it('keeps a current complete financial/FX/receipt view separate from historical proof', () => {
  const s = current();
  expect(check(s, outcome, p, scope)).toEqual(s);
});
it.each(['user_id', 'person_id', 'family_id', 'trip_id', 'session_id'] as const)('refuses a foreign %s', (key) => {
  const s = current();
  s.scope[key] = 'fc301400-0000-4000-8000-000000000001';
  expect(() => check(s, outcome, p, scope)).toThrow();
});
it.each(['trip', 'collection'] as const)('refuses a stale %s clock', (key) => {
  const s = current();
  if (key === 'trip') s.trip_revision--;
  else s.collection_revision = String(BigInt(s.collection_revision) - 1n);
  expect(() => check(s, outcome, p, scope)).toThrow();
});
it('unknown outcome cannot qualify any current publication', () => {
  expect(() => check(current(), { ...outcome, status: 'unknown', acknowledgement: null }, p, scope)).toThrow();
});
it('same-clock source presence contradicts a removal', () => {
  const s = planningRemovalSnapshot(p, { ...outcome, acknowledgement: null, status: 'cancelled' }, scope);
  s.trip_revision = outcome.acknowledgement?.trip_revision_after ?? 0;
  s.collection_revision = outcome.acknowledgement?.collection_revision_after ?? '0';
  expect(() => check(s, outcome, p, scope)).toThrow();
});
it('later clocks preserve later current data rather than replaying historical absence', () => {
  const s = planningRemovalSnapshot(p, { ...outcome, acknowledgement: null, status: 'cancelled' }, scope);
  s.trip_revision = (outcome.acknowledgement?.trip_revision_after ?? 0) + 1;
  s.collection_revision = String(BigInt(outcome.acknowledgement?.collection_revision_after ?? '0') + 1n);
  expect(check(s, outcome, p, scope).entries).toHaveLength(1);
});
it('cancellation at the original clock must preserve the exact source money, FX and receipts', () => {
  const o = { ...outcome, status: 'cancelled' as const, acknowledgement: null },
    s = planningRemovalSnapshot(p, o, scope);
  expect(check(s, o, p, scope).entries).toHaveLength(1);
  s.entries[0].state.note = 'Altered';
  expect(() => check(s, o, p, scope)).toThrow();
});
it('older snapshot dialects cannot be substituted for the complete v3 view', () => {
  expect(() => check({ ...current(), format: 'family.expense-snapshot.v2' }, outcome, p, scope)).toThrow();
});
