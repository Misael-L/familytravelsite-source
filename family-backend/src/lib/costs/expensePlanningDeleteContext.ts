import {
  expenseId,
  expenseIdentity,
  parseExpenseScope,
} from "./expenseContract";
import {
  parseExpenseFxDeleteContext,
  parseExpenseFxDeleteOriginal,
  type ExpenseFxDeleteContext,
  type ExpenseFxDeleteOriginal,
} from "./expenseFxDelete";
import {
  parseExpensePlanningState,
  type ExpensePlanningState,
} from "./expensePlanning";
import type { ExpenseClientOwner } from "./expenseCommandClient";

export type ExpensePlanningDeleteContext = Omit<
  ExpenseFxDeleteContext,
  "format" | "observation"
> & {
  format: "family.expense-fx-delete-context.v2";
  planning: ExpensePlanningState;
  planning_provenance: {
    updated_by_person_id: string | null;
    updated_at: string;
  } | null;
  observation: ExpenseFxDeleteContext["observation"] & {
    expense_collection_revision: string;
    expense_row_sha256: string;
    planning_sha256: string;
    planning_row_sha256: string;
  };
};
/** Preparation only: v2 execution, review, journals and export must be qualified separately. */
export type ExpensePlanningDeleteOriginal = Omit<
  ExpenseFxDeleteOriginal,
  "format" | "command"
> & {
  format: "family.expense-fx-delete-intent.v2";
  command: Omit<ExpenseFxDeleteOriginal["command"], "format" | "context"> & {
    format: "family.expense-fx-delete.v2";
    context: ExpensePlanningDeleteContext;
  };
};
export type ExpensePlanningDeleteQuery = {
  trip_id: string;
  expense_id: string;
};
function check(v: unknown): asserts v {
  if (!v) throw Error("Invalid planning-aware removal observation or original");
}
function fields(v: unknown, keys: string) {
  check(v && typeof v === "object" && !Array.isArray(v));
  const row = v as Record<string, unknown>;
  check(Object.keys(row).sort().join(",") === keys.split(" ").sort().join(","));
  return row;
}
const same = (a: unknown, b: unknown) =>
  expenseIdentity(a) === expenseIdentity(b);
function freeze<T>(v: T): T {
  if (v && typeof v === "object") {
    Object.values(v).forEach(freeze);
    Object.freeze(v);
  }
  return v;
}
function origin(v: unknown) {
  check(typeof v === "string" && v.length <= 2048);
  const u = new URL(v);
  check(
    ["http:", "https:"].includes(u.protocol) &&
      !u.username &&
      !u.password &&
      !u.search &&
      !u.hash &&
      u.pathname === "/",
  );
  return u.origin;
}
function legacy(c: ExpensePlanningDeleteContext): ExpenseFxDeleteContext {
  const {
    planning: _planning,
    planning_provenance: _provenance,
    observation,
    ...base
  } = c;
  return {
    ...base,
    format: "family.expense-fx-delete-context.v1",
    observation: {
      fx_sha256: observation.fx_sha256,
      receipts_sha256: observation.receipts_sha256,
    },
  };
}
export function parseExpensePlanningDeleteContext(
  value: unknown,
): ExpensePlanningDeleteContext {
  const c = fields(
    value,
    "format money fx_state receipts planning planning_provenance observation admission",
  );
  check(
    c.format === "family.expense-fx-delete-context.v2" &&
      new TextEncoder().encode(JSON.stringify(c)).length <= 524288,
  );
  const o = fields(
    c.observation,
    "fx_sha256 receipts_sha256 expense_collection_revision expense_row_sha256 planning_sha256 planning_row_sha256",
  );
  const base = parseExpenseFxDeleteContext(
    legacy(c as ExpensePlanningDeleteContext),
  );
  const planning = parseExpensePlanningState(c.planning);
  check(planning.expense_id === base.money.expense_id);
  if (planning.planning_revision === "0") check(c.planning_provenance === null);
  else {
    const provenance = fields(
      c.planning_provenance,
      "updated_by_person_id updated_at",
    );
    if (provenance.updated_by_person_id !== null)
      expenseId(provenance.updated_by_person_id);
    const time = provenance.updated_at;
    check(
      typeof time === "string" &&
        /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(time) &&
        +time.slice(0, 4) > 0 &&
        Number.isFinite(Date.parse(time)) &&
        new Date(time).toISOString().slice(0, 19) === time.slice(0, 19),
    );
  }
  check(
    typeof o.expense_collection_revision === "string" &&
      /^(0|[1-9][0-9]*)$/.test(o.expense_collection_revision) &&
      o.expense_collection_revision.length <= 19 &&
      BigInt(o.expense_collection_revision) <= 9223372036854775807n,
  );
  for (const k of [
    "expense_row_sha256",
    "planning_sha256",
    "planning_row_sha256",
  ])
    check(typeof o[k] === "string" && /^[a-f0-9]{64}$/.test(o[k]));
  return freeze(structuredClone(c) as ExpensePlanningDeleteContext);
}
export function parseExpensePlanningDeleteOriginal(
  value: unknown,
): ExpensePlanningDeleteOriginal {
  const p = fields(value, "format source_url command");
  check(p.format === "family.expense-fx-delete-intent.v2");
  origin(p.source_url);
  const command = fields(
    p.command,
    "format operation_id expense_id scope action publication context",
  );
  check(command.format === "family.expense-fx-delete.v2");
  const c = parseExpensePlanningDeleteContext(command.context);
  // Reuse every qualified money/FX/receipt binding, authority and source check.
  // This conversion is validation only; the returned original retains v2 bytes.
  parseExpenseFxDeleteOriginal({
    ...p,
    format: "family.expense-fx-delete-intent.v1",
    command: {
      ...command,
      format: "family.expense-fx-delete.v1",
      context: legacy(c),
    },
  });
  return freeze(structuredClone(p) as ExpensePlanningDeleteOriginal);
}
export function prepareExpensePlanningDeleteOriginal(input: {
  source_url: string;
  operation_id: string;
  publication: "direct" | "propose";
  context: ExpensePlanningDeleteContext;
}): ExpensePlanningDeleteOriginal {
  const c = parseExpensePlanningDeleteContext(input.context);
  return parseExpensePlanningDeleteOriginal({
    format: "family.expense-fx-delete-intent.v2",
    source_url: input.source_url,
    command: {
      format: "family.expense-fx-delete.v2",
      operation_id: input.operation_id,
      expense_id: c.money.expense_id,
      scope: c.money.scope,
      publication: input.publication,
      action: "delete",
      context: c,
    },
  });
}
export function assertExpensePlanningDeleteOriginalCurrent(
  original: ExpensePlanningDeleteOriginal,
  current: ExpensePlanningDeleteContext,
) {
  check(
    same(
      parseExpensePlanningDeleteOriginal(original).command.context,
      parseExpensePlanningDeleteContext(current),
    ),
  );
}
/** Read-only transport; the owner, source, surface, scope and selected expense
 * are fenced before and after I/O, including failures. No raw-table fallback. */
export function createExpensePlanningDeleteContextReader(
  port: (query: ExpensePlanningDeleteQuery) => Promise<unknown>,
  owner: ExpenseClientOwner,
) {
  const surface = owner.surface;
  check(surface === "web" || surface === "native");
  return async (
    query: ExpensePlanningDeleteQuery,
  ): Promise<ExpensePlanningDeleteContext> => {
    const q = fields(query, "trip_id expense_id");
    const input = {
      trip_id: expenseId(q.trip_id),
      expense_id: expenseId(q.expense_id),
    };
    owner.assertCurrent();
    const source = origin(owner.source()),
      scope = parseExpenseScope(owner.scope(input.trip_id));
    check(scope.trip_id === input.trip_id);
    const fence = () => {
      owner.assertCurrent();
      check(
        owner.surface === surface &&
          origin(owner.source()) === source &&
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
    const c = parseExpensePlanningDeleteContext(raw);
    check(
      same(c.money.scope, scope) && c.money.expense_id === input.expense_id,
    );
    fence();
    return c;
  };
}
