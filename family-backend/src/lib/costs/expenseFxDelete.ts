import { boundedMinor } from "./exactMoney";
import {
  expenseId,
  expenseIdentity,
  parseExpenseContext,
  parseExpenseBusinessContext,
  type ExpenseBusinessContext,
  parseExpenseScope,
  type ExpenseContext,
  type ExpenseScope,
} from "./expenseContract";
import { parseExpenseFxFact, type ExpenseFxFact } from "./expenseFxFact";
import { sameExpenseFxRate } from "./expenseFxSnapshot";
import {
  parseExpenseFxReview,
  type ExpenseFxAck,
  type ExpenseFxReview,
} from "./expenseFxCommand";
import type { ExpenseReceiptAssociation } from "./expenseReceiptSnapshot";
export type ExpenseFxDeleteContext = {
  format: "family.expense-fx-delete-context.v1";
  money: ExpenseContext;
  fx_state: ExpenseFxFact;
  receipts: ExpenseReceiptAssociation[];
  observation: { fx_sha256: string; receipts_sha256: string };
  admission: { commands: false; native_controls: false };
};
export type ExpenseFxDeleteCommand = {
  format: "family.expense-fx-delete.v1";
  operation_id: string;
  expense_id: string;
  scope: ExpenseContext["scope"];
  action: "delete";
  publication: "direct" | "propose";
  context: ExpenseFxDeleteContext;
};
export type ExpenseFxDeleteOriginal = {
  format: "family.expense-fx-delete-intent.v1";
  source_url: string;
  command: ExpenseFxDeleteCommand;
};
export type ExpenseFxDeleteAck = Omit<
  ExpenseFxAck,
  "format" | "state_after"
> & {
  format: "family.expense-fx-delete-ack.v1";
  state_after: { expense: null; fx: null; receipts: [] } | null;
};
export type ExpenseFxDeleteReview = Omit<ExpenseFxReview, "format"> & {
  format: "family.expense-fx-delete-review.v1";
};
function check(ok: unknown): asserts ok {
  if (!ok) throw Error("Invalid observed FX deletion protocol");
}
function fields(value: unknown, keys: string): Record<string, unknown> {
  check(value && typeof value === "object" && !Array.isArray(value));
  const r = value as Record<string, unknown>;
  check(Object.keys(r).sort().join(",") === keys.split(" ").sort().join(","));
  return r;
}
function freeze<T>(v: T): T {
  if (v && typeof v === "object") {
    Object.values(v).forEach(freeze);
    Object.freeze(v);
  }
  return v;
}
const same = (a: unknown, b: unknown) =>
  expenseIdentity(a) === expenseIdentity(b);
function hash(v: unknown) {
  check(typeof v === "string" && /^[a-f0-9]{64}$/.test(v));
}
function timestamp(v: unknown) {
  check(
    typeof v === "string" &&
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(v) &&
      +v.slice(0, 4) > 0 &&
      Number.isFinite(Date.parse(v)) &&
      new Date(v).toISOString().slice(0, 19) === v.slice(0, 19),
  );
}
function size(v: unknown) {
  check(new TextEncoder().encode(JSON.stringify(v)).length <= 262144);
}
export type ExpenseFxDeleteBusinessContext = Omit<
  ExpenseFxDeleteContext,
  "money"
> & { money: ExpenseBusinessContext };
export function parseExpenseFxDeleteBusinessContext(
  value: unknown,
  trip: string,
): ExpenseFxDeleteBusinessContext {
  const c = fields(
    value,
    "format money fx_state receipts observation admission",
  );
  size(c);
  check(c.format === "family.expense-fx-delete-context.v1");
  const m = parseExpenseBusinessContext(c.money, trip),
    f = parseExpenseFxFact(c.fx_state),
    o = fields(c.observation, "fx_sha256 receipts_sha256");
  hash(o.fx_sha256);
  hash(o.receipts_sha256);
  check(
    m.state !== null &&
      m.state.id === f.expense_id &&
      m.state.trip_id === f.trip_id &&
      m.state.currency_code === f.source.currency_code &&
      m.state.currency_minor_unit === f.source.minor_unit &&
      f.rate !== null &&
      sameExpenseFxRate(m.state.exchange_rate, f.rate),
  );
  check(
    same(m.targets, {
      currency_code: m.state.currency_code,
      reservation_id: m.state.reservation_id,
    }) &&
      same(m.admission, { dispatch: false, native_controls: false }) &&
      same(c.admission, { commands: false, native_controls: false }),
  );
  check(Array.isArray(c.receipts) && c.receipts.length <= 128);
  let previous = "";
  for (const raw of c.receipts) {
    const link = fields(raw, "expense_id file_id attached_at"),
      file = expenseId(link.file_id);
    check(link.expense_id === m.expense_id && file > previous);
    timestamp(link.attached_at);
    previous = file;
  }
  return freeze(structuredClone(c) as ExpenseFxDeleteBusinessContext);
}
export function parseExpenseFxDeleteContext(
  value: unknown,
): ExpenseFxDeleteContext {
  const c = fields(
    value,
    "format money fx_state receipts observation admission",
  );
  size(c);
  const money = parseExpenseContext(c.money),
    { scope: _scope, ...business } = money;
  parseExpenseFxDeleteBusinessContext(
    { ...c, money: business },
    money.scope.trip_id,
  );
  return freeze(structuredClone(c) as ExpenseFxDeleteContext);
}
export function parseExpenseFxDeleteCommand(
  value: unknown,
): ExpenseFxDeleteCommand {
  const p = fields(
    value,
    "format operation_id expense_id scope action publication context",
  );
  size(p);
  check(
    p.format === "family.expense-fx-delete.v1" &&
      p.action === "delete" &&
      ["direct", "propose"].includes(p.publication as string),
  );
  const op = expenseId(p.operation_id),
    expense = expenseId(p.expense_id),
    s = parseExpenseScope(p.scope),
    c = parseExpenseFxDeleteContext(p.context);
  check(
    op !== expense &&
      c.money.expense_id === expense &&
      same(s, c.money.scope) &&
      c.money.authority[p.publication === "direct" ? "direct" : "propose"],
  );
  return freeze(structuredClone(p) as ExpenseFxDeleteCommand);
}
export type ExpenseFxDeleteBusinessCommand = Omit<
  ExpenseFxDeleteCommand,
  "scope" | "context"
> & { context: ExpenseFxDeleteBusinessContext };
export function parseExpenseFxDeleteBusinessCommand(
  value: unknown,
  trip: string,
): ExpenseFxDeleteBusinessCommand {
  const p = fields(
    value,
    "format operation_id expense_id action publication context",
  );
  size(p);
  check(
    p.format === "family.expense-fx-delete.v1" &&
      p.action === "delete" &&
      ["direct", "propose"].includes(p.publication as string),
  );
  const op = expenseId(p.operation_id),
    expense = expenseId(p.expense_id),
    c = parseExpenseFxDeleteBusinessContext(p.context, trip);
  check(
    op !== expense &&
      c.money.expense_id === expense &&
      c.money.authority[p.publication === "direct" ? "direct" : "propose"],
  );
  return freeze(structuredClone(p) as ExpenseFxDeleteBusinessCommand);
}
/** Retains an exact, source-bound original. Transport and durable App admission remain separate. */
export function prepareExpenseFxDeleteOriginal(input: {
  source_url: string;
  operation_id: string;
  publication: "direct" | "propose";
  context: ExpenseFxDeleteContext;
}): ExpenseFxDeleteOriginal {
  const c = parseExpenseFxDeleteContext(input.context);
  return parseExpenseFxDeleteOriginal({
    format: "family.expense-fx-delete-intent.v1",
    source_url: input.source_url,
    command: {
      format: "family.expense-fx-delete.v1",
      scope: c.money.scope,
      operation_id: input.operation_id,
      expense_id: c.money.expense_id,
      publication: input.publication,
      action: "delete",
      context: c,
    },
  });
}
export function parseExpenseFxDeleteOriginal(
  value: unknown,
): ExpenseFxDeleteOriginal {
  const p = fields(value, "format source_url command");
  check(
    p.format === "family.expense-fx-delete-intent.v1" &&
      typeof p.source_url === "string" &&
      p.source_url.length <= 2048,
  );
  const u = new URL(p.source_url);
  check(
    ["https:", "http:"].includes(u.protocol) &&
      !u.username &&
      !u.password &&
      !u.search &&
      !u.hash &&
      u.pathname === "/",
  );
  parseExpenseFxDeleteCommand(p.command);
  return freeze(structuredClone(p) as ExpenseFxDeleteOriginal);
}
export function parseExpenseFxDeleteBusinessAck(
  value: unknown,
  request: ExpenseFxDeleteBusinessCommand,
  trip: string,
): ExpenseFxDeleteAck {
  const p = parseExpenseFxDeleteBusinessCommand(request, trip),
    a = fields(
      value,
      "format operation_id expense_id trip_id publication status proposal_id changed money_changed fx_changed receipts_changed state_after trip_revision_after collection_revision_after context_sha256 read_current_required",
    );
  check(
    a.format === "family.expense-fx-delete-ack.v1" &&
      a.operation_id === p.operation_id &&
      a.expense_id === p.expense_id &&
      a.trip_id === trip &&
      a.publication === p.publication &&
      a.read_current_required === true &&
      ["committed", "proposed", "rejected", "cancelled"].includes(
        a.status as string,
      ),
  );
  hash(a.context_sha256);
  if (a.proposal_id !== null) expenseId(a.proposal_id);
  const committed = a.status === "committed";
  check(
    a.changed === committed &&
      a.money_changed === committed &&
      a.fx_changed === committed &&
      a.receipts_changed === (committed && p.context.receipts.length > 0),
  );
  if (committed) {
    check(
      same(a.state_after, { expense: null, fx: null, receipts: [] }) &&
        typeof a.trip_revision_after === "number" &&
        Number.isSafeInteger(a.trip_revision_after) &&
        a.trip_revision_after >= p.context.money.observation.trip_revision &&
        boundedMinor(a.collection_revision_after) > 0n &&
        (p.publication === "propose") === (a.proposal_id !== null),
    );
  } else {
    check(
      a.state_after === null &&
        a.trip_revision_after === null &&
        a.collection_revision_after === null,
    );
    if (a.status === "proposed" || a.status === "rejected")
      check(p.publication === "propose" && a.proposal_id !== null);
  }
  return freeze(structuredClone(a) as ExpenseFxDeleteAck);
}
export function parseExpenseFxDeleteAck(
  value: unknown,
  request: ExpenseFxDeleteCommand,
): ExpenseFxDeleteAck {
  const p = parseExpenseFxDeleteCommand(request),
    { scope: _scope, ...business } = p,
    { scope: _moneyScope, ...money } = p.context.money;
  return parseExpenseFxDeleteBusinessAck(
    value,
    { ...business, context: { ...p.context, money } },
    p.scope.trip_id,
  );
}
export type ExpenseFxDeleteOutcome = {
  format: "family.expense-fx-delete-outcome.v1";
  current_scope: ExpenseScope;
  operation_id: string;
  expense_id: string;
  status: "unknown" | "committed" | "proposed" | "rejected" | "cancelled";
  acknowledgement: ExpenseFxDeleteAck | null;
};
export function parseExpenseFxDeleteOutcome(
  value: unknown,
  request: ExpenseFxDeleteCommand,
): ExpenseFxDeleteOutcome {
  const p = parseExpenseFxDeleteCommand(request),
    o = fields(
      value,
      "format current_scope operation_id expense_id status acknowledgement",
    ),
    s = parseExpenseScope(o.current_scope);
  check(
    o.format === "family.expense-fx-delete-outcome.v1" &&
      o.operation_id === p.operation_id &&
      o.expense_id === p.expense_id &&
      same({ ...p.scope, session_id: s.session_id }, s) &&
      ["unknown", "committed", "proposed", "rejected", "cancelled"].includes(
        o.status as string,
      ),
  );
  if (o.acknowledgement === null)
    check(o.status === "unknown" || o.status === "cancelled");
  else check(parseExpenseFxDeleteAck(o.acknowledgement, p).status === o.status);
  return freeze(structuredClone(o) as ExpenseFxDeleteOutcome);
}
export function parseExpenseFxDeleteReview(
  value: unknown,
): ExpenseFxDeleteReview {
  const p = fields(
    value,
    "format operation_id scope proposal_id command_sha256 accept note",
  );
  check(p.format === "family.expense-fx-delete-review.v1");
  parseExpenseFxReview({ ...p, format: "family.expense-fx-review.v1" });
  return freeze(structuredClone(p) as ExpenseFxDeleteReview);
}
function parentMatches(
  review: ExpenseFxDeleteReview,
  parent: ExpenseFxDeleteCommand,
) {
  check(
    parent.publication === "propose" &&
      parent.scope.family_id === review.scope.family_id &&
      parent.scope.trip_id === review.scope.trip_id,
  );
}
export function parseExpenseFxDeleteReviewAck(
  value: unknown,
  request: ExpenseFxDeleteReview,
  original: ExpenseFxDeleteCommand,
) {
  const p = parseExpenseFxDeleteReview(request),
    parent = parseExpenseFxDeleteCommand(original),
    a = fields(
      value,
      "format operation_id proposal_id decision result read_current_required",
    );
  parentMatches(p, parent);
  check(
    a.format === "family.expense-fx-delete-review-ack.v1" &&
      a.operation_id === p.operation_id &&
      a.proposal_id === p.proposal_id &&
      a.decision === (p.accept ? "approved" : "rejected") &&
      a.read_current_required === true,
  );
  const result = parseExpenseFxDeleteAck(a.result, parent);
  check(
    result.proposal_id === p.proposal_id &&
      result.status === (p.accept ? "committed" : "rejected"),
  );
  return freeze(structuredClone(a));
}
export function parseExpenseFxDeleteReviewOutcome(
  value: unknown,
  request: ExpenseFxDeleteReview,
  original: ExpenseFxDeleteCommand,
) {
  const p = parseExpenseFxDeleteReview(request),
    parent = parseExpenseFxDeleteCommand(original),
    o = fields(
      value,
      "format current_scope operation_id proposal_id status acknowledgement",
    ),
    s = parseExpenseScope(o.current_scope);
  parentMatches(p, parent);
  check(
    o.format === "family.expense-fx-delete-review-outcome.v1" &&
      o.operation_id === p.operation_id &&
      o.proposal_id === p.proposal_id &&
      same({ ...p.scope, session_id: s.session_id }, s) &&
      ["unknown", "committed", "cancelled", "superseded"].includes(
        o.status as string,
      ),
  );
  if (o.acknowledgement === null) check(o.status !== "committed");
  else {
    check(o.status === "committed");
    parseExpenseFxDeleteReviewAck(o.acknowledgement, p, parent);
  }
  return freeze(structuredClone(o));
}
