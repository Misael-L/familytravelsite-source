import { expenseId } from "./expenseContract";
import type { ExpenseClientOwner } from "./expenseCommandClient";
import {
  createExpenseSnapshotReader,
  parseExpenseSnapshot,
  type ExpenseSnapshot,
} from "./expenseSnapshot";

export type ExpenseReceiptAssociation = {
  expense_id: string;
  file_id: string;
  attached_at: string;
};
export type ExpenseReceiptSnapshot = Omit<
  ExpenseSnapshot,
  "format" | "counts"
> & {
  format: "family.expense-snapshot.v2";
  counts: ExpenseSnapshot["counts"] & { receipts: number };
  receipts: ExpenseReceiptAssociation[];
};
function requireValue(ok: unknown): asserts ok {
  if (!ok) throw Error("Incomplete or invalid receipt expense snapshot");
}
function record(value: unknown, fields: string): Record<string, unknown> {
  requireValue(value && typeof value === "object" && !Array.isArray(value));
  const r = value as Record<string, unknown>,
    keys = fields.split(" ");
  requireValue(
    Object.keys(r).length === keys.length &&
      keys.every((k) => Object.prototype.hasOwnProperty.call(r, k)),
  );
  return r;
}
function stamp(value: unknown) {
  requireValue(
    typeof value === "string" &&
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(value),
  );
  requireValue(
    +value.slice(0, 4) > 0 &&
      Number.isFinite(Date.parse(value)) &&
      new Date(value).toISOString().slice(0, 19) === value.slice(0, 19),
  );
}
function financialProjection(value: ExpenseReceiptSnapshot): ExpenseSnapshot {
  const { receipts: _associations, ...rest } = value;
  const { receipts: _count, ...counts } = value.counts;
  return { ...rest, format: "family.expense-snapshot.v1", counts };
}
function freeze<T>(value: T): T {
  if (value && typeof value === "object") {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}
/** A complete v2 cohort. The v1 financial projection is validated internally,
 * never accepted as a substitute for receipt evidence or returned on failure. */
export function parseExpenseReceiptSnapshot(
  value: unknown,
): ExpenseReceiptSnapshot {
  requireValue(
    new TextEncoder().encode(JSON.stringify(value)).length <= 8388608,
  );
  const r = record(
    value,
    "format scope trip_revision collection_revision trip_currency_code counts entries receipts complete admission",
  );
  requireValue(
    r.format === "family.expense-snapshot.v2" && r.complete === true,
  );
  const counts = record(
    r.counts,
    "expenses shares payers items item_participants receipts",
  );
  requireValue(
    typeof counts.receipts === "number" &&
      Number.isSafeInteger(counts.receipts) &&
      counts.receipts >= 0 &&
      counts.receipts <= 20000,
  );
  requireValue(
    Array.isArray(r.receipts) && r.receipts.length === counts.receipts,
  );
  const candidate = r as ExpenseReceiptSnapshot;
  const core = parseExpenseSnapshot(financialProjection(candidate));
  requireValue(
    Object.values(core.counts).reduce((n, c) => n + c, 0) + counts.receipts <=
      20000,
  );
  const expenses = new Set(core.entries.map((e) => e.state.id));
  const perExpense = new Map<string, number>();
  let previous = "";
  for (const raw of r.receipts) {
    const link = record(raw, "expense_id file_id attached_at");
    const expense = expenseId(link.expense_id),
      file = expenseId(link.file_id);
    stamp(link.attached_at);
    requireValue(expenses.has(expense));
    const key = expense + ":" + file;
    requireValue(key > previous);
    previous = key;
    const n = (perExpense.get(expense) ?? 0) + 1;
    requireValue(n <= 128);
    perExpense.set(expense, n);
  }
  return freeze(structuredClone(candidate));
}
/** Uses the existing actor/source/session fence. No stale-cache, v1, empty-list
 * or raw-table fallback. Each concurrent request owns its own parsed response. */
export function createExpenseReceiptSnapshotReader(
  port: (trip: string) => Promise<unknown>,
  owner: ExpenseClientOwner,
) {
  const surface = owner.surface;
  requireValue(["web", "native"].includes(surface));
  return async (trip: string): Promise<ExpenseReceiptSnapshot> => {
    requireValue(owner.surface === surface);
    let result: ExpenseReceiptSnapshot | undefined;
    const read = createExpenseSnapshotReader(async (id) => {
      result = parseExpenseReceiptSnapshot(await port(id));
      return financialProjection(result);
    }, owner);
    await read(trip);
    requireValue(owner.surface === surface && result);
    return result;
  };
}
