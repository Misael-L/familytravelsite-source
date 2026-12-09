import { boundedMinor } from "./exactMoney";
import {
  expenseId,
  expenseIdentity,
  parseExactExpenseState,
  parseExpenseScope,
  type ExactExpenseState,
  type ExpenseScope,
} from "./expenseContract";
import { parseExpenseFxFact, type ExpenseFxFact } from "./expenseFxFact";
import { sameExpenseFxRate } from "./expenseFxSnapshot";
export type ExpenseFxCopyOrigin = {
  format: "family.expense-fx-copy-origin.v1";
  operation_id: string;
  source_expense_id: string;
  destination_expense_id: string;
  source_expense_revision: string;
  source_money_sha256: string;
  template_money: ExactExpenseState;
  source_fx: ExpenseFxFact;
  source_fx_sha256: string;
  template_fx: ExpenseFxFact;
  template_fx_sha256: string;
};
export type TripFxCopyReceipt = {
  trip_id: string;
  occasion: string;
  financial: {
    budget_policy: "fresh_unallocated";
    fx_policy: "historical_origin_only";
    receipt_policy: "excluded";
    history_policy: "not_copied";
    origin_count: number;
  };
  copy_format: "family.trip-fx-copy.v1";
  proposal_id: string;
  reminder_days: number;
  audience_branch_id: string | null;
  proposed_by_person_id: string;
};
export type TripFxCopyOutcome = {
  format: "family.trip-fx-copy-outcome.v1";
  operation_id: string;
  source_trip_id: string;
  scope: ExpenseScope;
  receipt: TripFxCopyReceipt;
  origins: ExpenseFxCopyOrigin[];
  admission: { commands: false; native_controls: false };
};
function check(value: unknown): asserts value {
  if (!value) throw Error("Invalid historical FX copy provenance");
}
function fields(value: unknown, names: string): Record<string, unknown> {
  check(value && typeof value === "object" && !Array.isArray(value));
  const r = value as Record<string, unknown>;
  check(Object.keys(r).sort().join(",") === names.split(" ").sort().join(","));
  return r;
}
function freeze<T>(v: T): T {
  if (v && typeof v === "object") {
    Object.values(v).forEach(freeze);
    Object.freeze(v);
  }
  return v;
}
function hash(v: unknown) {
  check(typeof v === "string" && /^[a-f0-9]{64}$/.test(v));
}
export function parseTripFxCopyReceipt(value: unknown): TripFxCopyReceipt {
  const r = fields(
    value,
    "trip_id occasion financial copy_format proposal_id reminder_days audience_branch_id proposed_by_person_id",
  );
  check(r.copy_format === "family.trip-fx-copy.v1");
  for (const k of ["trip_id", "proposal_id", "proposed_by_person_id"])
    expenseId(r[k]);
  if (r.audience_branch_id !== null) expenseId(r.audience_branch_id);
  check(
    ["trip", "vacation", "weekend", "other"].includes(r.occasion as string) &&
      Number.isSafeInteger(r.reminder_days) &&
      (r.reminder_days as number) >= 0,
  );
  const f = fields(
    r.financial,
    "budget_policy fx_policy receipt_policy history_policy origin_count",
  );
  check(
    f.budget_policy === "fresh_unallocated" &&
      f.fx_policy === "historical_origin_only" &&
      f.receipt_policy === "excluded" &&
      f.history_policy === "not_copied" &&
      Number.isSafeInteger(f.origin_count) &&
      (f.origin_count as number) >= 0 &&
      (f.origin_count as number) <= 10000,
  );
  return r as TripFxCopyReceipt;
}
/** A frozen historical descriptor. It is neither a new provider quote nor a replayable write. */
export function parseExpenseFxCopyOrigin(
  value: unknown,
  expected: {
    operation_id: string;
    source_trip_id: string;
    destination_trip_id: string;
    person_id: string;
  },
): ExpenseFxCopyOrigin {
  const r = fields(
    value,
    "format operation_id source_expense_id destination_expense_id source_expense_revision source_money_sha256 template_money source_fx source_fx_sha256 template_fx template_fx_sha256",
  );
  check(r.format === "family.expense-fx-copy-origin.v1");
  for (const k of [
    "operation_id",
    "source_expense_id",
    "destination_expense_id",
  ])
    expenseId(r[k]);
  check(
    r.operation_id === expected.operation_id &&
      r.source_expense_id !== r.destination_expense_id &&
      boundedMinor(r.source_expense_revision) > 0n,
  );
  for (const k of [
    "source_money_sha256",
    "source_fx_sha256",
    "template_fx_sha256",
  ])
    hash(r[k]);
  const m = parseExactExpenseState(r.template_money),
    source = parseExpenseFxFact(r.source_fx),
    template = parseExpenseFxFact(r.template_fx);
  check(
    m.id === r.destination_expense_id &&
      m.trip_id === expected.destination_trip_id &&
      m.created_by_person_id === expected.person_id &&
      m.split_mode === "unallocated" &&
      m.shares.length === 0 &&
      m.payers.length === 0 &&
      m.items.length === 0,
  );
  check(
    source.expense_id === r.source_expense_id &&
      source.trip_id === expected.source_trip_id &&
      template.expense_id === r.destination_expense_id &&
      template.trip_id === expected.destination_trip_id &&
      template.provenance.kind === "legacy_unknown",
  );
  check(
    template.source.currency_code === m.currency_code &&
      template.source.minor_unit === m.currency_minor_unit &&
      source.source.currency_code === m.currency_code &&
      source.rate !== null &&
      template.rate !== null &&
      sameExpenseFxRate(source.rate, m.exchange_rate) &&
      sameExpenseFxRate(template.rate, m.exchange_rate),
  );
  return freeze(structuredClone(r) as ExpenseFxCopyOrigin);
}
/** Data-only recovery. No caller source/session, dispatch or current quote authority is inferred. */
export function parseTripFxCopyOutcome(value: unknown): TripFxCopyOutcome {
  const r = fields(
    value,
    "format operation_id source_trip_id scope receipt origins admission",
  );
  check(
    r.format === "family.trip-fx-copy-outcome.v1" &&
      new TextEncoder().encode(JSON.stringify(r)).length <= 8 * 1024 * 1024,
  );
  const operation = expenseId(r.operation_id),
    sourceTrip = expenseId(r.source_trip_id),
    s = parseExpenseScope(r.scope),
    c = parseTripFxCopyReceipt(r.receipt);
  check(
    s.trip_id === sourceTrip &&
      c.trip_id !== sourceTrip &&
      c.proposed_by_person_id === s.person_id &&
      Array.isArray(r.origins) &&
      r.origins.length === c.financial.origin_count &&
      expenseIdentity(r.admission) ===
        expenseIdentity({ commands: false, native_controls: false }),
  );
  let previous = "";
  const destinations = new Set<string>();
  for (const raw of r.origins) {
    const o = parseExpenseFxCopyOrigin(raw, {
      operation_id: operation,
      source_trip_id: sourceTrip,
      destination_trip_id: c.trip_id,
      person_id: s.person_id,
    });
    check(
      o.source_expense_id > previous &&
        !destinations.has(o.destination_expense_id),
    );
    destinations.add(o.destination_expense_id);
    previous = o.source_expense_id;
  }
  return freeze(structuredClone(r) as TripFxCopyOutcome);
}
