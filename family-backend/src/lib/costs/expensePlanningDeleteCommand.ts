import {
  expenseId,
  expenseIdentity,
  parseExpenseScope,
  type ExpenseScope,
  type ExpenseContext,
} from "./expenseContract";
import { parseExpenseFxDeleteBusinessContext } from "./expenseFxDelete";
import { parseExpensePlanningState } from "./expensePlanning";
import {
  parseExpensePlanningDeleteOriginal,
  type ExpensePlanningDeleteOriginal,
  type ExpensePlanningDeleteContext,
} from "./expensePlanningDeleteContext";
import type { ExpenseClientOwner } from "./expenseCommandClient";

export type ExpensePlanningDeleteCommand =
  ExpensePlanningDeleteOriginal["command"];
export type ExpensePlanningDeleteReview = {
  format: "family.expense-fx-delete-review.v2";
  operation_id: string;
  scope: ExpenseScope;
  proposal_id: string;
  command_sha256: string;
  decision: "approve" | "reject" | "withdraw";
  note: string | null;
};
export type ExpensePlanningDeleteBusinessContext = Omit<
  ExpensePlanningDeleteContext,
  "money" | "admission"
> & {
  money: Omit<ExpenseContext, "scope" | "authority" | "admission">;
};
export type ExpensePlanningDeleteProposal = {
  format: "family.expense-fx-delete-proposal.v2";
  proposal_id: string;
  expense_id: string;
  trip_id: string;
  author_person_id: string;
  recorded_at: string;
  command_sha256: string;
  current_scope: ExpenseScope;
  context: ExpensePlanningDeleteBusinessContext;
  resolution: {
    decision: "approved" | "rejected" | "withdrawn";
    review_id: string;
  } | null;
  can_review: boolean;
  can_withdraw: boolean;
};
export type ExpensePlanningDeleteReviewOriginal = {
  format: "family.expense-fx-delete-review-intent.v2";
  source_url: string;
  command: ExpensePlanningDeleteReview;
  proposal: ExpensePlanningDeleteProposal;
};
export type ExpensePlanningDeleteAnyOriginal =
  ExpensePlanningDeleteOriginal | ExpensePlanningDeleteReviewOriginal;
export type ExpensePlanningDeleteAck = {
  format: "family.expense-fx-delete-ack.v2";
  operation_id: string;
  expense_id: string;
  trip_id: string;
  status: "committed" | "proposed";
  proposal_id: string | null;
  command_sha256: string;
  context_sha256: string;
  removed: boolean;
  trip_revision_after: number;
  collection_revision_after: string;
  read_current_required: true;
};
export type ExpensePlanningDeleteReviewAck = Omit<
  ExpensePlanningDeleteAck,
  "format" | "status" | "proposal_id"
> & {
  format: "family.expense-fx-delete-review-ack.v2";
  proposal_id: string;
  proposal_sha256: string;
  decision: "approved" | "rejected" | "withdrawn";
};
export type ExpensePlanningDeleteOutcome = {
  format: "family.expense-fx-delete-outcome.v2";
  current_scope: ExpenseScope;
  operation_id: string;
  expense_id: string;
  status: "unknown" | "committed" | "proposed" | "cancelled";
  acknowledgement:
    ExpensePlanningDeleteAck | ExpensePlanningDeleteReviewAck | null;
};
export type ExpensePlanningDeleteProposalQuery = {
  trip_id: string;
  proposal_id: string;
};
export type ExpensePlanningDeleteProposals = {
  format: "family.expense-fx-delete-proposals.v2";
  current_scope: ExpenseScope;
  proposals: ExpensePlanningDeleteProposal[];
};
export type ExpensePlanningDeletePort = {
  save(p: ExpensePlanningDeleteCommand): Promise<unknown>;
  review(p: ExpensePlanningDeleteReview): Promise<unknown>;
  outcome(
    p: ExpensePlanningDeleteCommand | ExpensePlanningDeleteReview,
    cancel: boolean,
  ): Promise<unknown>;
  proposal(q: ExpensePlanningDeleteProposalQuery): Promise<unknown>;
  proposals(trip: string): Promise<unknown>;
};
function check(v: unknown): asserts v {
  if (!v)
    throw Error("Invalid planning-aware removal command, response or owner");
}
function fields(v: unknown, names: string) {
  check(v && typeof v === "object" && !Array.isArray(v));
  const r = v as Record<string, unknown>;
  check(Object.keys(r).sort().join(",") === names.split(" ").sort().join(","));
  return r;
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
function retained<T>(v: unknown): T {
  return freeze(structuredClone(v) as T);
}
function size(v: unknown, max = 786432) {
  check(new TextEncoder().encode(JSON.stringify(v)).length <= max);
}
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
function hash(v: unknown) {
  check(typeof v === "string" && /^[a-f0-9]{64}$/.test(v));
}
function revision(v: unknown) {
  check(
    typeof v === "string" &&
      /^(0|[1-9][0-9]{0,18})$/.test(v) &&
      BigInt(v) <= 9223372036854775807n,
  );
  return BigInt(v);
}
function time(v: unknown, micro = false) {
  check(
    typeof v === "string" &&
      (micro
        ? /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/
        : /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|\+00:00)$/
      ).test(v) &&
      +v.slice(0, 4) > 0 &&
      Number.isFinite(Date.parse(v)) &&
      new Date(v).toISOString().slice(0, 19) === v.slice(0, 19),
  );
}
/** Pure syntax projection only. The retained command remains v2 and is never sent to a v1 writer. */
export function parseExpensePlanningDeleteCommand(
  v: unknown,
): ExpensePlanningDeleteCommand {
  return parseExpensePlanningDeleteOriginal({
    format: "family.expense-fx-delete-intent.v2",
    source_url: "https://validation.invalid",
    command: v,
  }).command;
}
export function parseExpensePlanningDeleteReview(
  v: unknown,
): ExpensePlanningDeleteReview {
  const p = fields(
    v,
    "format operation_id scope proposal_id command_sha256 decision note",
  );
  size(p);
  check(p.format === "family.expense-fx-delete-review.v2");
  check(expenseId(p.operation_id) !== expenseId(p.proposal_id));
  parseExpenseScope(p.scope);
  hash(p.command_sha256);
  check(
    ["approve", "reject", "withdraw"].includes(p.decision as string) &&
      (p.note === null ||
        (typeof p.note === "string" &&
          new TextEncoder().encode(p.note).length <= 2000)),
  );
  return retained(p);
}
export function parseExpensePlanningDeleteBusinessContext(
  v: unknown,
  trip: string,
): ExpensePlanningDeleteBusinessContext {
  const c = fields(
      v,
      "format money fx_state receipts planning planning_provenance observation",
    ),
    m = fields(c.money, "format expense_id state targets observation"),
    o = fields(
      c.observation,
      "fx_sha256 receipts_sha256 expense_collection_revision expense_row_sha256 planning_sha256 planning_row_sha256",
    );
  size(c, 524288);
  expenseId(trip);
  check(c.format === "family.expense-fx-delete-context.v2");
  // False syntax sentinels only, discarded after validation. No Auth scope or authority is invented.
  parseExpenseFxDeleteBusinessContext(
    {
      format: "family.expense-fx-delete-context.v1",
      money: {
        ...m,
        authority: { direct: false, propose: false },
        admission: { dispatch: false, native_controls: false },
      },
      fx_state: c.fx_state,
      receipts: c.receipts,
      observation: {
        fx_sha256: o.fx_sha256,
        receipts_sha256: o.receipts_sha256,
      },
      admission: { commands: false, native_controls: false },
    },
    trip,
  );
  const planning = parseExpensePlanningState(c.planning);
  check(planning.expense_id === m.expense_id);
  if (planning.planning_revision === "0") check(c.planning_provenance === null);
  else {
    const p = fields(c.planning_provenance, "updated_by_person_id updated_at");
    if (p.updated_by_person_id !== null) expenseId(p.updated_by_person_id);
    time(p.updated_at, true);
  }
  revision(o.expense_collection_revision);
  for (const key of [
    "expense_row_sha256",
    "planning_sha256",
    "planning_row_sha256",
  ])
    hash(o[key]);
  return retained(c);
}
export function parseExpensePlanningDeleteProposalQuery(
  v: unknown,
): ExpensePlanningDeleteProposalQuery {
  const q = fields(v, "trip_id proposal_id");
  return freeze({
    trip_id: expenseId(q.trip_id),
    proposal_id: expenseId(q.proposal_id),
  });
}
export function parseExpensePlanningDeleteProposal(
  v: unknown,
  query: ExpensePlanningDeleteProposalQuery,
): ExpensePlanningDeleteProposal {
  const q = parseExpensePlanningDeleteProposalQuery(query),
    p = fields(
      v,
      "format proposal_id expense_id trip_id author_person_id recorded_at command_sha256 current_scope context resolution can_review can_withdraw",
    );
  size(p);
  const scope = parseExpenseScope(p.current_scope),
    c = parseExpensePlanningDeleteBusinessContext(p.context, q.trip_id);
  check(
    p.format === "family.expense-fx-delete-proposal.v2" &&
      p.proposal_id === q.proposal_id &&
      p.trip_id === q.trip_id &&
      scope.trip_id === q.trip_id &&
      p.expense_id === c.money.expense_id,
  );
  expenseId(p.author_person_id);
  time(p.recorded_at);
  hash(p.command_sha256);
  check(
    typeof p.can_review === "boolean" && typeof p.can_withdraw === "boolean",
  );
  if (p.resolution !== null) {
    const r = fields(p.resolution, "decision review_id");
    expenseId(r.review_id);
    check(
      ["approved", "rejected", "withdrawn"].includes(r.decision as string) &&
        !p.can_review &&
        !p.can_withdraw,
    );
  }
  if (p.can_withdraw) check(p.author_person_id === scope.person_id);
  return retained(p);
}
export function parseExpensePlanningDeleteReviewOriginal(
  v: unknown,
): ExpensePlanningDeleteReviewOriginal {
  const p = fields(v, "format source_url command proposal");
  size(p);
  check(p.format === "family.expense-fx-delete-review-intent.v2");
  origin(p.source_url);
  const cmd = parseExpensePlanningDeleteReview(p.command),
    proposal = parseExpensePlanningDeleteProposal(p.proposal, {
      trip_id: cmd.scope.trip_id,
      proposal_id: cmd.proposal_id,
    });
  check(
    same(cmd.scope, proposal.current_scope) &&
      cmd.command_sha256 === proposal.command_sha256 &&
      proposal.resolution === null &&
      (cmd.decision === "withdraw"
        ? proposal.can_withdraw
        : proposal.can_review),
  );
  return retained(p);
}
export function prepareExpensePlanningDeleteReviewOriginal(input: {
  source_url: string;
  operation_id: string;
  decision: ExpensePlanningDeleteReview["decision"];
  note: string | null;
  proposal: ExpensePlanningDeleteProposal;
}): ExpensePlanningDeleteReviewOriginal {
  const { proposal } = input;
  return parseExpensePlanningDeleteReviewOriginal({
    format: "family.expense-fx-delete-review-intent.v2",
    source_url: input.source_url,
    proposal,
    command: {
      format: "family.expense-fx-delete-review.v2",
      operation_id: input.operation_id,
      scope: proposal.current_scope,
      proposal_id: proposal.proposal_id,
      command_sha256: proposal.command_sha256,
      decision: input.decision,
      note: input.note,
    },
  });
}
function ackBase(
  a: Record<string, unknown>,
  operation: string,
  expense: string,
  trip: string,
) {
  check(
    a.operation_id === operation &&
      a.expense_id === expense &&
      a.trip_id === trip &&
      a.read_current_required === true &&
      typeof a.trip_revision_after === "number" &&
      Number.isSafeInteger(a.trip_revision_after) &&
      a.trip_revision_after >= 0,
  );
  hash(a.command_sha256);
  hash(a.context_sha256);
  revision(a.collection_revision_after);
}
/** SQL computes content hashes; the client treats them as opaque digests and binds response identities and state transitions. */
export function parseExpensePlanningDeleteAck(
  v: unknown,
  command: ExpensePlanningDeleteCommand,
): ExpensePlanningDeleteAck {
  const p = parseExpensePlanningDeleteCommand(command),
    a = fields(
      v,
      "format operation_id expense_id trip_id status proposal_id command_sha256 context_sha256 removed trip_revision_after collection_revision_after read_current_required",
    ),
    direct = p.publication === "direct";
  ackBase(a, p.operation_id, p.expense_id, p.scope.trip_id);
  check(
    a.format === "family.expense-fx-delete-ack.v2" &&
      a.status === (direct ? "committed" : "proposed") &&
      a.removed === direct &&
      a.trip_revision_after ===
        p.context.money.observation.trip_revision + (direct ? 1 : 0),
  );
  if (direct)
    check(
      a.proposal_id === null &&
        revision(a.collection_revision_after) >
          revision(p.context.observation.expense_collection_revision),
    );
  else {
    expenseId(a.proposal_id);
    check(
      a.collection_revision_after ===
        p.context.observation.expense_collection_revision,
    );
  }
  return retained(a);
}
export function parseExpensePlanningDeleteReviewAck(
  v: unknown,
  original: ExpensePlanningDeleteReviewOriginal,
): ExpensePlanningDeleteReviewAck {
  const p = parseExpensePlanningDeleteReviewOriginal(original),
    cmd = p.command,
    c = p.proposal.context,
    a = fields(
      v,
      "format operation_id expense_id trip_id proposal_id decision command_sha256 proposal_sha256 context_sha256 removed trip_revision_after collection_revision_after read_current_required",
    ),
    approve = cmd.decision === "approve";
  ackBase(a, cmd.operation_id, p.proposal.expense_id, cmd.scope.trip_id);
  check(
    a.format === "family.expense-fx-delete-review-ack.v2" &&
      a.proposal_id === cmd.proposal_id &&
      a.proposal_sha256 === cmd.command_sha256 &&
      a.decision ===
        (
          {
            approve: "approved",
            reject: "rejected",
            withdraw: "withdrawn",
          } as const
        )[cmd.decision] &&
      a.removed === approve,
  );
  check(
    typeof a.trip_revision_after === "number" &&
      (approve
        ? a.trip_revision_after === c.money.observation.trip_revision + 1
        : a.trip_revision_after >= c.money.observation.trip_revision),
  );
  check(
    approve
      ? revision(a.collection_revision_after) >
          revision(c.observation.expense_collection_revision)
      : revision(a.collection_revision_after) >=
          revision(c.observation.expense_collection_revision),
  );
  return retained(a);
}
function original(
  v: ExpensePlanningDeleteAnyOriginal,
): ExpensePlanningDeleteAnyOriginal {
  return v?.format === "family.expense-fx-delete-review-intent.v2"
    ? parseExpensePlanningDeleteReviewOriginal(v)
    : parseExpensePlanningDeleteOriginal(v);
}
export function parseExpensePlanningDeleteOutcome(
  v: unknown,
  value: ExpensePlanningDeleteAnyOriginal,
): ExpensePlanningDeleteOutcome {
  const p = original(value),
    cmd = p.command,
    o = fields(
      v,
      "format current_scope operation_id expense_id status acknowledgement",
    ),
    scope = parseExpenseScope(o.current_scope),
    review = p.format === "family.expense-fx-delete-review-intent.v2",
    expense = review ? p.proposal.expense_id : p.command.expense_id;
  check(
    o.format === "family.expense-fx-delete-outcome.v2" &&
      o.operation_id === cmd.operation_id &&
      o.expense_id === expense &&
      same({ ...cmd.scope, session_id: scope.session_id }, scope) &&
      ["unknown", "committed", "proposed", "cancelled"].includes(
        o.status as string,
      ),
  );
  if (o.status === "unknown" || o.status === "cancelled")
    check(o.acknowledgement === null);
  else if (review) {
    check(o.status === "committed");
    parseExpensePlanningDeleteReviewAck(o.acknowledgement, p);
  } else
    check(
      parseExpensePlanningDeleteAck(o.acknowledgement, p.command).status ===
        o.status,
    );
  return retained(o);
}
export function parseExpensePlanningDeleteProposals(
  v: unknown,
  trip: string,
): ExpensePlanningDeleteProposals {
  expenseId(trip);
  const p = fields(v, "format current_scope proposals"),
    scope = parseExpenseScope(p.current_scope);
  size(p, 8388608);
  check(
    p.format === "family.expense-fx-delete-proposals.v2" &&
      scope.trip_id === trip &&
      Array.isArray(p.proposals) &&
      p.proposals.length <= 256,
  );
  const seen = new Set<string>();
  for (const raw of p.proposals) {
    check(raw && typeof raw === "object");
    const q = raw as Record<string, unknown>,
      item = parseExpensePlanningDeleteProposal(q, {
        trip_id: trip,
        proposal_id: expenseId(q.proposal_id),
      });
    check(
      !seen.has(item.proposal_id) &&
        item.resolution === null &&
        same(item.current_scope, scope),
    );
    seen.add(item.proposal_id);
  }
  return retained(p);
}
/** Web-only explicit commands. No default transport, hidden retry, rebasing, queue or journal admission. */
export function createExpensePlanningDeleteCommandClient(
  port: ExpensePlanningDeletePort,
  owner: ExpenseClientOwner,
) {
  const surface = owner.surface;
  check(surface === "web");
  const capture = (
    trip: string,
    p?: ExpensePlanningDeleteAnyOriginal,
    successor = false,
  ) => {
    owner.assertCurrent();
    const source = origin(owner.source()),
      scope = parseExpenseScope(owner.scope(trip));
    check(
      owner.surface === surface &&
        scope.trip_id === trip &&
        (!p ||
          (source === origin(p.source_url) &&
            same(
              successor
                ? { ...p.command.scope, session_id: scope.session_id }
                : p.command.scope,
              scope,
            ))),
    );
    return {
      scope,
      fence: () => {
        owner.assertCurrent();
        check(
          owner.surface === surface &&
            source === origin(owner.source()) &&
            same(scope, parseExpenseScope(owner.scope(trip))),
        );
      },
    };
  };
  const run = async <T>(
    request: () => Promise<unknown>,
    fence: () => void,
    parse: (raw: unknown) => T,
  ) => {
    let raw: unknown;
    try {
      fence();
      raw = await request();
    } finally {
      fence();
    }
    const result = parse(raw);
    fence();
    return result;
  };
  return {
    async save(value: ExpensePlanningDeleteOriginal) {
      const p = parseExpensePlanningDeleteOriginal(value),
        { fence } = capture(p.command.scope.trip_id, p);
      return run(
        () => port.save(p.command),
        fence,
        (raw) => parseExpensePlanningDeleteAck(raw, p.command),
      );
    },
    async review(value: ExpensePlanningDeleteReviewOriginal) {
      const p = parseExpensePlanningDeleteReviewOriginal(value),
        { fence } = capture(p.command.scope.trip_id, p);
      return run(
        () => port.review(p.command),
        fence,
        (raw) => parseExpensePlanningDeleteReviewAck(raw, p),
      );
    },
    async outcome(value: ExpensePlanningDeleteAnyOriginal, cancel = false) {
      check(typeof cancel === "boolean");
      const p = original(value),
        { scope, fence } = capture(p.command.scope.trip_id, p, true);
      return run(
        () => port.outcome(p.command, cancel),
        fence,
        (raw) => {
          const o = parseExpensePlanningDeleteOutcome(raw, p);
          check(same(o.current_scope, scope));
          return o;
        },
      );
    },
    async proposal(query: ExpensePlanningDeleteProposalQuery) {
      const q = parseExpensePlanningDeleteProposalQuery(query),
        { scope, fence } = capture(q.trip_id);
      return run(
        () => port.proposal(q),
        fence,
        (raw) => {
          const p = parseExpensePlanningDeleteProposal(raw, q);
          check(same(p.current_scope, scope));
          return p;
        },
      );
    },
    async proposals(trip: string) {
      expenseId(trip);
      const { scope, fence } = capture(trip);
      return run(
        () => port.proposals(trip),
        fence,
        (raw) => {
          const p = parseExpensePlanningDeleteProposals(raw, trip);
          check(same(p.current_scope, scope));
          return p;
        },
      );
    },
  };
}
