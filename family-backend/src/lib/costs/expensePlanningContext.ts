import {
  expenseId,
  expenseIdentity,
  parseExpenseContext,
  parseExpenseScope,
  type ExpenseContext,
} from "./expenseContract";
import {
  parseExpensePlanningDesired,
  parseExpensePlanningState,
  type ExpensePlanningDesired,
  type ExpensePlanningState,
} from "./expensePlanning";
import type { ExpenseClientOwner } from "./expenseCommandClient";
export type ExpensePlanningContext = {
  format: "family.expense-planning-context.v1";
  money: ExpenseContext & { state: NonNullable<ExpenseContext["state"]> };
  planning: ExpensePlanningState;
  desired: ExpensePlanningDesired;
  observation: {
    expense_collection_revision: string;
    expense_row_sha256: string;
    fx_sha256: string;
    receipts_sha256: string;
    planning_sha256: string;
  };
  admission: { commands: false; native_controls: false };
};
export type ExpensePlanningQuery = {
  trip_id: string;
  expense_id: string;
  desired: ExpensePlanningDesired;
};
/** Retained preparation only. It is not a command, queue entry or permission to save. */
export type ExpensePlanningDraft = {
  format: "family.expense-planning-draft.v1";
  source_url: string;
  operation_id: string;
  publication: "direct" | "propose";
  context: ExpensePlanningContext;
};
function check(v: unknown): asserts v {
  if (!v) throw Error("Invalid observed expense planning context");
}
function fields(value: unknown, keys: string): Record<string, unknown> {
  check(value && typeof value === "object" && !Array.isArray(value));
  const row = value as Record<string, unknown>,
    names = keys.split(" ");
  check(
    Object.keys(row).length === names.length &&
      names.every((k) => Object.prototype.hasOwnProperty.call(row, k)),
  );
  return row;
}
function freeze<T>(value: T): T {
  if (value && typeof value === "object") {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}
const same = (a: unknown, b: unknown) =>
  expenseIdentity(a) === expenseIdentity(b);
function origin(v: unknown) {
  check(typeof v === "string" && v.length <= 2048);
  const u = new URL(v);
  check(
    ["https:", "http:"].includes(u.protocol) &&
      !u.username &&
      !u.password &&
      !u.search &&
      !u.hash &&
      u.pathname === "/",
  );
  return u.origin;
}
export function parseExpensePlanningContext(
  value: unknown,
): ExpensePlanningContext {
  const c = fields(
    value,
    "format money planning desired observation admission",
  );
  check(
    c.format === "family.expense-planning-context.v1" &&
      new TextEncoder().encode(JSON.stringify(c)).length <= 524288,
  );
  const money = parseExpenseContext(c.money),
    planning = parseExpensePlanningState(c.planning);
  parseExpensePlanningDesired(c.desired);
  check(
    money.state !== null &&
      planning.expense_id === money.expense_id &&
      money.targets.currency_code === money.state.currency_code &&
      money.targets.reservation_id === money.state.reservation_id &&
      money.observation.currency_minor_unit ===
        money.state.currency_minor_unit &&
      same(money.admission, { dispatch: false, native_controls: false }),
  );
  const o = fields(
    c.observation,
    "expense_collection_revision expense_row_sha256 fx_sha256 receipts_sha256 planning_sha256",
  );
  check(
    typeof o.expense_collection_revision === "string" &&
      /^(0|[1-9][0-9]*)$/.test(o.expense_collection_revision) &&
      o.expense_collection_revision.length <= 19 &&
      BigInt(o.expense_collection_revision) <= 9223372036854775807n,
  );
  for (const k of [
    "expense_row_sha256",
    "fx_sha256",
    "receipts_sha256",
    "planning_sha256",
  ])
    check(typeof o[k] === "string" && /^[a-f0-9]{64}$/.test(o[k]));
  check(
    same(fields(c.admission, "commands native_controls"), {
      commands: false,
      native_controls: false,
    }),
  );
  return freeze(structuredClone(c) as ExpensePlanningContext);
}
export function parseExpensePlanningDraft(
  value: unknown,
): ExpensePlanningDraft {
  const d = fields(value, "format source_url operation_id publication context");
  check(d.format === "family.expense-planning-draft.v1");
  origin(d.source_url);
  const op = expenseId(d.operation_id),
    c = parseExpensePlanningContext(d.context);
  check(
    (d.publication === "direct" || d.publication === "propose") &&
      c.money.authority[d.publication] &&
      op !== c.money.expense_id,
  );
  return freeze(structuredClone(d) as ExpensePlanningDraft);
}
/** A new read never rebases an existing preparation or upgrades its admission. */
export function assertExpensePlanningDraftCurrent(
  draft: ExpensePlanningDraft,
  current: ExpensePlanningContext,
) {
  check(
    same(
      parseExpensePlanningDraft(draft).context,
      parseExpensePlanningContext(current),
    ),
  );
}
/** The supplied port must be an independently authenticated read transport.
 * Input is owned before I/O; source, surface, account, Trip and sign-in are fenced
 * before and after every asynchronous result, including errors. No raw fallback. */
export function createExpensePlanningContextReader(
  port: (query: ExpensePlanningQuery) => Promise<unknown>,
  owner: ExpenseClientOwner,
) {
  const surface = owner.surface;
  check(surface === "web" || surface === "native");
  return async (
    query: ExpensePlanningQuery,
  ): Promise<ExpensePlanningContext> => {
    const q = fields(query, "trip_id expense_id desired");
    expenseId(q.trip_id);
    expenseId(q.expense_id);
    parseExpensePlanningDesired(q.desired);
    const input = structuredClone(query);
    owner.assertCurrent();
    const source = origin(owner.source()),
      scope = parseExpenseScope(owner.scope(input.trip_id));
    check(scope.trip_id === input.trip_id);
    const fence = () => {
      owner.assertCurrent();
      check(
        owner.surface === surface &&
          source === origin(owner.source()) &&
          same(scope, parseExpenseScope(owner.scope(input.trip_id))),
      );
    };
    let raw: unknown;
    try {
      fence();
      raw = await port(structuredClone(input));
    } finally {
      fence();
    }
    const c = parseExpensePlanningContext(raw);
    check(
      same(c.money.scope, scope) &&
        c.money.expense_id === input.expense_id &&
        same(c.desired, input.desired),
    );
    fence();
    return c;
  };
}
