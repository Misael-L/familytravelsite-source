import {
  expenseId,
  expenseIdentity,
  parseExpenseScope,
  type ExpenseScope,
} from "./expenseContract";
import {
  parseExpenseFxCommand,
  type ExpenseFxCommand,
} from "./expenseFxCommand";
import {
  parseExpenseFxDeleteCommand,
  type ExpenseFxDeleteCommand,
} from "./expenseFxDelete";
import type { ExpenseClientOwner } from "./expenseCommandClient";
export type ExpenseFxAuthorQuery = { trip_id: string; proposal_id: string };
export type ExpenseFxAuthorCommand = {
  format: "family.expense-fx-author-command.v1";
  current_scope: ExpenseScope;
  proposal_id: string;
  command_sha256: string;
  command: ExpenseFxCommand | ExpenseFxDeleteCommand;
};
function check(v: unknown): asserts v {
  if (!v) throw Error("Own expense command is invalid or changed");
}
function fields(v: unknown, names: string) {
  check(v && typeof v === "object" && !Array.isArray(v));
  const r = v as Record<string, unknown>;
  check(Object.keys(r).sort().join(",") === names.split(" ").sort().join(","));
  return r;
}
function frozen<T>(v: T): T {
  if (v && typeof v === "object") {
    Object.values(v).forEach(frozen);
    Object.freeze(v);
  }
  return v;
}
export function parseExpenseFxAuthorQuery(v: unknown): ExpenseFxAuthorQuery {
  const q = fields(v, "trip_id proposal_id");
  expenseId(q.trip_id);
  expenseId(q.proposal_id);
  return frozen(structuredClone(q) as ExpenseFxAuthorQuery);
}
export function parseExpenseFxAuthorCommand(
  v: unknown,
): ExpenseFxAuthorCommand {
  check(new TextEncoder().encode(JSON.stringify(v)).length <= 266240);
  const r = fields(
    v,
    "format current_scope proposal_id command_sha256 command",
  );
  check(r.format === "family.expense-fx-author-command.v1");
  const scope = parseExpenseScope(r.current_scope);
  expenseId(r.proposal_id);
  check(
    typeof r.command_sha256 === "string" &&
      /^[a-f0-9]{64}$/.test(r.command_sha256),
  );
  const raw = r.command as { format?: unknown } | null;
  const command =
    raw?.format === "family.expense-fx-command.v1"
      ? parseExpenseFxCommand(raw)
      : parseExpenseFxDeleteCommand(raw);
  check(
    command.publication === "propose" && r.proposal_id !== command.operation_id,
  );
  const { session_id: _old, ...old } = command.scope,
    { session_id: _current, ...current } = scope;
  check(expenseIdentity(old) === expenseIdentity(current));
  return frozen({
    format: r.format,
    current_scope: scope,
    proposal_id: r.proposal_id as string,
    command_sha256: r.command_sha256 as string,
    command,
  });
}
/** Reads exactly one author command. This client has no submit, retry or withdrawal port. */
export function createExpenseFxAuthorReader(
  port: (q: ExpenseFxAuthorQuery) => Promise<unknown>,
  owner: ExpenseClientOwner,
) {
  return async (
    query: ExpenseFxAuthorQuery,
    expectedSha256: string,
  ): Promise<ExpenseFxAuthorCommand> => {
    const q = parseExpenseFxAuthorQuery(query);
    check(/^[a-f0-9]{64}$/.test(expectedSha256));
    owner.assertCurrent();
    const opening = parseExpenseScope(owner.scope(q.trip_id)),
      source = owner.source(),
      surface = owner.surface;
    check(opening.trip_id === q.trip_id && ["web", "native"].includes(surface));
    const fence = () => {
      owner.assertCurrent();
      check(
        source === owner.source() &&
          surface === owner.surface &&
          expenseIdentity(opening) === expenseIdentity(owner.scope(q.trip_id)),
      );
    };
    let raw: unknown;
    try {
      fence();
      raw = await port(q);
    } finally {
      fence();
    }
    const result = parseExpenseFxAuthorCommand(raw);
    check(
      expenseIdentity(result.current_scope) === expenseIdentity(opening) &&
        result.proposal_id === q.proposal_id &&
        result.command_sha256 === expectedSha256,
    );
    fence();
    return result;
  };
}

export type ExpenseFxAuthorCursor = {
  recorded_at: string;
  proposal_id: string;
};
export type ExpenseFxAuthorHistoryQuery = {
  trip_id: string;
  limit: number;
  before: ExpenseFxAuthorCursor | null;
};
export type ExpenseFxAuthorHistoryRow = ExpenseFxAuthorCursor & {
  expense_id: string;
  action: "create" | "replace" | "delete";
  command_sha256: string;
  resolution: null | "approved" | "rejected" | "withdrawn";
};
export type ExpenseFxAuthorHistory = {
  format: "family.expense-fx-author-history.v1";
  current_scope: ExpenseScope;
  items: ExpenseFxAuthorHistoryRow[];
  has_more: boolean;
  next_cursor: ExpenseFxAuthorCursor | null;
};
function cursor(v: unknown): ExpenseFxAuthorCursor {
  const r = fields(v, "recorded_at proposal_id");
  expenseId(r.proposal_id);
  check(
    typeof r.recorded_at === "string" &&
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(r.recorded_at),
  );
  check(
    Number.isFinite(Date.parse(r.recorded_at)) &&
      new Date(r.recorded_at).toISOString().slice(0, 19) ===
        r.recorded_at.slice(0, 19),
  );
  return { recorded_at: r.recorded_at, proposal_id: r.proposal_id as string };
}
const older = (a: ExpenseFxAuthorCursor, b: ExpenseFxAuthorCursor) =>
  a.recorded_at < b.recorded_at ||
  (a.recorded_at === b.recorded_at && a.proposal_id < b.proposal_id);
export function parseExpenseFxAuthorHistoryQuery(
  v: unknown,
): ExpenseFxAuthorHistoryQuery {
  const q = fields(v, "trip_id limit before");
  expenseId(q.trip_id);
  check(
    typeof q.limit === "number" &&
      Number.isInteger(q.limit) &&
      q.limit >= 1 &&
      q.limit <= 100,
  );
  return frozen({
    trip_id: q.trip_id as string,
    limit: q.limit,
    before: q.before === null ? null : cursor(q.before),
  });
}
export function parseExpenseFxAuthorHistory(
  v: unknown,
): ExpenseFxAuthorHistory {
  check(new TextEncoder().encode(JSON.stringify(v)).length <= 131072);
  const r = fields(v, "format current_scope items has_more next_cursor");
  check(r.format === "family.expense-fx-author-history.v1");
  const scope = parseExpenseScope(r.current_scope);
  check(
    Array.isArray(r.items) &&
      r.items.length <= 100 &&
      typeof r.has_more === "boolean",
  );
  const items = r.items.map((v) => {
    const row = fields(
        v,
        "recorded_at proposal_id expense_id action command_sha256 resolution",
      ),
      key = cursor({
        recorded_at: row.recorded_at,
        proposal_id: row.proposal_id,
      });
    expenseId(row.expense_id);
    check(
      ["create", "replace", "delete"].includes(row.action as string) &&
        typeof row.command_sha256 === "string" &&
        /^[a-f0-9]{64}$/.test(row.command_sha256) &&
        (row.resolution === null ||
          ["approved", "rejected", "withdrawn"].includes(
            row.resolution as string,
          )),
    );
    return {
      ...key,
      expense_id: row.expense_id as string,
      action: row.action as ExpenseFxAuthorHistoryRow["action"],
      command_sha256: row.command_sha256,
      resolution: row.resolution as ExpenseFxAuthorHistoryRow["resolution"],
    };
  });
  const seen = new Set<string>();
  for (let i = 0; i < items.length; i++) {
    check(
      !seen.has(items[i].proposal_id) && (!i || older(items[i], items[i - 1])),
    );
    seen.add(items[i].proposal_id);
  }
  const next = r.next_cursor === null ? null : cursor(r.next_cursor);
  check(
    r.has_more === !!next &&
      (!next ||
        (items.length > 0 &&
          expenseIdentity(next) ===
            expenseIdentity({
              recorded_at: items[items.length - 1].recorded_at,
              proposal_id: items[items.length - 1].proposal_id,
            }))),
  );
  return frozen({
    format: r.format,
    current_scope: scope,
    items,
    has_more: r.has_more,
    next_cursor: next,
  });
}
export function createExpenseFxAuthorHistoryReader(
  port: (q: ExpenseFxAuthorHistoryQuery) => Promise<unknown>,
  owner: ExpenseClientOwner,
) {
  return async (
    query: ExpenseFxAuthorHistoryQuery,
  ): Promise<ExpenseFxAuthorHistory> => {
    const q = parseExpenseFxAuthorHistoryQuery(query);
    owner.assertCurrent();
    const scope = parseExpenseScope(owner.scope(q.trip_id)),
      source = owner.source(),
      surface = owner.surface;
    check(scope.trip_id === q.trip_id && ["web", "native"].includes(surface));
    const fence = () => {
      owner.assertCurrent();
      check(
        source === owner.source() &&
          surface === owner.surface &&
          expenseIdentity(scope) === expenseIdentity(owner.scope(q.trip_id)),
      );
    };
    let raw: unknown;
    try {
      fence();
      raw = await port(q);
    } finally {
      fence();
    }
    const page = parseExpenseFxAuthorHistory(raw);
    check(
      expenseIdentity(page.current_scope) === expenseIdentity(scope) &&
        page.items.length <= q.limit &&
        (!q.before || page.items.every((r) => older(r, q.before!))),
    );
    fence();
    return page;
  };
}
