import {
  boundedMinor,
  currencyUnit,
  decimalToMinor,
  recordedRate,
} from "./exactMoney";
import {
  expenseId,
  expenseIdentity,
  parseExpenseScope,
} from "./expenseContract";
import { calculateExpenseFxMinor } from "./expenseFxFact";
import {
  sameExpenseFxRate,
  parseExpenseFxSnapshot,
  createExpenseFxSnapshotReader,
  type ExpenseFxSnapshot,
} from "./expenseFxSnapshot";
import {
  calculateExpenseSettlementBasis,
  calculateSettlementTransfers,
} from "./exactSettlement";
import type { ExpenseClientOwner } from "./expenseCommandClient";

type Currency = Readonly<{ currency_code: string; minor_unit: number }>;
type Provenance =
  | { kind: "identity" }
  | { kind: "manual"; effective_at: string | null }
  | {
      kind: "provider";
      quote_id: string;
      provider_key: string;
      provider_reference: string | null;
      quoted_at: string;
      observed_at: string;
      payload_sha256: string;
    };
type FxBase = {
  rate: string;
  direction: "target_per_source";
  target: Currency;
  provenance: Provenance;
  recorded_at: string;
  recorded_by_person_id: string;
};
export type ExactPaymentState = Readonly<
  {
    format: "family.payment-state.v1";
    id: string;
    trip_id: string;
    revision: string;
    from_person_id: string;
    to_person_id: string;
    settled_on: string | null;
    note: string | null;
    created_at: string;
    created_by_person_id: string | null;
  } & (
    | {
        source: {
          currency_code: string | null;
          minor_unit: null;
          amount: string;
          amount_minor: null;
        };
        fx: {
          rate: string;
          direction: null;
          target: null;
          provenance: { kind: "legacy_unknown" };
          recorded_at: null;
          recorded_by_person_id: null;
        };
      }
    | {
        source: {
          currency_code: string;
          minor_unit: number;
          amount: string;
          amount_minor: string;
        };
        fx: FxBase;
      }
  )
>;
export type SettlementSnapshot = Readonly<{
  format: "family.settlement-snapshot.v1";
  scope: ExpenseFxSnapshot["scope"];
  trip_revision: number;
  payment_collection_revision: string;
  currency: Currency | null;
  expenses: ExpenseFxSnapshot;
  payment_count: number;
  payments: readonly ExactPaymentState[];
  complete: true;
  admission: { commands: false; native_controls: false };
}>;
function check(
  ok: unknown,
  message = "Incomplete or invalid exact settlement cohort",
): asserts ok {
  if (!ok) throw Error(message);
}
function record(value: unknown, keys: string): Record<string, unknown> {
  check(value && typeof value === "object" && !Array.isArray(value));
  const r = value as Record<string, unknown>;
  check(Object.keys(r).sort().join(",") === keys.split(" ").sort().join(","));
  return r;
}
function string(
  value: unknown,
  bytes: number,
  nonempty = false,
): asserts value is string {
  check(
    typeof value === "string" &&
      new TextEncoder().encode(value).length <= bytes &&
      (!nonempty || value.trim().length > 0),
  );
}
function stamp(value: unknown) {
  check(
    typeof value === "string" &&
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(value) &&
      +value.slice(0, 4) > 0,
  );
  const time = Date.parse(value);
  check(
    Number.isFinite(time) &&
      new Date(time).toISOString().slice(0, 19) === value.slice(0, 19),
  );
}
function day(value: unknown) {
  if (value === null) return;
  check(
    typeof value === "string" &&
      /^\d{4}-\d{2}-\d{2}$/.test(value) &&
      +value.slice(0, 4) > 0,
  );
  const time = Date.parse(value + "T00:00:00Z");
  check(
    Number.isFinite(time) &&
      new Date(time).toISOString().slice(0, 10) === value,
  );
}
function code(value: unknown) {
  check(typeof value === "string" && /^[A-Z]{3}$/.test(value));
}
function currency(value: unknown): Currency {
  const r = record(value, "currency_code minor_unit");
  code(r.currency_code);
  currencyUnit(r.minor_unit);
  return r as Currency;
}
function freeze<T>(value: T): T {
  if (value && typeof value === "object") {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}
/** Legacy values remain observed decimal strings; neither precision nor target is inferred. */
export function parseExactPaymentState(value: unknown): ExactPaymentState {
  const r = record(
    value,
    "format id trip_id revision from_person_id to_person_id source fx settled_on note created_at created_by_person_id",
  );
  check(r.format === "family.payment-state.v1");
  for (const key of ["id", "trip_id", "from_person_id", "to_person_id"])
    expenseId(r[key]);
  check(r.from_person_id !== r.to_person_id && boundedMinor(r.revision) > 0n);
  stamp(r.created_at);
  day(r.settled_on);
  if (r.note !== null) string(r.note, 20000);
  if (r.created_by_person_id !== null) expenseId(r.created_by_person_id);
  const s = record(r.source, "currency_code minor_unit amount amount_minor"),
    f = record(
      r.fx,
      "rate direction target provenance recorded_at recorded_by_person_id",
    );
  string(s.amount, 64, true);
  check(
    /^(0|[1-9][0-9]*)(\.[0-9]+)?$/.test(s.amount) && /[1-9]/.test(s.amount),
  );
  check(
    f.provenance &&
      typeof f.provenance === "object" &&
      !Array.isArray(f.provenance),
  );
  const p = f.provenance as Record<string, unknown>;
  if (p.kind === "legacy_unknown") {
    record(p, "kind");
    if (s.currency_code !== null) code(s.currency_code);
    check(
      s.minor_unit === null &&
        s.amount_minor === null &&
        f.direction === null &&
        f.target === null &&
        f.recorded_at === null &&
        f.recorded_by_person_id === null,
    );
    string(f.rate, 128, true);
  } else {
    code(s.currency_code);
    currencyUnit(s.minor_unit);
    check(
      boundedMinor(s.amount_minor) > 0n &&
        decimalToMinor(s.amount, s.minor_unit) === boundedMinor(s.amount_minor),
    );
    recordedRate(f.rate);
    check(f.direction === "target_per_source");
    const target = currency(f.target);
    stamp(f.recorded_at);
    expenseId(f.recorded_by_person_id);
    if (p.kind === "identity") {
      record(p, "kind");
      check(
        s.currency_code === target.currency_code &&
          s.minor_unit === target.minor_unit &&
          sameExpenseFxRate(f.rate as string, "1"),
      );
    } else if (p.kind === "manual") {
      record(p, "kind effective_at");
      check(s.currency_code !== target.currency_code);
      if (p.effective_at !== null) stamp(p.effective_at);
    } else if (p.kind === "provider") {
      record(
        p,
        "kind quote_id provider_key provider_reference quoted_at observed_at payload_sha256",
      );
      check(s.currency_code !== target.currency_code);
      expenseId(p.quote_id);
      string(p.provider_key, 128, true);
      check(p.provider_key.trim() === p.provider_key);
      if (p.provider_reference !== null)
        string(p.provider_reference, 512, true);
      stamp(p.quoted_at);
      stamp(p.observed_at);
      check(
        typeof p.payload_sha256 === "string" &&
          /^[a-f0-9]{64}$/.test(p.payload_sha256),
      );
    } else check(false);
  }
  return freeze(structuredClone(r) as ExactPaymentState);
}
/** One server-locked cohort, not a combination of independently fetched ledgers. */
export function parseSettlementSnapshot(value: unknown): SettlementSnapshot {
  check(new TextEncoder().encode(JSON.stringify(value)).length <= 8388608);
  const r = record(
    value,
    "format scope trip_revision payment_collection_revision currency expenses payment_count payments complete admission",
  );
  check(r.format === "family.settlement-snapshot.v1" && r.complete === true);
  const scope = parseExpenseScope(r.scope),
    expenses = parseExpenseFxSnapshot(r.expenses);
  check(
    expenseIdentity(scope) === expenseIdentity(expenses.scope) &&
      r.trip_revision === expenses.trip_revision,
  );
  check(boundedMinor(r.payment_collection_revision) >= 0n);
  if (r.currency !== null)
    check(currency(r.currency).currency_code === expenses.trip_currency_code);
  check(
    typeof r.payment_count === "number" &&
      Number.isSafeInteger(r.payment_count) &&
      r.payment_count >= 0 &&
      r.payment_count <= 10000,
  );
  check(
    Array.isArray(r.payments) &&
      r.payments.length === r.payment_count &&
      Object.values(expenses.counts).reduce((sum, n) => sum + n, 0) +
        r.payment_count <=
        20000,
  );
  const admission = record(r.admission, "commands native_controls");
  check(admission.commands === false && admission.native_controls === false);
  let previous = "";
  for (const row of r.payments) {
    const p = parseExactPaymentState(row);
    check(p.trip_id === scope.trip_id && p.id > previous);
    previous = p.id;
  }
  return freeze(structuredClone(r) as SettlementSnapshot);
}
/** Uses the existing owned expense read barrier to fence source, Auth, Trip and surface. */
export function createSettlementSnapshotReader(
  port: (trip: string) => Promise<unknown>,
  owner: ExpenseClientOwner,
) {
  return async (trip: string): Promise<SettlementSnapshot> => {
    let result: SettlementSnapshot | undefined;
    const read = createExpenseFxSnapshotReader(async (id) => {
      result = parseSettlementSnapshot(await port(id));
      return result.expenses;
    }, owner);
    await read(trip);
    check(result);
    return result;
  };
}
/** Exact payment effects are netted only after both complete ledgers are qualified. */
export function calculateSettlementSnapshot(value: unknown) {
  const s = parseSettlementSnapshot(value);
  const metadata = {
    format: "family.settlement-summary.v1" as const,
    scope: s.scope,
    trip_revision: s.trip_revision,
    expense_collection_revision: s.expenses.collection_revision,
    payment_collection_revision: s.payment_collection_revision,
    currency: s.currency,
    includes_payments: true as const,
  };
  const reasons: {
    kind: "currency" | "expense" | "payment";
    id: string | null;
    reason: string;
  }[] = [];
  if (s.currency === null)
    return freeze({
      ...metadata,
      status: "unavailable" as const,
      reasons: [
        {
          kind: "currency" as const,
          id: null,
          reason: "unknown_target_currency",
        },
      ],
      money: null,
    });
  const basis = calculateExpenseSettlementBasis(s.expenses, s.currency),
    balances = new Map<string, bigint>();
  if (basis.status === "unavailable")
    reasons.push(
      ...basis.reasons.map((r) => ({
        kind: "expense" as const,
        id: r.expense_id,
        reason: r.reason,
      })),
    );
  else
    for (const p of basis.money.balances)
      balances.set(p.person_id, boundedMinor(p.amount_minor));
  let paid = 0n;
  for (const p of s.payments) {
    if (
      p.fx.provenance.kind === "legacy_unknown" ||
      p.fx.target === null ||
      p.source.minor_unit === null ||
      p.source.amount_minor === null ||
      p.source.currency_code === null
    ) {
      reasons.push({ kind: "payment", id: p.id, reason: "unknown_fx" });
      continue;
    }
    if (expenseIdentity(p.fx.target) !== expenseIdentity(s.currency)) {
      reasons.push({
        kind: "payment",
        id: p.id,
        reason: "different_frozen_target",
      });
      continue;
    }
    const amount = boundedMinor(
      calculateExpenseFxMinor(
        p.source.amount_minor,
        {
          currency_code: p.source.currency_code,
          minor_unit: p.source.minor_unit,
        },
        p.fx.target,
        p.fx.rate,
      ).amount_minor,
    );
    paid += amount;
    balances.set(
      p.from_person_id,
      (balances.get(p.from_person_id) ?? 0n) + amount,
    );
    balances.set(p.to_person_id, (balances.get(p.to_person_id) ?? 0n) - amount);
  }
  if (reasons.length || basis.status !== "known")
    return freeze({
      ...metadata,
      status: "unavailable" as const,
      reasons,
      money: null,
    });
  const exact = (n: bigint) => {
    const result = n.toString();
    boundedMinor(result);
    return result;
  };
  const current = [...balances]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([person_id, n]) => ({ person_id, amount_minor: exact(n) }));
  return freeze({
    ...metadata,
    status: "known" as const,
    reasons: [],
    money: {
      ...basis.money,
      payments_minor: exact(paid),
      balances: current,
      flows: calculateSettlementTransfers(current),
    },
  });
}
