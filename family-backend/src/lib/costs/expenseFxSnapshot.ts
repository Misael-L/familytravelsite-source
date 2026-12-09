import { expenseIdentity } from "./expenseContract";
import type { ExpenseClientOwner } from "./expenseCommandClient";
import { recordedRate } from "./exactMoney";
import { parseExpenseFxFact, type ExpenseFxFact } from "./expenseFxFact";
import {
  createExpenseReceiptSnapshotReader,
  parseExpenseReceiptSnapshot,
  type ExpenseReceiptSnapshot,
} from "./expenseReceiptSnapshot";
export type ExpenseFxSnapshot = Omit<
  ExpenseReceiptSnapshot,
  "format" | "counts" | "entries"
> & {
  format: "family.expense-snapshot.v3";
  counts: ExpenseReceiptSnapshot["counts"] & { fx_facts: number };
  entries: Array<
    ExpenseReceiptSnapshot["entries"][number] & { fx: ExpenseFxFact }
  >;
};
function requireValue(ok: unknown): asserts ok {
  if (!ok) throw Error("Incomplete or invalid FX expense snapshot");
}
/** Decimal equality never passes through binary floating point. */
export function sameExpenseFxRate(a: string, b: string): boolean {
  const canonical = (value: string) =>
    recordedRate(value)
      .replace(/(\.[0-9]*?)0+$/, "$1")
      .replace(/\.$/, "");
  return canonical(a) === canonical(b);
}
function core(value: ExpenseFxSnapshot): ExpenseReceiptSnapshot {
  const { fx_facts: _fxCount, ...counts } = value.counts;
  return {
    ...value,
    format: "family.expense-snapshot.v2",
    counts,
    entries: value.entries.map(({ fx: _fx, ...entry }) => entry),
  };
}
function freeze<T>(value: T): T {
  if (value && typeof value === "object") {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}
/** Every money row has one matching frozen fact. There is no v1/v2 fallback. */
export function parseExpenseFxSnapshot(value: unknown): ExpenseFxSnapshot {
  requireValue(value && typeof value === "object" && !Array.isArray(value));
  const v = value as ExpenseFxSnapshot;
  requireValue(
    v.format === "family.expense-snapshot.v3" &&
      v.counts &&
      Array.isArray(v.entries),
  );
  requireValue(
    Object.keys(v.counts).sort().join(",") ===
      "expenses,fx_facts,item_participants,items,payers,receipts,shares",
  );
  requireValue(
    Number.isSafeInteger(v.counts.fx_facts) &&
      v.counts.fx_facts === v.counts.expenses &&
      v.counts.fx_facts >= 0,
  );
  requireValue(new TextEncoder().encode(JSON.stringify(v)).length <= 8388608);
  const base = parseExpenseReceiptSnapshot(core(v));
  requireValue(Object.values(v.counts).reduce((n, c) => n + c, 0) <= 20000);
  v.entries.forEach((e, index) => {
    requireValue(Object.keys(e).sort().join(",") === "created_at,fx,state");
    const f = parseExpenseFxFact(e.fx),
      state = base.entries[index].state;
    requireValue(f.expense_id === state.id && f.trip_id === base.scope.trip_id);
    requireValue(
      f.source.currency_code === state.currency_code &&
        f.source.minor_unit === state.currency_minor_unit,
    );
    requireValue(
      f.rate !== null && sameExpenseFxRate(f.rate, state.exchange_rate),
    );
  });
  // The base parser checks exact top-level keys after projection; extra fields
  // survive core() and are refused there rather than silently discarded.
  requireValue(expenseIdentity(base.scope) === expenseIdentity(v.scope));
  return freeze(structuredClone(v));
}
export function createExpenseFxSnapshotReader(
  port: (trip: string) => Promise<unknown>,
  owner: ExpenseClientOwner,
) {
  return async (trip: string): Promise<ExpenseFxSnapshot> => {
    let result: ExpenseFxSnapshot | undefined;
    const read = createExpenseReceiptSnapshotReader(async (id) => {
      result = parseExpenseFxSnapshot(await port(id));
      return core(result);
    }, owner);
    await read(trip);
    requireValue(result);
    return result;
  };
}
