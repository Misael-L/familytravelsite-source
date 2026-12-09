import {
  expenseId,
  expenseIdentity,
  parseExpenseScope,
  type ExpenseScope,
} from "./expenseContract";
import {
  parseExpenseFxBusinessCommand,
  parseExpenseFxBusinessAck,
  parseExpenseFxPublishedState,
  parseExpenseFxReview,
  type ExpenseFxBusinessCommand,
  type ExpenseFxReview,
  type ExpenseFxAck,
  type ExpenseFxPublishedState,
} from "./expenseFxCommand";
import {
  parseExpenseFxDeleteBusinessCommand,
  parseExpenseFxDeleteBusinessAck,
  parseExpenseFxDeleteReview,
  type ExpenseFxDeleteBusinessCommand,
  type ExpenseFxDeleteReview,
  type ExpenseFxDeleteAck,
} from "./expenseFxDelete";
type BaseProposal = {
  scope: ExpenseScope;
  proposal_id: string;
  author_person_id: string;
  command_sha256: string;
  can_review: boolean;
  resolution: null | "approved" | "rejected" | "withdrawn";
  current_state:
    ExpenseFxPublishedState | { expense: null; fx: null; receipts: [] };
  admission: { commands: false; native_controls: false };
};
export type ExpenseFxProposal = BaseProposal &
  (
    | {
        format: "family.expense-fx-proposal.v1";
        original_business: ExpenseFxBusinessCommand;
      }
    | {
        format: "family.expense-fx-delete-proposal.v1";
        original_business: ExpenseFxDeleteBusinessCommand;
      }
  );
export type ExpenseFxReviewerCommand = ExpenseFxReview | ExpenseFxDeleteReview;
export type ExpenseFxReviewOriginal = {
  source_url: string;
  proposal: ExpenseFxProposal;
  command: ExpenseFxReviewerCommand;
  format:
    | "family.expense-fx-review-intent.v1"
    | "family.expense-fx-delete-review-intent.v1";
};
export type ExpenseFxReviewerAck = {
  format:
    | "family.expense-fx-review-ack.v1"
    | "family.expense-fx-delete-review-ack.v1";
  operation_id: string;
  proposal_id: string;
  decision: "approved" | "rejected";
  result: ExpenseFxAck | ExpenseFxDeleteAck;
  read_current_required: true;
};
export type ExpenseFxReviewerOutcome = {
  format:
    | "family.expense-fx-review-outcome.v1"
    | "family.expense-fx-delete-review-outcome.v1";
  current_scope: ExpenseScope;
  operation_id: string;
  proposal_id: string;
  status: "unknown" | "committed" | "cancelled" | "superseded";
  acknowledgement: ExpenseFxReviewerAck | null;
};
export type ExpenseFxProposalList = {
  format:
    "family.expense-fx-proposals.v1" | "family.expense-fx-delete-proposals.v1";
  scope: ExpenseScope;
  proposals: {
    proposal_id: string;
    expense_id: string;
    author_person_id: string;
    action: "create" | "replace" | "delete";
    command_sha256: string;
    can_review: boolean;
  }[];
  admission: { commands: false; native_controls: false };
};
function check(v: unknown): asserts v {
  if (!v) throw Error("Invalid redacted FX review evidence");
}
function fields(v: unknown, keys: string) {
  check(v && typeof v === "object" && !Array.isArray(v));
  const r = v as Record<string, unknown>;
  check(Object.keys(r).sort().join(",") === keys.split(" ").sort().join(","));
  return r;
}
function size(v: unknown, max = 524288) {
  check(new TextEncoder().encode(JSON.stringify(v)).length <= max);
}
function hash(v: unknown) {
  check(typeof v === "string" && /^[a-f0-9]{64}$/.test(v));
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
const closed = (v: unknown) =>
  check(
    same(fields(v, "commands native_controls"), {
      commands: false,
      native_controls: false,
    }),
  );
export const expenseFxIsDeleteReview = (p: ExpenseFxProposal) =>
  p.format === "family.expense-fx-delete-proposal.v1";
function current(v: unknown, trip: string, expense: string) {
  const r = fields(v, "expense fx receipts");
  if (r.expense === null) {
    check(same(r, { expense: null, fx: null, receipts: [] }));
    return;
  }
  parseExpenseFxPublishedState(r, trip, expense);
}
/** Validate only the business fields actually disclosed by SQL. No author's Auth scope is filled in. */
export function parseExpenseFxProposal(
  value: unknown,
  deletion?: boolean,
): ExpenseFxProposal {
  const p = fields(
    value,
    "format scope proposal_id author_person_id command_sha256 original_business resolution can_review current_state admission",
  );
  size(p);
  check(
    [
      "family.expense-fx-proposal.v1",
      "family.expense-fx-delete-proposal.v1",
    ].includes(p.format as string),
  );
  const del = p.format === "family.expense-fx-delete-proposal.v1";
  if (deletion !== undefined) check(del === deletion);
  const scope = parseExpenseScope(p.scope),
    id = expenseId(p.proposal_id),
    author = expenseId(p.author_person_id);
  hash(p.command_sha256);
  check(
    typeof p.can_review === "boolean" &&
      (p.resolution === null ||
        ["approved", "rejected", "withdrawn"].includes(p.resolution as string)),
  );
  closed(p.admission);
  const business = del
    ? parseExpenseFxDeleteBusinessCommand(p.original_business, scope.trip_id)
    : parseExpenseFxBusinessCommand(p.original_business, scope.trip_id);
  check(
    business.publication === "propose" &&
      business.operation_id !== id &&
      business.context.money.authority.propose,
  );
  current(p.current_state, scope.trip_id, business.expense_id);
  expenseId(author);
  return freeze(structuredClone(p) as ExpenseFxProposal);
}
export function parseExpenseFxProposalList(
  value: unknown,
  deletion?: boolean,
): ExpenseFxProposalList {
  const p = fields(value, "format scope proposals admission");
  size(p);
  check(
    [
      "family.expense-fx-proposals.v1",
      "family.expense-fx-delete-proposals.v1",
    ].includes(p.format as string),
  );
  const del = p.format === "family.expense-fx-delete-proposals.v1";
  if (deletion !== undefined) check(del === deletion);
  parseExpenseScope(p.scope);
  closed(p.admission);
  check(Array.isArray(p.proposals) && p.proposals.length <= 256);
  const ids = new Set<string>();
  for (const raw of p.proposals) {
    const e = fields(
        raw,
        "proposal_id expense_id author_person_id action command_sha256 can_review",
      ),
      id = expenseId(e.proposal_id);
    expenseId(e.expense_id);
    expenseId(e.author_person_id);
    hash(e.command_sha256);
    check(
      !ids.has(id) &&
        typeof e.can_review === "boolean" &&
        (del
          ? e.action === "delete"
          : ["create", "replace"].includes(e.action as string)),
    );
    ids.add(id);
  }
  return freeze(structuredClone(p) as ExpenseFxProposalList);
}
function source(v: unknown) {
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
}
export function parseExpenseFxReviewOriginal(
  value: unknown,
): ExpenseFxReviewOriginal {
  const p = fields(value, "format source_url command proposal");
  size(p, 1048576);
  source(p.source_url);
  const proposal = parseExpenseFxProposal(p.proposal),
    del = expenseFxIsDeleteReview(proposal),
    command = del
      ? parseExpenseFxDeleteReview(p.command)
      : parseExpenseFxReview(p.command);
  check(
    p.format ===
      (del
        ? "family.expense-fx-delete-review-intent.v1"
        : "family.expense-fx-review-intent.v1") &&
      same(command.scope, proposal.scope) &&
      command.proposal_id === proposal.proposal_id &&
      command.command_sha256 === proposal.command_sha256 &&
      proposal.resolution === null &&
      proposal.can_review,
  );
  return freeze(structuredClone(p) as ExpenseFxReviewOriginal);
}
function binding(request: ExpenseFxReviewerCommand, raw: ExpenseFxProposal) {
  const p = parseExpenseFxProposal(raw),
    del = expenseFxIsDeleteReview(p),
    r = del
      ? parseExpenseFxDeleteReview(request)
      : parseExpenseFxReview(request);
  check(
    same(r.scope, p.scope) &&
      r.proposal_id === p.proposal_id &&
      r.command_sha256 === p.command_sha256,
  );
  return { p, r, del };
}
export function parseExpenseFxReviewerAck(
  value: unknown,
  request: ExpenseFxReviewerCommand,
  proposal: ExpenseFxProposal,
): ExpenseFxReviewerAck {
  const { p, r, del } = binding(request, proposal),
    a = fields(
      value,
      "format operation_id proposal_id decision result read_current_required",
    );
  size(a);
  check(
    a.format ===
      (del
        ? "family.expense-fx-delete-review-ack.v1"
        : "family.expense-fx-review-ack.v1") &&
      a.operation_id === r.operation_id &&
      a.proposal_id === r.proposal_id &&
      a.decision === (r.accept ? "approved" : "rejected") &&
      a.read_current_required === true,
  );
  const result =
    p.format === "family.expense-fx-delete-proposal.v1"
      ? parseExpenseFxDeleteBusinessAck(
          a.result,
          p.original_business,
          p.scope.trip_id,
        )
      : parseExpenseFxBusinessAck(
          a.result,
          p.original_business,
          p.scope.trip_id,
          r.scope.person_id,
        );
  check(
    result.proposal_id === p.proposal_id &&
      result.status === (r.accept ? "committed" : "rejected"),
  );
  return freeze(structuredClone(a) as ExpenseFxReviewerAck);
}
export function parseExpenseFxReviewerOutcome(
  value: unknown,
  request: ExpenseFxReviewerCommand,
  proposal: ExpenseFxProposal,
): ExpenseFxReviewerOutcome {
  const { p, r, del } = binding(request, proposal),
    o = fields(
      value,
      "format current_scope operation_id proposal_id status acknowledgement",
    ),
    scope = parseExpenseScope(o.current_scope);
  size(o);
  check(
    o.format ===
      (del
        ? "family.expense-fx-delete-review-outcome.v1"
        : "family.expense-fx-review-outcome.v1") &&
      same({ ...r.scope, session_id: scope.session_id }, scope) &&
      o.operation_id === r.operation_id &&
      o.proposal_id === p.proposal_id &&
      ["unknown", "committed", "cancelled", "superseded"].includes(
        o.status as string,
      ),
  );
  if (o.acknowledgement === null) check(o.status !== "committed");
  else {
    check(o.status === "committed");
    parseExpenseFxReviewerAck(o.acknowledgement, r, p);
  }
  return freeze(structuredClone(o) as ExpenseFxReviewerOutcome);
}
