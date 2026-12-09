import { boundedMinor, currencyUnit, decimalToMinor, recordedRate } from './exactMoney';

type JsonObject = Record<string, unknown>;
function requireValue(ok: unknown, message = 'Invalid exact expense contract'): asserts ok {
  if (!ok) throw new Error(message);
}
function object(value: unknown, fields: string): JsonObject {
  requireValue(value && typeof value === 'object' && !Array.isArray(value));
  const row = value as JsonObject,
    keys = fields.split(' ');
  requireValue(
    Object.keys(row).length === keys.length && keys.every((k) => Object.prototype.hasOwnProperty.call(row, k))
  );
  return row;
}
function text(value: unknown, bytes: number, nonempty = false): string {
  requireValue(typeof value === 'string');
  requireValue(new TextEncoder().encode(value).length <= bytes && (!nonempty || value.trim().length > 0));
  return value;
}
function nullableText(value: unknown, bytes: number) {
  if (value !== null) text(value, bytes);
}
export function expenseId(value: unknown): string {
  requireValue(
    typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value)
  );
  return value;
}
function nullableId(value: unknown) {
  if (value !== null) expenseId(value);
}
function digest(value: unknown) {
  requireValue(typeof value === 'string' && /^[a-f0-9]{64}$/.test(value));
}
function integer(value: unknown, minimum = 0) {
  requireValue(typeof value === 'number' && Number.isSafeInteger(value) && value >= minimum);
}
function revision(value: unknown) {
  requireValue(boundedMinor(value) > 0n);
}
function bool(value: unknown) {
  requireValue(typeof value === 'boolean');
}
function currency(value: unknown) {
  requireValue(typeof value === 'string' && /^[A-Z]{3}$/.test(value));
}
function oneOf(value: unknown, choices: string[]) {
  requireValue(typeof value === 'string' && choices.includes(value));
}
const categories = [
  'accommodation',
  'food',
  'groceries',
  'transport',
  'flights',
  'activities',
  'sightseeing',
  'shopping',
  'fees',
  'health',
  'tips',
  'other',
];
const modes = ['unallocated', 'equal', 'custom', 'ticket'];
function date(value: unknown) {
  if (value === null) return;
  requireValue(typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value));
  const y = +value.slice(0, 4),
    m = +value.slice(5, 7),
    d = +value.slice(8, 10);
  const days = [
    31,
    y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0) ? 29 : 28,
    31,
    30,
    31,
    30,
    31,
    31,
    30,
    31,
    30,
    31,
  ];
  requireValue(y > 0 && m > 0 && m <= 12 && d > 0 && d <= days[m - 1]);
}
function list(value: unknown): unknown[] {
  requireValue(Array.isArray(value) && value.length <= 128);
  return value;
}
function unique(ids: string[]) {
  requireValue(new Set(ids).size === ids.length);
}
function bounded(value: unknown, size: number) {
  text(JSON.stringify(value), size);
}
function clone<T>(value: T): T {
  return structuredClone(value);
}
export type ExpenseScope = {
  version: 1;
  layer: 'published';
  trip_id: string;
  family_id: string;
  user_id: string;
  person_id: string;
  session_id: string;
};
export function parseExpenseScope(value: unknown): ExpenseScope {
  const s = object(value, 'version layer trip_id family_id user_id person_id session_id');
  requireValue(s.version === 1 && s.layer === 'published');
  for (const k of ['trip_id', 'family_id', 'user_id', 'person_id', 'session_id']) expenseId(s[k]);
  return clone(s) as ExpenseScope;
}
export type ExpenseObservation = {
  trip_revision: number;
  expense_revision: string | null;
  expense_sha256: string;
  targets_sha256: string;
  pending_sha256: string;
  currency_minor_unit: number;
};
function observation(value: unknown): ExpenseObservation {
  const o = object(
    value,
    'trip_revision expense_revision expense_sha256 targets_sha256 pending_sha256 currency_minor_unit'
  );
  integer(o.trip_revision, 1);
  if (o.expense_revision !== null) revision(o.expense_revision);
  for (const k of ['expense_sha256', 'targets_sha256', 'pending_sha256']) digest(o[k]);
  currencyUnit(o.currency_minor_unit);
  return o as ExpenseObservation;
}
export type ExpenseTargets = { currency_code: string; reservation_id: string | null };
function targets(value: unknown): ExpenseTargets {
  const t = object(value, 'currency_code reservation_id');
  currency(t.currency_code);
  nullableId(t.reservation_id);
  return t as ExpenseTargets;
}
export type ExactExpenseDesired = {
  format: 'family.expense-aggregate.v1';
  name: string;
  category: string;
  currency_code: string;
  total: string;
  expense_date: string | null;
  note: string | null;
  reservation_id: string | null;
  exchange_rate: string;
  split_mode: 'unallocated' | 'equal' | 'custom' | 'ticket';
  shares: { person_id: string; amount: string | null }[];
  payers: { person_id: string; amount: string }[];
  items: { id: string; name: string; amount: string; person_ids: string[] }[];
};
export function parseExactExpenseDesired(value: unknown, unit: number): ExactExpenseDesired {
  const p = object(
    value,
    'format name category currency_code total expense_date note reservation_id exchange_rate split_mode shares payers items'
  );
  bounded(p, 131072);
  requireValue(p.format === 'family.expense-aggregate.v1');
  text(p.name, 1024, true);
  oneOf(p.category, categories);
  currency(p.currency_code);
  date(p.expense_date);
  nullableText(p.note, 20000);
  nullableId(p.reservation_id);
  recordedRate(p.exchange_rate);
  oneOf(p.split_mode, modes);
  const total = decimalToMinor(p.total, unit);
  requireValue(total !== 0n);
  const shares = list(p.shares).map((value) => object(value, 'person_id amount'));
  unique(shares.map((s) => expenseId(s.person_id)));
  if (p.split_mode === 'equal') requireValue(shares.length > 0 && shares.every((s) => s.amount === null));
  else if (p.split_mode === 'custom')
    requireValue(
      shares.length > 0 && shares.reduce((n, s) => n + decimalToMinor(s.amount, unit), 0n) === total
    );
  else requireValue(shares.length === 0);
  const payers = list(p.payers).map((value) => object(value, 'person_id amount'));
  unique(payers.map((s) => expenseId(s.person_id)));
  requireValue(!payers.length || payers.reduce((n, s) => n + decimalToMinor(s.amount, unit), 0n) === total);
  const people = new Set<string>();
  const items = list(p.items).map((value) => {
    const i = object(value, 'id name amount person_ids');
    expenseId(i.id);
    text(i.name, 512, true);
    const ids = list(i.person_ids).map(expenseId);
    requireValue(ids.length > 0);
    unique(ids);
    ids.forEach((id) => people.add(id));
    requireValue(decimalToMinor(i.amount, unit) !== 0n);
    return i;
  });
  unique(items.map((i) => i.id as string));
  requireValue(
    p.split_mode === 'ticket'
      ? items.length > 0 &&
          people.size <= 128 &&
          items.reduce((n, i) => n + decimalToMinor(i.amount, unit), 0n) === total
      : items.length === 0
  );
  return clone(p) as ExactExpenseDesired;
}
export type ExactExpenseState = {
  id: string;
  trip_id: string;
  name: string;
  category: string;
  currency_code: string;
  currency_minor_unit: number;
  total_minor: string;
  expense_date: string | null;
  note: string | null;
  reservation_id: string | null;
  exchange_rate: string;
  split_mode: ExactExpenseDesired['split_mode'];
  allocation_version: 1 | 2;
  sort_order: number;
  created_by_person_id: string | null;
  expense_revision: string;
  shares: { person_id: string; amount_minor: string | null; effective_minor: string }[];
  payers: { person_id: string; amount_minor: string }[];
  items: { id: string; name: string; amount_minor: string; sort_order: number; person_ids: string[] }[];
};
export function parseExactExpenseState(value: unknown): ExactExpenseState {
  const s = object(
    value,
    'id trip_id name category currency_code currency_minor_unit total_minor expense_date note reservation_id exchange_rate split_mode allocation_version sort_order created_by_person_id shares payers items expense_revision'
  );
  bounded(s, 524288);
  expenseId(s.id);
  expenseId(s.trip_id);
  text(s.name, 1024, true);
  oneOf(s.category, categories);
  currency(s.currency_code);
  currencyUnit(s.currency_minor_unit);
  date(s.expense_date);
  nullableText(s.note, 20000);
  nullableId(s.reservation_id);
  recordedRate(s.exchange_rate);
  oneOf(s.split_mode, modes);
  requireValue(s.allocation_version === 1 || s.allocation_version === 2);
  integer(s.sort_order, -2147483648);
  nullableId(s.created_by_person_id);
  revision(s.expense_revision);
  const total = boundedMinor(s.total_minor);
  requireValue(total !== 0n);
  const shares = list(s.shares).map((value) => {
    const r = object(value, 'person_id amount_minor effective_minor');
    expenseId(r.person_id);
    boundedMinor(r.effective_minor);
    if (r.amount_minor !== null)
      requireValue(boundedMinor(r.amount_minor) === boundedMinor(r.effective_minor));
    return r;
  });
  unique(shares.map((r) => r.person_id as string));
  requireValue(
    s.split_mode === 'unallocated'
      ? !shares.length
      : shares.length > 0 && shares.reduce((n, r) => n + boundedMinor(r.effective_minor), 0n) === total
  );
  requireValue(
    shares.every((r) => (s.split_mode === 'equal' ? r.amount_minor === null : r.amount_minor !== null))
  );
  const payers = list(s.payers).map((value) => object(value, 'person_id amount_minor'));
  unique(payers.map((r) => expenseId(r.person_id)));
  requireValue(!payers.length || payers.reduce((n, r) => n + boundedMinor(r.amount_minor), 0n) === total);
  const people = new Set<string>();
  const items = list(s.items).map((value) => {
    const i = object(value, 'id name amount_minor sort_order person_ids');
    expenseId(i.id);
    text(i.name, 512, true);
    integer(i.sort_order);
    requireValue(boundedMinor(i.amount_minor) !== 0n);
    const ids = list(i.person_ids).map(expenseId);
    unique(ids);
    requireValue(ids.length > 0);
    ids.forEach((id) => people.add(id));
    return i;
  });
  unique(items.map((i) => i.id as string));
  unique(items.map((i) => String(i.sort_order)));
  requireValue(
    s.split_mode === 'ticket'
      ? items.length > 0 &&
          items.reduce((n, i) => n + boundedMinor(i.amount_minor), 0n) === total &&
          people.size === shares.length &&
          shares.every((r) => people.has(r.person_id as string))
      : items.length === 0
  );
  return clone(s) as ExactExpenseState;
}
export type ExpenseCommand = {
  format: 'family.expense-command.v1';
  operation_id: string;
  expense_id: string;
  scope: ExpenseScope;
  action: 'create' | 'replace' | 'delete';
  publication: 'direct' | 'propose';
  targets: ExpenseTargets;
  observation: ExpenseObservation;
  desired: ExactExpenseDesired | null;
};
export function parseExpenseCommand(value: unknown): ExpenseCommand {
  const c = object(
    value,
    'format operation_id expense_id scope action publication targets observation desired'
  );
  bounded(c, 262144);
  requireValue(c.format === 'family.expense-command.v1');
  expenseId(c.operation_id);
  expenseId(c.expense_id);
  requireValue(c.operation_id !== c.expense_id);
  parseExpenseScope(c.scope);
  oneOf(c.action, ['create', 'replace', 'delete']);
  oneOf(c.publication, ['direct', 'propose']);
  const o = observation(c.observation),
    t = targets(c.targets);
  requireValue((c.action === 'create') === (o.expense_revision === null));
  if (c.action === 'delete') requireValue(c.desired === null);
  else {
    const d = parseExactExpenseDesired(c.desired, o.currency_minor_unit);
    requireValue(d.currency_code === t.currency_code && d.reservation_id === t.reservation_id);
  }
  return clone(c) as ExpenseCommand;
}
export type ExpenseContext = {
  format: 'family.expense-command-context.v1';
  scope: ExpenseScope;
  expense_id: string;
  state: ExactExpenseState | null;
  targets: ExpenseTargets;
  observation: ExpenseObservation;
  authority: { direct: boolean; propose: boolean };
  admission: { dispatch: boolean; native_controls: boolean };
};
export type ExpenseBusinessContext = Omit<ExpenseContext, 'scope'>;
/** Business data for a redacted proposal; this parser never manufactures an Auth scope. */
export function parseExpenseBusinessContext(value: unknown, trip: string): ExpenseBusinessContext {
  const c = object(value, 'format expense_id state targets observation authority admission');
  bounded(c, 524288);
  requireValue(c.format === 'family.expense-command-context.v1');
  expenseId(trip);
  const id = expenseId(c.expense_id),
    o = observation(c.observation);
  targets(c.targets);
  const a = object(c.authority, 'direct propose'),
    gate = object(c.admission, 'dispatch native_controls');
  bool(a.direct);
  bool(a.propose);
  bool(gate.dispatch);
  bool(gate.native_controls);
  if (c.state === null) requireValue(o.expense_revision === null);
  else {
    const state = parseExactExpenseState(c.state);
    requireValue(
      state.id === id && state.trip_id === trip && state.expense_revision === o.expense_revision
    );
  }
  return clone(c) as ExpenseBusinessContext;
}
export function parseExpenseContext(value: unknown): ExpenseContext {
  const c = object(value, 'format scope expense_id state targets observation authority admission');
  bounded(c, 524288);
  const scope = parseExpenseScope(c.scope), { scope: _scope, ...business } = c;
  parseExpenseBusinessContext(business, scope.trip_id);
  return clone(c) as ExpenseContext;
}
export type ExpenseReceipt = {
  format: 'family.expense-receipt.v1';
  operation_id: string;
  expense_id: string;
  trip_id: string;
  action: ExpenseCommand['action'];
  status: 'committed' | 'proposed' | 'rejected' | 'cancelled';
  changed: boolean;
  trip_revision_before: number;
  trip_revision_after: number | null;
  expense_revision_before: string | null;
  expense_revision_after: string | null;
  expense_sha256_after: string | null;
  proposal_id: string | null;
  read_current_required: true;
};
export function parseExpenseReceipt(value: unknown): ExpenseReceipt {
  const r = object(
    value,
    'format operation_id expense_id trip_id action status changed trip_revision_before expense_revision_before expense_revision_after trip_revision_after expense_sha256_after proposal_id read_current_required'
  );
  requireValue(r.format === 'family.expense-receipt.v1' && r.read_current_required === true);
  for (const k of ['operation_id', 'expense_id', 'trip_id']) expenseId(r[k]);
  oneOf(r.action, ['create', 'replace', 'delete']);
  oneOf(r.status, ['committed', 'proposed', 'rejected', 'cancelled']);
  bool(r.changed);
  integer(r.trip_revision_before, 1);
  nullableId(r.proposal_id);
  if (r.expense_revision_before !== null) revision(r.expense_revision_before);
  requireValue((r.action === 'create') === (r.expense_revision_before === null));
  if (r.status === 'committed') {
    integer(r.trip_revision_after, 1);
    digest(r.expense_sha256_after);
    const delta = (r.trip_revision_after as number) - (r.trip_revision_before as number);
    requireValue(delta === 0 || delta === 1);
    if (r.action === 'delete') requireValue(r.changed === true && r.expense_revision_after === null);
    else {
      revision(r.expense_revision_after);
      if (r.action === 'create') requireValue(r.changed === true);
      else
        requireValue(
          r.changed
            ? boundedMinor(r.expense_revision_after) > boundedMinor(r.expense_revision_before)
            : r.expense_revision_after === r.expense_revision_before
        );
    }
    if (!r.changed) requireValue(delta === 0);
  } else
    requireValue(
      r.changed === false &&
        r.trip_revision_after === null &&
        r.expense_revision_after === null &&
        r.expense_sha256_after === null &&
        r.proposal_id !== null
    );
  return clone(r) as ExpenseReceipt;
}
export type ExpenseOutcome = {
  format: 'family.expense-outcome.v1';
  current_scope: ExpenseScope;
  operation_id: string;
  expense_id: string;
  status: 'unknown' | 'cancelled' | 'committed' | 'proposed' | 'rejected';
  acknowledgement: ExpenseReceipt | null;
};
export function parseExpenseOutcome(value: unknown): ExpenseOutcome {
  const o = object(value, 'format current_scope operation_id expense_id status acknowledgement');
  requireValue(o.format === 'family.expense-outcome.v1');
  const scope = parseExpenseScope(o.current_scope);
  expenseId(o.operation_id);
  expenseId(o.expense_id);
  oneOf(o.status, ['unknown', 'cancelled', 'committed', 'proposed', 'rejected']);
  if (o.acknowledgement === null) requireValue(o.status === 'unknown' || o.status === 'cancelled');
  else {
    const r = parseExpenseReceipt(o.acknowledgement);
    requireValue(
      o.status !== 'unknown' &&
        r.status === o.status &&
        r.operation_id === o.operation_id &&
        r.expense_id === o.expense_id &&
        r.trip_id === scope.trip_id
    );
  }
  return clone(o) as ExpenseOutcome;
}
/** Stable structural equality only; this is not a replacement for the server's JSONB SHA256. */
export function expenseIdentity(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(expenseIdentity).join(',') + ']';
  if (value && typeof value === 'object')
    return (
      '{' +
      Object.keys(value)
        .sort()
        .map((k) => JSON.stringify(k) + ':' + expenseIdentity((value as JsonObject)[k]))
        .join(',') +
      '}'
    );
  return JSON.stringify(value);
}
