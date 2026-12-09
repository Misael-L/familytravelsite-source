import { boundedMinor, decimalToMinor, recordedRate } from "./exactMoney";
import {
  expenseId,
  expenseIdentity,
  parseExactExpenseState,
  parseExpenseScope,
  type ExactExpenseState,
  type ExpenseScope,
} from "./expenseContract";
import { parseExpenseReview, type ExpenseReview } from "./expenseReview";
import {
  parseExpenseFxContext,
  parseExpenseFxBusinessContext,
  type ExpenseFxBusinessContext,
  parseExpenseFxDraft,
  type ExpenseFxContext,
  type ExpenseFxDraft,
} from "./expenseFxObservation";
import { parseExpenseFxFact, type ExpenseFxFact } from "./expenseFxFact";
import { sameExpenseFxRate } from "./expenseFxSnapshot";
import type { ExpenseReceiptAssociation } from "./expenseReceiptSnapshot";
export type ExpenseFxCommand = {
  format: "family.expense-fx-command.v1";
  operation_id: string;
  expense_id: string;
  scope: ExpenseScope;
  action: "create" | "replace";
  publication: "direct" | "propose";
  context: ExpenseFxContext;
};
export type ExpenseFxOriginal = {
  format: "family.expense-fx-intent.v1";
  source_url: string;
  command: ExpenseFxCommand;
};
export type ExpenseFxPublishedState = {
  expense: ExactExpenseState;
  fx: ExpenseFxFact;
  receipts: ExpenseReceiptAssociation[];
};
export type ExpenseFxAck = {
  format: "family.expense-fx-ack.v1";
  operation_id: string;
  expense_id: string;
  trip_id: string;
  publication: "direct" | "propose";
  status: "committed" | "proposed" | "rejected" | "cancelled";
  proposal_id: string | null;
  changed: boolean;
  money_changed: boolean;
  fx_changed: boolean;
  receipts_changed: boolean;
  state_after: ExpenseFxPublishedState | null;
  trip_revision_after: number | null;
  collection_revision_after: string | null;
  context_sha256: string;
  read_current_required: true;
};
export type ExpenseFxReview = Omit<ExpenseReview, "format"> & {
  format: "family.expense-fx-review.v1";
};
function requireValue(ok: unknown): asserts ok {
  if (!ok) throw Error("Invalid atomic expense FX protocol");
}
function fields(value: unknown, keys: string): Record<string, unknown> {
  requireValue(value && typeof value === "object" && !Array.isArray(value));
  const r = value as Record<string, unknown>;
  requireValue(
    Object.keys(r).sort().join(",") === keys.split(" ").sort().join(","),
  );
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
function hash(value: unknown) {
  requireValue(typeof value === "string" && /^[a-f0-9]{64}$/.test(value));
}
function stamp(value: unknown) {
  requireValue(
    typeof value === "string" &&
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(value) &&
      +value.slice(0, 4) > 0 &&
      Number.isFinite(Date.parse(value)) &&
      new Date(value).toISOString().slice(0, 19) === value.slice(0, 19),
  );
}
export function parseExpenseFxCommand(value: unknown): ExpenseFxCommand {
  const p = fields(
    value,
    "format operation_id expense_id scope action publication context",
  );
  requireValue(
    p.format === "family.expense-fx-command.v1" &&
      new TextEncoder().encode(JSON.stringify(p)).length <= 262144,
  );
  const operation = expenseId(p.operation_id),
    expense = expenseId(p.expense_id),
    scope = parseExpenseScope(p.scope),
    context = parseExpenseFxContext(p.context);
  requireValue(
    ["create", "replace"].includes(p.action as string) &&
      ["direct", "propose"].includes(p.publication as string) &&
      operation !== expense,
  );
  requireValue(
    same(scope, context.money.scope) &&
      context.money.expense_id === expense &&
      (p.action === "create") === (context.money.state === null),
  );
  requireValue(
    context.money.authority[
      p.publication === "direct" ? "direct" : "propose"
    ] && context.receipt_files.every((f) => f.file_id !== operation),
  );
  return freeze(structuredClone(p) as ExpenseFxCommand);
}
export type ExpenseFxBusinessCommand = Omit<
  ExpenseFxCommand,
  "scope" | "context"
> & { context: ExpenseFxBusinessContext };
/** Redacted business original, never a writable command or an invented author identity. */
export function parseExpenseFxBusinessCommand(
  value: unknown,
  trip: string,
): ExpenseFxBusinessCommand {
  const p = fields(
    value,
    "format operation_id expense_id action publication context",
  );
  requireValue(
    p.format === "family.expense-fx-command.v1" &&
      new TextEncoder().encode(JSON.stringify(p)).length <= 262144,
  );
  const op = expenseId(p.operation_id),
    expense = expenseId(p.expense_id),
    c = parseExpenseFxBusinessContext(p.context, trip);
  requireValue(
    ["create", "replace"].includes(p.action as string) &&
      ["direct", "propose"].includes(p.publication as string) &&
      op !== expense &&
      c.money.expense_id === expense &&
      (p.action === "create") === (c.money.state === null) &&
      c.money.authority[p.publication === "direct" ? "direct" : "propose"] &&
      c.receipt_files.every((f) => f.file_id !== op),
  );
  return freeze(structuredClone(p) as ExpenseFxBusinessCommand);
}
/** Preparation is immutable and source-bound. Application/transport admission is separate. */
export function prepareExpenseFxOriginal(
  draft: ExpenseFxDraft,
): ExpenseFxOriginal {
  const d = parseExpenseFxDraft(draft),
    c = d.context;
  return parseExpenseFxOriginal({
    format: "family.expense-fx-intent.v1",
    source_url: d.source_url,
    command: {
      format: "family.expense-fx-command.v1",
      operation_id: d.operation_id,
      expense_id: c.money.expense_id,
      scope: c.money.scope,
      action: c.money.state === null ? "create" : "replace",
      publication: d.publication,
      context: c,
    },
  });
}
export function parseExpenseFxOriginal(value: unknown): ExpenseFxOriginal {
  const r = fields(value, "format source_url command");
  requireValue(r.format === "family.expense-fx-intent.v1");
  const p = parseExpenseFxCommand(r.command);
  parseExpenseFxDraft({
    format: "family.expense-fx-draft.v1",
    source_url: r.source_url,
    operation_id: p.operation_id,
    publication: p.publication,
    context: p.context,
  });
  return freeze(structuredClone(r) as ExpenseFxOriginal);
}
export function parseExpenseFxPublishedState(
  value: unknown,
  trip: string,
  expense: string,
): ExpenseFxPublishedState {
  const r = fields(value, "expense fx receipts"),
    money = parseExactExpenseState(r.expense),
    fx = parseExpenseFxFact(r.fx);
  requireValue(
    money.id === expense &&
      money.trip_id === trip &&
      fx.expense_id === expense &&
      fx.trip_id === trip &&
      same(fx.source, {
        currency_code: money.currency_code,
        minor_unit: money.currency_minor_unit,
      }) &&
      fx.rate !== null &&
      sameExpenseFxRate(fx.rate, money.exchange_rate),
  );
  requireValue(Array.isArray(r.receipts) && r.receipts.length <= 128);
  let previous = "";
  for (const raw of r.receipts) {
    const link = fields(raw, "expense_id file_id attached_at"),
      file = expenseId(link.file_id);
    requireValue(link.expense_id === expense && file > previous);
    stamp(link.attached_at);
    previous = file;
  }
  return freeze(structuredClone(r) as ExpenseFxPublishedState);
}
function rate(value: string) {
  recordedRate(value);
  return value.replace(/(\.[0-9]*?)0+$/, "$1").replace(/\.$/, "");
}
function projection(s: ExactExpenseState | null) {
  if (s === null) return null;
  return {
    name: s.name,
    category: s.category,
    currency_code: s.currency_code,
    currency_minor_unit: s.currency_minor_unit,
    total_minor: s.total_minor,
    expense_date: s.expense_date,
    note: s.note,
    reservation_id: s.reservation_id,
    exchange_rate: rate(s.exchange_rate),
    split_mode: s.split_mode,
    shares: s.shares.map(({ effective_minor: _ignored, ...share }) => share),
    payers: s.payers,
    items: s.items.map(({ sort_order: _ignored, ...item }) => item),
  };
}
function exactDesired(after: ExactExpenseState, p: ExpenseFxBusinessCommand) {
  const d = p.context.desired,
    unit = p.context.money.observation.currency_minor_unit,
    trim = (s: string) => s.replace(/^ +| +$/g, "");
  requireValue(
    after.name === trim(d.name) &&
      after.category === d.category &&
      after.currency_code === d.currency_code &&
      after.currency_minor_unit === unit &&
      after.total_minor === decimalToMinor(d.total, unit).toString() &&
      sameExpenseFxRate(after.exchange_rate, d.exchange_rate) &&
      after.expense_date === d.expense_date &&
      after.note === (d.note === null ? null : trim(d.note) || null) &&
      after.reservation_id === d.reservation_id &&
      after.split_mode === d.split_mode,
  );
  const payers = d.payers
    .map((x) => ({
      person_id: x.person_id,
      amount_minor: decimalToMinor(x.amount, unit).toString(),
    }))
    .sort((a, b) => a.person_id.localeCompare(b.person_id));
  requireValue(same(after.payers, payers));
  const items = d.items.map((x) => ({
    id: x.id,
    name: trim(x.name),
    amount_minor: decimalToMinor(x.amount, unit).toString(),
    person_ids: [...x.person_ids].sort(),
  }));
  requireValue(
    same(
      after.items.map(({ sort_order: _ignored, ...item }) => item),
      items,
    ),
  );
  const people =
    d.split_mode === "ticket"
      ? [...new Set(d.items.flatMap((x) => x.person_ids))].sort()
      : d.shares.map((x) => x.person_id).sort();
  requireValue(
    same(
      after.shares.map((x) => x.person_id),
      people,
    ),
  );
  if (d.split_mode === "custom") {
    const shares = d.shares
      .map((x) => ({
        person_id: x.person_id,
        amount_minor: decimalToMinor(x.amount, unit).toString(),
      }))
      .sort((a, b) => a.person_id.localeCompare(b.person_id));
    requireValue(
      same(
        after.shares.map(({ effective_minor: _ignored, ...share }) => share),
        shares,
      ),
    );
  }
}
export function parseExpenseFxBusinessAck(
  value: unknown,
  request: ExpenseFxBusinessCommand,
  trip: string,
  recorder?: string,
): ExpenseFxAck {
  const p = parseExpenseFxBusinessCommand(request, trip),
    a = fields(
      value,
      "format operation_id expense_id trip_id publication status proposal_id changed money_changed fx_changed receipts_changed state_after trip_revision_after collection_revision_after context_sha256 read_current_required",
    );
  requireValue(
    a.format === "family.expense-fx-ack.v1" &&
      a.operation_id === p.operation_id &&
      a.expense_id === p.expense_id &&
      a.trip_id === trip &&
      a.publication === p.publication &&
      a.read_current_required === true,
  );
  requireValue(
    ["committed", "proposed", "rejected", "cancelled"].includes(
      a.status as string,
    ),
  );
  hash(a.context_sha256);
  for (const k of [
    "changed",
    "money_changed",
    "fx_changed",
    "receipts_changed",
  ])
    requireValue(typeof a[k] === "boolean");
  requireValue(
    a.changed === (a.money_changed || a.fx_changed || a.receipts_changed),
  );
  if (a.proposal_id !== null) expenseId(a.proposal_id);
  if (a.status === "committed") {
    const s = parseExpenseFxPublishedState(a.state_after, trip, p.expense_id);
    exactDesired(s.expense, p);
    requireValue(
      typeof a.trip_revision_after === "number" &&
        Number.isSafeInteger(a.trip_revision_after) &&
        a.trip_revision_after > 0 &&
        boundedMinor(a.collection_revision_after) >= 0n,
    );
    requireValue((p.publication === "propose") === (a.proposal_id !== null));
    requireValue(
      a.money_changed ===
        !same(projection(s.expense), projection(p.context.money.state)) &&
        a.fx_changed === !same(s.fx, p.context.fx_state) &&
        a.receipts_changed === !same(s.receipts, p.context.receipts),
    );
    requireValue(
      same(
        s.receipts.map((x) => x.file_id),
        p.context.receipt_files.map((x) => x.file_id),
      ),
    );
    const choice = p.context.selection;
    if (choice.mode === "preserve")
      requireValue(same(s.fx, p.context.fx_state));
    else {
      requireValue(
        same(s.fx.source, choice.source) &&
          same(s.fx.target, choice.target) &&
          s.fx.rate !== null &&
          sameExpenseFxRate(s.fx.rate, choice.rate) &&
          s.fx.provenance.kind === choice.provenance.kind,
      );
      if (choice.provenance.kind === "manual")
        requireValue(
          s.fx.provenance.kind === "manual" &&
            s.fx.provenance.effective_at === choice.provenance.effective_at,
        );
      if (choice.provenance.kind === "provider")
        requireValue(
          s.fx.provenance.kind === "provider" &&
            s.fx.provenance.quote_id === choice.provenance.quote_id,
        );
      if (p.context.fx_state !== null)
        requireValue(
          boundedMinor(s.fx.revision) >
            boundedMinor(p.context.fx_state.revision),
        );
      if (recorder)
        requireValue(s.fx.recorded_by_person_id === expenseId(recorder));
    }
  } else {
    requireValue(
      !a.changed &&
        a.state_after === null &&
        a.trip_revision_after === null &&
        a.collection_revision_after === null,
    );
    if (a.status === "proposed" || a.status === "rejected")
      requireValue(p.publication === "propose" && a.proposal_id !== null);
  }
  return freeze(structuredClone(a) as ExpenseFxAck);
}
export function parseExpenseFxAck(
  value: unknown,
  request: ExpenseFxCommand,
  recorder?: string,
): ExpenseFxAck {
  const p = parseExpenseFxCommand(request),
    { scope: _scope, ...business } = p,
    { scope: _moneyScope, ...money } = p.context.money;
  return parseExpenseFxBusinessAck(
    value,
    { ...business, context: { ...p.context, money } },
    p.scope.trip_id,
    recorder || (p.publication === "direct" ? p.scope.person_id : undefined),
  );
}
export type ExpenseFxOutcome = {
  format: "family.expense-fx-outcome.v1";
  current_scope: ExpenseScope;
  operation_id: string;
  expense_id: string;
  status: "unknown" | "committed" | "proposed" | "rejected" | "cancelled";
  acknowledgement: ExpenseFxAck | null;
};
export function parseExpenseFxOutcome(
  value: unknown,
  request: ExpenseFxCommand,
): ExpenseFxOutcome {
  const p = parseExpenseFxCommand(request),
    o = fields(
      value,
      "format current_scope operation_id expense_id status acknowledgement",
    ),
    current = parseExpenseScope(o.current_scope);
  requireValue(
    o.format === "family.expense-fx-outcome.v1" &&
      o.operation_id === p.operation_id &&
      o.expense_id === p.expense_id &&
      same({ ...p.scope, session_id: current.session_id }, current),
  );
  requireValue(
    ["unknown", "committed", "proposed", "rejected", "cancelled"].includes(
      o.status as string,
    ),
  );
  if (o.acknowledgement === null)
    requireValue(o.status === "unknown" || o.status === "cancelled");
  else
    requireValue(parseExpenseFxAck(o.acknowledgement, p).status === o.status);
  return freeze(structuredClone(o) as ExpenseFxOutcome);
}
export function parseExpenseFxReview(value: unknown): ExpenseFxReview {
  const r = fields(
    value,
    "format operation_id scope proposal_id command_sha256 accept note",
  );
  requireValue(r.format === "family.expense-fx-review.v1");
  parseExpenseReview({ ...r, format: "family.expense-review.v1" });
  return freeze(structuredClone(r) as ExpenseFxReview);
}
export function parseExpenseFxReviewAck(
  value: unknown,
  request: ExpenseFxReview,
  original: ExpenseFxCommand,
) {
  const p = parseExpenseFxReview(request),
    parent = parseExpenseFxCommand(original),
    a = fields(
      value,
      "format operation_id proposal_id decision result read_current_required",
    );
  requireValue(
    parent.publication === "propose" &&
      parent.scope.trip_id === p.scope.trip_id &&
      parent.scope.family_id === p.scope.family_id &&
      a.format === "family.expense-fx-review-ack.v1" &&
      a.operation_id === p.operation_id &&
      a.proposal_id === p.proposal_id &&
      a.decision === (p.accept ? "approved" : "rejected") &&
      a.read_current_required === true,
  );
  const result = parseExpenseFxAck(a.result, parent, p.scope.person_id);
  requireValue(
    result.proposal_id === p.proposal_id &&
      result.status === (p.accept ? "committed" : "rejected"),
  );
  return freeze(structuredClone(a));
}
export function parseExpenseFxReviewOutcome(
  value: unknown,
  request: ExpenseFxReview,
  original: ExpenseFxCommand,
) {
  const p = parseExpenseFxReview(request),
    parent = parseExpenseFxCommand(original),
    o = fields(
      value,
      "format current_scope operation_id proposal_id status acknowledgement",
    ),
    current = parseExpenseScope(o.current_scope);
  requireValue(
    parent.publication === "propose" &&
      parent.scope.trip_id === p.scope.trip_id &&
      parent.scope.family_id === p.scope.family_id &&
      o.format === "family.expense-fx-review-outcome.v1" &&
      o.operation_id === p.operation_id &&
      o.proposal_id === p.proposal_id &&
      same({ ...p.scope, session_id: current.session_id }, current) &&
      ["unknown", "committed", "cancelled", "superseded"].includes(
        o.status as string,
      ),
  );
  if (o.acknowledgement !== null) {
    requireValue(o.status === "committed");
    parseExpenseFxReviewAck(o.acknowledgement, p, original);
  } else requireValue(o.status !== "committed");
  return freeze(structuredClone(o));
}
