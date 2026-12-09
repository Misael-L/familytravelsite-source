import { boundedMinor } from './exactMoney';
import {
  expenseId,
  expenseIdentity,
  parseExactExpenseState,
  parseExpenseScope,
  type ExactExpenseState,
  type ExpenseScope,
} from './expenseContract';
import type { ExpenseClientOwner } from './expenseCommandClient';

export type ExpenseSnapshotCounts = {
  expenses: number;
  shares: number;
  payers: number;
  items: number;
  item_participants: number;
};
export type ExpenseSnapshot = {
  format: 'family.expense-snapshot.v1';
  scope: ExpenseScope;
  trip_revision: number;
  collection_revision: string;
  trip_currency_code: string | null;
  counts: ExpenseSnapshotCounts;
  entries: { created_at: string; state: ExactExpenseState }[];
  complete: true;
  admission: { commands: false; native_controls: false };
};
function requireValue(ok: unknown, message = 'Incomplete or invalid expense snapshot'): asserts ok {
  if (!ok) throw new Error(message);
}
function record(value: unknown, names: string): Record<string, unknown> {
  requireValue(value && typeof value === 'object' && !Array.isArray(value));
  const r = value as Record<string, unknown>,
    keys = names.split(' ');
  requireValue(
    Object.keys(r).length === keys.length && keys.every((k) => Object.prototype.hasOwnProperty.call(r, k))
  );
  return r;
}
function count(value: unknown) {
  requireValue(typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= 20000);
  return value;
}
function stamp(value: unknown) {
  requireValue(
    typeof value === 'string' &&
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(value) &&
      +value.slice(0, 4) > 0
  );
  const n = Date.parse(value);
  requireValue(Number.isFinite(n) && new Date(n).toISOString().slice(0, 19) === value.slice(0, 19));
}
function freeze<T>(value: T): T {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}
/** Complete published financial state only. No float conversion, missing-row default, pagination or legacy ticket reconstruction. */
export function parseExpenseSnapshot(value: unknown): ExpenseSnapshot {
  requireValue(new TextEncoder().encode(JSON.stringify(value)).length <= 8388608);
  const r = record(
    value,
    'format scope trip_revision collection_revision trip_currency_code counts entries complete admission'
  );
  requireValue(r.format === 'family.expense-snapshot.v1' && r.complete === true);
  const scope = parseExpenseScope(r.scope);
  requireValue(
    typeof r.trip_revision === 'number' && Number.isSafeInteger(r.trip_revision) && r.trip_revision > 0
  );
  requireValue(boundedMinor(r.collection_revision) >= 0n);
  requireValue(
    r.trip_currency_code === null ||
      (typeof r.trip_currency_code === 'string' && /^[A-Z]{3}$/.test(r.trip_currency_code))
  );
  const counts = record(r.counts, 'expenses shares payers items item_participants');
  for (const n of Object.values(counts)) count(n);
  requireValue(
    (counts.expenses as number) <= 10000 &&
      Object.values(counts).reduce<number>((n, c) => n + (c as number), 0) <= 20000
  );
  const admission = record(r.admission, 'commands native_controls');
  requireValue(admission.commands === false && admission.native_controls === false);
  requireValue(Array.isArray(r.entries) && r.entries.length === counts.expenses);
  const actual: ExpenseSnapshotCounts = {
    expenses: r.entries.length,
    shares: 0,
    payers: 0,
    items: 0,
    item_participants: 0,
  };
  let previous = '';
  for (const raw of r.entries) {
    const e = record(raw, 'created_at state');
    stamp(e.created_at);
    const state = parseExactExpenseState(e.state);
    requireValue(state.trip_id === scope.trip_id && state.id > previous);
    previous = state.id;
    actual.shares += state.shares.length;
    actual.payers += state.payers.length;
    actual.items += state.items.length;
    actual.item_participants += state.items.reduce((n, i) => n + i.person_ids.length, 0);
  }
  requireValue(expenseIdentity(actual) === expenseIdentity(counts));
  return freeze(structuredClone(r) as ExpenseSnapshot);
}
function sourceOrigin(value: string) {
  const u = new URL(value);
  requireValue(
    value.length <= 2048 &&
      ['http:', 'https:'].includes(u.protocol) &&
      !u.username &&
      !u.password &&
      !u.search &&
      !u.hash &&
      u.pathname === '/',
    'Expense snapshot server origin required'
  );
  return u.origin;
}
/** Transport must be separately qualified. No raw-table, stale-cache, alternate-server or empty-list fallback. */
export function createExpenseSnapshotReader(
  port: (trip: string) => Promise<unknown>,
  owner: ExpenseClientOwner
) {
  const surface = owner.surface;
  requireValue(['web', 'native'].includes(surface));
  return async (trip: string): Promise<ExpenseSnapshot> => {
    expenseId(trip);
    owner.assertCurrent();
    const origin = sourceOrigin(owner.source()),
      scope = parseExpenseScope(owner.scope(trip));
    requireValue(scope.trip_id === trip && owner.surface === surface, 'Expense snapshot owner changed');
    const fence = () => {
      owner.assertCurrent();
      requireValue(
        sourceOrigin(owner.source()) === origin &&
          owner.surface === surface &&
          expenseIdentity(parseExpenseScope(owner.scope(trip))) === expenseIdentity(scope),
        'Expense snapshot owner changed'
      );
    };
    let value: unknown;
    try {
      value = await port(trip);
    } finally {
      fence();
    }
    const snapshot = parseExpenseSnapshot(value);
    requireValue(
      expenseIdentity(snapshot.scope) === expenseIdentity(scope),
      'Expense snapshot belongs to another owner'
    );
    fence();
    return snapshot;
  };
}
