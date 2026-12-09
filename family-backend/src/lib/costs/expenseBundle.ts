import {
  expenseId,
  expenseIdentity,
  parseExpenseCommand,
  parseExpenseContext,
  parseExpenseOutcome,
  parseExpenseReceipt,
  parseExpenseScope,
  type ExpenseCommand,
  type ExpenseContext,
  type ExpenseOutcome,
  type ExpenseReceipt,
  type ExpenseScope,
} from "./expenseContract";
import { parseExpenseOriginal } from "./expenseCommandClient";
import {
  parseExpenseProposal,
  parseExpenseReview,
  parseExpenseReviewOutcome,
  parseExpenseReviewReceipt,
  type ExpenseProposal,
  type ExpenseReview,
  type ExpenseReviewOutcome,
  type ExpenseReviewReceipt,
} from "./expenseReview";

type Row = Record<string, unknown>;
type FileObservation = { file_id: string; state_sha256: string };
export type ExpenseBundleCommand = Omit<ExpenseCommand, "format" | "action"> & {
  format: "family.expense-bundle-command.v1";
  action: "create";
  receipt_files: FileObservation[];
};
export type ExpenseBundleContext = Omit<ExpenseContext, "format"> & {
  format: "family.expense-bundle-context.v1";
  receipt_files: FileObservation[];
};
export type ExpenseBundleAck = Omit<ExpenseReceipt, "format"> & {
  format: "family.expense-bundle-ack.v1";
  receipt_state_sha256_after: string | null;
};
export type ExpenseBundleOriginal = {
  format: "family.expense-bundle-intent.v1";
  source_url: string;
  command: ExpenseBundleCommand;
};
export type ExpenseBundleReview = Omit<ExpenseReview, "format"> & {
  format: "family.expense-bundle-review.v1";
};
type BundleBusiness = Omit<ExpenseBundleCommand, "scope">;
export type ExpenseBundleProposal = Omit<
  ExpenseProposal,
  "format" | "original" | "current_state"
> & {
  format: "family.expense-bundle-proposal.v1";
  original: BundleBusiness;
  current_state: {
    expense: ExpenseProposal["current_state"];
    receipts: Array<{
      expense_id: string;
      file_id: string;
      attached_at: string;
    }>;
  };
  admission: { dispatch: boolean; native_controls: boolean };
};
export type ExpenseBundleReviewAck = Omit<
  ExpenseReviewReceipt,
  "format" | "result"
> & {
  format: "family.expense-bundle-review-ack.v1";
  result: ExpenseBundleAck;
};
function requireValue(value: unknown): asserts value {
  if (!value) throw Error("Invalid exact expense bundle data");
}
function row(value: unknown): Row {
  requireValue(value && typeof value === "object" && !Array.isArray(value));
  return value as Row;
}
function fields(value: unknown, names: string) {
  const r = row(value);
  requireValue(
    Object.keys(r).sort().join(",") === names.split(" ").sort().join(","),
  );
  return r;
}
function frozen<T>(value: T): T {
  if (value && typeof value === "object") {
    Object.values(value).forEach(frozen);
    Object.freeze(value);
  }
  return value;
}
function digest(value: unknown) {
  requireValue(typeof value === "string" && /^[a-f0-9]{64}$/.test(value));
}
function files(value: unknown): FileObservation[] {
  requireValue(Array.isArray(value) && value.length > 0 && value.length <= 128);
  let prior = "";
  return value.map((raw) => {
    const f = fields(raw, "file_id state_sha256"),
      id = expenseId(f.file_id);
    digest(f.state_sha256);
    requireValue(id > prior);
    prior = id;
    return { file_id: id, state_sha256: f.state_sha256 as string };
  });
}
function money(command: ExpenseBundleCommand): ExpenseCommand {
  const { receipt_files: _files, ...business } = command;
  return parseExpenseCommand({
    ...business,
    format: "family.expense-command.v1",
  });
}
export function parseExpenseBundleCommand(
  value: unknown,
): ExpenseBundleCommand {
  const c = fields(
    value,
    "format operation_id expense_id scope action publication targets observation desired receipt_files",
  );
  requireValue(
    c.format === "family.expense-bundle-command.v1" && c.action === "create",
  );
  const { receipt_files: observed, ...base } = c;
  const m = parseExpenseCommand({
      ...base,
      format: "family.expense-command.v1",
    }),
    f = files(observed);
  requireValue(
    f.every((x) => x.file_id !== m.operation_id && x.file_id !== m.expense_id),
  );
  requireValue(
    new TextEncoder().encode(JSON.stringify(c)).byteLength <= 262144,
  );
  return frozen({
    ...m,
    format: "family.expense-bundle-command.v1",
    action: "create",
    receipt_files: f,
  });
}
export function parseExpenseBundleContext(
  value: unknown,
): ExpenseBundleContext {
  const c = fields(
    value,
    "format scope expense_id state targets observation authority admission receipt_files",
  );
  requireValue(c.format === "family.expense-bundle-context.v1");
  const { receipt_files: observed, ...base } = c;
  const context = parseExpenseContext({
    ...base,
    format: "family.expense-command-context.v1",
  });
  requireValue(context.state === null);
  const f = files(observed);
  requireValue(f.every((x) => x.file_id !== context.expense_id));
  return frozen({
    ...context,
    format: "family.expense-bundle-context.v1",
    receipt_files: f,
  });
}
export function parseExpenseBundleOriginal(
  value: unknown,
): ExpenseBundleOriginal {
  const p = fields(value, "format source_url command");
  requireValue(p.format === "family.expense-bundle-intent.v1");
  const command = parseExpenseBundleCommand(p.command);
  const original = parseExpenseOriginal({
    format: "family.expense-intent.v1",
    source_url: p.source_url,
    command: money(command),
  });
  return frozen({
    format: "family.expense-bundle-intent.v1",
    source_url: original.source_url,
    command,
  });
}
function baseAck(raw: Row) {
  const { receipt_state_sha256_after: _state, ...r } = raw;
  return parseExpenseReceipt({ ...r, format: "family.expense-receipt.v1" });
}
function checkedAck(
  value: unknown,
  business: BundleBusiness,
  trip: string,
): ExpenseBundleAck {
  const r = fields(
    value,
    "format operation_id expense_id trip_id action status changed trip_revision_before expense_revision_before expense_revision_after trip_revision_after expense_sha256_after proposal_id read_current_required receipt_state_sha256_after",
  );
  requireValue(r.format === "family.expense-bundle-ack.v1");
  const a = baseAck(r);
  requireValue(
    a.operation_id === business.operation_id &&
      a.expense_id === business.expense_id &&
      a.trip_id === trip &&
      a.action === "create" &&
      a.trip_revision_before === business.observation.trip_revision &&
      a.expense_revision_before === null &&
      (business.publication === "direct") === (a.proposal_id === null),
  );
  if (a.status === "committed") digest(r.receipt_state_sha256_after);
  else requireValue(r.receipt_state_sha256_after === null);
  return frozen({
    ...a,
    format: "family.expense-bundle-ack.v1",
    receipt_state_sha256_after: r.receipt_state_sha256_after as string | null,
  });
}
export function parseExpenseBundleAck(
  value: unknown,
  request: ExpenseBundleCommand,
) {
  const command = parseExpenseBundleCommand(request);
  return checkedAck(value, command, command.scope.trip_id);
}
function sameActor(a: ExpenseScope, b: ExpenseScope) {
  requireValue(
    expenseIdentity({ ...a, session_id: b.session_id }) === expenseIdentity(b),
  );
}
export function parseExpenseBundleOutcome(
  value: unknown,
  request: ExpenseBundleCommand,
) {
  const command = parseExpenseBundleCommand(request),
    o = fields(
      value,
      "format current_scope operation_id expense_id status acknowledgement",
    );
  requireValue(o.format === "family.expense-bundle-outcome.v1");
  const ack =
    o.acknowledgement === null
      ? null
      : parseExpenseBundleAck(o.acknowledgement, command);
  const base = parseExpenseOutcome({
    ...o,
    format: "family.expense-outcome.v1",
    acknowledgement: ack ? baseAck(ack) : null,
  });
  sameActor(command.scope, base.current_scope);
  requireValue(
    base.operation_id === command.operation_id &&
      base.expense_id === command.expense_id,
  );
  return frozen({
    ...base,
    format: "family.expense-bundle-outcome.v1" as const,
    acknowledgement: ack,
  }) as Omit<ExpenseOutcome, "format" | "acknowledgement"> & {
    format: "family.expense-bundle-outcome.v1";
    acknowledgement: ExpenseBundleAck | null;
  };
}
export function parseExpenseBundleReview(value: unknown): ExpenseBundleReview {
  const r = fields(
    value,
    "format operation_id scope proposal_id command_sha256 accept note",
  );
  requireValue(r.format === "family.expense-bundle-review.v1");
  return frozen({
    ...parseExpenseReview({ ...r, format: "family.expense-review.v1" }),
    format: "family.expense-bundle-review.v1",
  });
}
function receiptRows(value: unknown, state: ExpenseProposal["current_state"]) {
  requireValue(Array.isArray(value) && value.length <= 128);
  let prior = "";
  return value.map((raw) => {
    const r = fields(raw, "expense_id file_id attached_at"),
      id = expenseId(r.file_id),
      expense = expenseId(r.expense_id);
    requireValue(state && expense === state.id && id > prior);
    prior = id;
    requireValue(
      typeof r.attached_at === "string" &&
        /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}:\d{2})$/.test(
          r.attached_at,
        ),
    );
    const local = r.attached_at.slice(0, 19);
    requireValue(
      +r.attached_at.slice(0, 4) > 0 &&
        Number.isFinite(Date.parse(r.attached_at)) &&
        new Date(local + "Z").toISOString().slice(0, 19) === local,
    );
    return { expense_id: expense, file_id: id, attached_at: r.attached_at };
  });
}
/** A reviewer's redacted business view never becomes the author's private scope. */
export function parseExpenseBundleProposal(
  value: unknown,
): ExpenseBundleProposal {
  const p = fields(
    value,
    "format scope proposal_id author_person_id command_sha256 original can_review resolution current_state native_controls admission",
  );
  requireValue(p.format === "family.expense-bundle-proposal.v1");
  const business = fields(
    p.original,
    "format operation_id expense_id action publication targets observation desired receipt_files",
  );
  const { scope: _viewer, ...original } = parseExpenseBundleCommand({
    ...business,
    scope: parseExpenseScope(p.scope),
  });
  const { receipt_files: _files, ...baseBusiness } = original;
  const current = fields(p.current_state, "expense receipts"),
    gate = fields(p.admission, "dispatch native_controls");
  requireValue(
    typeof gate.dispatch === "boolean" &&
      typeof gate.native_controls === "boolean",
  );
  const { admission: _gate, ...base } = p;
  const detail = parseExpenseProposal({
    ...base,
    format: "family.expense-proposal.v1",
    original: { ...baseBusiness, format: "family.expense-command.v1" },
    current_state: current.expense,
  });
  const receipts = receiptRows(current.receipts, detail.current_state);
  return frozen({
    ...detail,
    format: "family.expense-bundle-proposal.v1",
    original,
    current_state: { expense: detail.current_state, receipts },
    admission: {
      dispatch: gate.dispatch,
      native_controls: gate.native_controls,
    },
  });
}
function moneyProposal(p: ExpenseBundleProposal): ExpenseProposal {
  const { receipt_files: _files, ...original } = p.original;
  const { admission: _gate, ...base } = p;
  return parseExpenseProposal({
    ...base,
    format: "family.expense-proposal.v1",
    original: { ...original, format: "family.expense-command.v1" },
    current_state: p.current_state.expense,
  });
}
export function parseExpenseBundleReviewAck(
  value: unknown,
  request: ExpenseBundleReview,
  proposal: ExpenseBundleProposal,
): ExpenseBundleReviewAck {
  const review = parseExpenseBundleReview(request),
    detail = parseExpenseBundleProposal(proposal),
    r = fields(
      value,
      "format operation_id proposal_id decision result read_current_required",
    );
  requireValue(r.format === "family.expense-bundle-review-ack.v1");
  const result = checkedAck(r.result, detail.original, detail.scope.trip_id);
  const ack = parseExpenseReviewReceipt(
    {
      ...r,
      format: "family.expense-review-receipt.v1",
      result: baseAck(result),
    },
    { ...review, format: "family.expense-review.v1" },
    moneyProposal(detail),
  );
  return frozen({
    ...ack,
    format: "family.expense-bundle-review-ack.v1",
    result,
  });
}
export function parseExpenseBundleReviewOutcome(
  value: unknown,
  request: ExpenseBundleReview,
  proposal: ExpenseBundleProposal,
) {
  const review = parseExpenseBundleReview(request),
    detail = parseExpenseBundleProposal(proposal),
    o = fields(
      value,
      "format current_scope operation_id proposal_id status acknowledgement",
    );
  requireValue(o.format === "family.expense-bundle-review-outcome.v1");
  const ack =
    o.acknowledgement === null
      ? null
      : parseExpenseBundleReviewAck(o.acknowledgement, review, detail);
  const base = parseExpenseReviewOutcome(
    {
      ...o,
      format: "family.expense-review-outcome.v1",
      acknowledgement: ack
        ? {
            ...ack,
            format: "family.expense-review-receipt.v1",
            result: baseAck(ack.result),
          }
        : null,
    },
    { ...review, format: "family.expense-review.v1" },
    moneyProposal(detail),
  );
  return frozen({
    ...base,
    format: "family.expense-bundle-review-outcome.v1" as const,
    acknowledgement: ack,
  }) as Omit<ExpenseReviewOutcome, "format" | "acknowledgement"> & {
    format: "family.expense-bundle-review-outcome.v1";
    acknowledgement: ExpenseBundleReviewAck | null;
  };
}
