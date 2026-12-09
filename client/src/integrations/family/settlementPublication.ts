import { expenseIdentity } from '@family/backend/lib/costs/expenseContract';
import { parseExpenseFxFact } from '@family/backend/lib/costs/expenseFxFact';
import { parseExpenseFxSnapshot, type ExpenseFxSnapshot } from '@family/backend/lib/costs/expenseFxSnapshot';
import {
  parseExpenseReceiptSnapshot,
  type ExpenseReceiptSnapshot,
} from '@family/backend/lib/costs/expenseReceiptSnapshot';
import { parseExpenseSnapshot, type ExpenseSnapshot } from '@family/backend/lib/costs/expenseSnapshot';
import { parseSettlementSnapshot, type SettlementSnapshot } from '@family/backend/lib/costs/settlementSnapshot';
import type { BudgetItem } from '../../types';
import { expenseFxReceipts } from './expenseFxPublication';
import { paymentRecoveryFailure } from './paymentOriginal';
import type { ReceiptFile } from './receiptCurrentPublication';
import { receiptFinancials } from './receiptCurrentPublication';
import { projectSettlementExpenses } from './settlementProjection';
import type { FamilyViews } from './views';
export type FamilyCostsPublication = {
  snapshot: SettlementSnapshot;
  people: ReadonlyArray<{ person_id: string; name: string; listed: boolean }>;
  roster: ReadonlyArray<{ person_id: string; name: string }>;
};
type Member = { id: number; username?: string | null };
export function prepareFamilyCosts(
  raw: unknown,
  views: FamilyViews,
  members: readonly Member[]
): FamilyCostsPublication {
  const snapshot = parseSettlementSnapshot(raw),
    names = new Map(members.map((m) => [m.id, m.username?.trim()])),
    people = new Set<string>();
  for (const e of snapshot.expenses.entries) {
    for (const p of [...e.state.payers, ...e.state.shares]) people.add(p.person_id);
    for (const item of e.state.items) for (const id of item.person_ids) people.add(id);
  }
  for (const p of snapshot.payments) {
    people.add(p.from_person_id);
    people.add(p.to_person_id);
  }
  const roster = members
    .map((m, index) => ({
      person_id: views.ids.uuid('person', m.id),
      name: m.username?.trim() || `Traveler ${index + 1}`,
    }))
    .sort((a, b) => a.person_id.localeCompare(b.person_id));
  if (new Set(roster.map((p) => p.person_id)).size !== roster.length) throw paymentRecoveryFailure();
  return {
    snapshot,
    roster,
    people: [...people].sort().map((person_id, index) => {
      const name = names.get(views.ids.register('person', person_id));
      return { person_id, name: name || `Traveler ${index + 1}`, listed: !!name };
    }),
  };
}
export type SettlementPublicationBundle = {
  familyCosts?: FamilyCostsPublication | null;
  familyExpenseSnapshot?: unknown;
  budgetItems: BudgetItem[];
  files: ReceiptFile[];
  members: Member[];
  trip: { id: number; currency?: string; family_calendar: { trip_revision: number } };
};
export function assertSettlementCurrentPublication(
  current: SettlementSnapshot,
  bundle: SettlementPublicationBundle,
  views: FamilyViews
) {
  const before = parseSettlementSnapshot(current),
    publication = bundle.familyCosts;
  if (!publication) throw paymentRecoveryFailure();
  const now = parseSettlementSnapshot(publication.snapshot);
  if (
    expenseIdentity(before.scope) !== expenseIdentity(now.scope) ||
    now.trip_revision < before.trip_revision ||
    BigInt(now.payment_collection_revision) < BigInt(before.payment_collection_revision) ||
    expenseIdentity(now.expenses) !== expenseIdentity(bundle.familyExpenseSnapshot) ||
    views.ids.uuid('trip', bundle.trip.id) !== now.scope.trip_id ||
    bundle.trip.family_calendar.trip_revision !== now.trip_revision ||
    expenseIdentity({ people: publication.people, roster: publication.roster }) !==
      expenseIdentity((({ people, roster }) => ({ people, roster }))(prepareFamilyCosts(now, views, bundle.members)))
  )
    throw paymentRecoveryFailure();
  assertExpenseProgress(before.expenses, now.expenses);
  if (bundle.trip.currency !== (now.expenses.trip_currency_code ?? 'USD')) throw paymentRecoveryFailure();
  const rows = (items: BudgetItem[]) =>
    items.map((row) => ({ ...row, members: row.members?.map(({ username: _name, ...member }) => member) }));
  if (
    expenseIdentity(rows(bundle.budgetItems)) !==
    expenseIdentity(rows(projectSettlementExpenses(now.expenses, views, bundle.files)))
  )
    throw paymentRecoveryFailure();
  if (
    now.payment_collection_revision === before.payment_collection_revision &&
    expenseIdentity(now.payments) !== expenseIdentity(before.payments)
  )
    throw paymentRecoveryFailure();
  for (const previous of before.payments) {
    const present = now.payments.find((p) => p.id === previous.id);
    if (
      present &&
      (BigInt(present.revision) < BigInt(previous.revision) ||
        (present.revision === previous.revision && expenseIdentity(present) !== expenseIdentity(previous)))
    )
      throw paymentRecoveryFailure();
  }
  return now;
}

type ExpenseObservation = ExpenseSnapshot | ExpenseReceiptSnapshot | ExpenseFxSnapshot;
/** Validate full exact publication for an older or current expense command without a numeric display projection. */
export function assertExactExpenseCurrentPublication(
  current: ExpenseObservation,
  bundle: SettlementPublicationBundle,
  views: FamilyViews
) {
  const now = assertSettlementCurrentPublication(parseSettlementSnapshot(bundle.familyCosts?.snapshot), bundle, views);
  if (current.format === 'family.expense-snapshot.v3')
    assertExpenseProgress(parseExpenseFxSnapshot(current), now.expenses);
  else if (current.format === 'family.expense-snapshot.v2')
    assertExpenseProgress(parseExpenseReceiptSnapshot(current), expenseFxReceipts(now.expenses));
  else assertExpenseProgress(parseExpenseSnapshot(current), receiptFinancials(expenseFxReceipts(now.expenses)));
  return now;
}
function assertExpenseProgress(before: ExpenseObservation, now: ExpenseObservation) {
  if (
    expenseIdentity(before.scope) !== expenseIdentity(now.scope) ||
    now.trip_revision < before.trip_revision ||
    BigInt(now.collection_revision) < BigInt(before.collection_revision) ||
    (now.collection_revision === before.collection_revision &&
      expenseIdentity({
        entries: now.entries,
        counts: now.counts,
        receipts: 'receipts' in now ? now.receipts : null,
      }) !==
        expenseIdentity({
          entries: before.entries,
          counts: before.counts,
          receipts: 'receipts' in before ? before.receipts : null,
        }))
  )
    throw paymentRecoveryFailure();
  for (const previous of before.entries) {
    const present = now.entries.find((e) => e.state.id === previous.state.id);
    if (
      present &&
      (BigInt(present.state.expense_revision) < BigInt(previous.state.expense_revision) ||
        (present.state.expense_revision === previous.state.expense_revision &&
          expenseIdentity(present.state) !== expenseIdentity(previous.state)))
    )
      throw paymentRecoveryFailure();
    if (present && 'fx' in previous && 'fx' in present) {
      const previousFx = parseExpenseFxFact(previous.fx),
        presentFx = parseExpenseFxFact(present.fx);
      if (
        BigInt(presentFx.revision) < BigInt(previousFx.revision) ||
        (presentFx.revision === previousFx.revision && expenseIdentity(presentFx) !== expenseIdentity(previousFx))
      )
        throw paymentRecoveryFailure();
    }
  }
}
