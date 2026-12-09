import {
  expenseId,
  expenseIdentity,
  parseExpenseScope,
  parseExpenseBusinessContext,
  type ExpenseScope,
  type ExpenseBusinessContext,
} from "./expenseContract";
import {
  parseExpensePlanningDesired,
  parseExpensePlanningState,
  type ExpensePlanningDesired,
  type ExpensePlanningState,
} from "./expensePlanning";
import type {
  ExpensePlanningContext,
  ExpensePlanningQuery,
} from "./expensePlanningContext";
import type { ExpenseClientOwner } from "./expenseCommandClient";
type Row = Record<string, any>;
export type PlanningBusiness = {
  format: "family.expense-planning-business.v1";
  trip_id: string;
  expense_id: string;
  financial: Pick<
    ExpenseBusinessContext,
    "state" | "targets" | "observation"
  > & { state: NonNullable<ExpenseBusinessContext["state"]> };
  planning: ExpensePlanningState;
  desired: ExpensePlanningDesired;
  observation: ExpensePlanningContext["observation"];
};
export type PlanningProposalContext = {
  format: "family.expense-planning-proposal-context.v1";
  scope: ExpenseScope;
  business: PlanningBusiness;
  admission: { commands: true; native_controls: false };
};
export type PlanningProposal = {
  format: "family.expense-planning-proposal.v1";
  scope: ExpenseScope;
  proposal_id: string;
  author_person_id: string;
  command_sha256: string;
  original_business: PlanningBusiness;
  resolution: null | "approved" | "rejected" | "withdrawn";
  resolution_note: string | null;
  resolved_by_person_id: string | null;
  can_review: boolean;
  current_planning: ExpensePlanningState | null;
  admission: { commands: false; native_controls: false };
};
type Common = {
  format: "family.expense-planning-governance-command.v1";
  operation_id: string;
  scope: ExpenseScope;
};
export type PlanningGovernanceCommand = Common &
  (
    | { kind: "propose"; context: PlanningProposalContext }
    | {
        kind: "review";
        proposal_id: string;
        command_sha256: string;
        accept: boolean;
        note: string | null;
      }
    | { kind: "withdraw"; proposal_id: string; command_sha256: string }
  );
export type PlanningGovernanceOriginal = {
  format: "family.expense-planning-governance-original.v1";
  source_url: string;
  command: PlanningGovernanceCommand;
  proposal: PlanningProposal | null;
};
export type PlanningGovernanceEffect = {
  format: "family.expense-planning-governance-effect.v1";
  operation_id: string;
  expense_id: string;
  trip_id: string;
  changed: boolean;
  state_before: ExpensePlanningState;
  state_after: ExpensePlanningState;
  trip_revision_after: number;
  business_sha256: string;
  read_current_required: true;
};
export type PlanningGovernanceAck = {
  format: "family.expense-planning-governance-ack.v1";
  operation_id: string;
  trip_id: string;
  kind: PlanningGovernanceCommand["kind"];
  proposal_id: string;
  expense_id: string;
  decision: "proposed" | "approved" | "rejected" | "withdrawn";
  result: PlanningGovernanceEffect | null;
  read_current_required: true;
};
export type PlanningGovernanceOutcome = {
  format: "family.expense-planning-governance-outcome.v1";
  current_scope: ExpenseScope;
  operation_id: string;
  kind: PlanningGovernanceCommand["kind"];
  status: "unknown" | "superseded" | "proposed" | "committed" | "cancelled";
  acknowledgement: PlanningGovernanceAck | null;
};
export type PlanningProposalList = {
  format: "family.expense-planning-proposals.v1";
  scope: ExpenseScope;
  pending: {
    proposal_id: string;
    expense_id: string;
    author_person_id: string;
    command_sha256: string;
  }[];
  complete: true;
};
function check(v: unknown): asserts v {
  if (!v) throw Error("Invalid retained planning governance protocol");
}
function fields(v: unknown, names: string): Row {
  check(v && typeof v === "object" && !Array.isArray(v));
  const r = v as Row,
    keys = names.split(" ");
  check(
    Object.keys(r).length === keys.length &&
      keys.every((k) => Object.prototype.hasOwnProperty.call(r, k)),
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
function hash(v: unknown) {
  check(typeof v === "string" && /^[a-f0-9]{64}$/.test(v));
}
function bounded(v: unknown) {
  check(new TextEncoder().encode(JSON.stringify(v)).length <= 786432);
}
function note(v: unknown) {
  check(
    v === null ||
      (typeof v === "string" && new TextEncoder().encode(v).length <= 20000),
  );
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
/** Data validation only. No author Auth scope or Direct permission is fabricated. */
export function parsePlanningBusiness(
  value: unknown,
  trip?: string,
): PlanningBusiness {
  const b = fields(
    value,
    "format trip_id expense_id financial planning desired observation",
  );
  bounded(b);
  check(b.format === "family.expense-planning-business.v1");
  const tid = expenseId(b.trip_id),
    eid = expenseId(b.expense_id);
  if (trip !== undefined) check(tid === expenseId(trip));
  const f = fields(b.financial, "state targets observation");
  const money = parseExpenseBusinessContext(
    {
      format: "family.expense-command-context.v1",
      expense_id: eid,
      ...f,
      authority: { direct: false, propose: false },
      admission: { dispatch: false, native_controls: false },
    },
    tid,
  );
  check(
    money.state !== null &&
      money.targets.currency_code === money.state.currency_code &&
      money.targets.reservation_id === money.state.reservation_id &&
      money.observation.currency_minor_unit === money.state.currency_minor_unit,
  );
  check(parseExpensePlanningState(b.planning).expense_id === eid);
  parseExpensePlanningDesired(b.desired);
  const o = fields(
    b.observation,
    "expense_collection_revision expense_row_sha256 fx_sha256 receipts_sha256 planning_sha256",
  );
  check(
    typeof o.expense_collection_revision === "string" &&
      /^(0|[1-9][0-9]*)$/.test(o.expense_collection_revision) &&
      o.expense_collection_revision.length <= 19 &&
      BigInt(o.expense_collection_revision) <= 9223372036854775807n,
  );
  for (const key of [
    "expense_row_sha256",
    "fx_sha256",
    "receipts_sha256",
    "planning_sha256",
  ])
    hash(o[key]);
  return freeze(structuredClone(b) as PlanningBusiness);
}
export function parsePlanningProposalContext(
  value: unknown,
): PlanningProposalContext {
  const c = fields(value, "format scope business admission");
  bounded(c);
  const scope = parseExpenseScope(c.scope);
  check(
    c.format === "family.expense-planning-proposal-context.v1" &&
      same(fields(c.admission, "commands native_controls"), {
        commands: true,
        native_controls: false,
      }),
  );
  parsePlanningBusiness(c.business, scope.trip_id);
  return freeze(structuredClone(c) as PlanningProposalContext);
}
export function parsePlanningProposal(value: unknown): PlanningProposal {
  const p = fields(
    value,
    "format scope proposal_id author_person_id command_sha256 original_business resolution resolution_note resolved_by_person_id can_review current_planning admission",
  );
  bounded(p);
  const scope = parseExpenseScope(p.scope),
    b = parsePlanningBusiness(p.original_business, scope.trip_id),
    author = expenseId(p.author_person_id);
  expenseId(p.proposal_id);
  hash(p.command_sha256);
  note(p.resolution_note);
  check(
    p.format === "family.expense-planning-proposal.v1" &&
      typeof p.can_review === "boolean" &&
      same(fields(p.admission, "commands native_controls"), {
        commands: false,
        native_controls: false,
      }),
  );
  if (p.resolution === null)
    check(p.resolution_note === null && p.resolved_by_person_id === null);
  else {
    check(["approved", "rejected", "withdrawn"].includes(p.resolution));
    const person = expenseId(p.resolved_by_person_id);
    check((p.resolution === "withdrawn") === (person === author));
  }
  if (p.can_review) check(p.resolution === null && author !== scope.person_id);
  if (p.current_planning !== null)
    check(
      parseExpensePlanningState(p.current_planning).expense_id === b.expense_id,
    );
  return freeze(structuredClone(p) as PlanningProposal);
}
export function parsePlanningGovernanceCommand(
  value: unknown,
): PlanningGovernanceCommand {
  const p = value as Row,
    kind = p?.kind;
  fields(
    value,
    kind === "propose"
      ? "format operation_id scope kind context"
      : kind === "review"
        ? "format operation_id scope kind proposal_id command_sha256 accept note"
        : "format operation_id scope kind proposal_id command_sha256",
  );
  bounded(p);
  check(p.format === "family.expense-planning-governance-command.v1");
  const scope = parseExpenseScope(p.scope),
    op = expenseId(p.operation_id);
  if (kind === "propose") {
    const c = parsePlanningProposalContext(p.context);
    check(same(c.scope, scope) && c.business.expense_id !== op);
  } else {
    check(kind === "review" || kind === "withdraw");
    check(op !== expenseId(p.proposal_id));
    hash(p.command_sha256);
    if (kind === "review") {
      check(typeof p.accept === "boolean");
      note(p.note);
    }
  }
  return freeze(structuredClone(p) as PlanningGovernanceCommand);
}
export function parsePlanningGovernanceOriginal(
  value: unknown,
): PlanningGovernanceOriginal {
  const o = fields(value, "format source_url command proposal");
  check(o.format === "family.expense-planning-governance-original.v1");
  origin(o.source_url);
  const p = parsePlanningGovernanceCommand(o.command);
  if (p.kind === "propose") check(o.proposal === null);
  else {
    const proposal = parsePlanningProposal(o.proposal);
    check(
      same(proposal.scope, p.scope) &&
        proposal.proposal_id === p.proposal_id &&
        proposal.command_sha256 === p.command_sha256 &&
        proposal.resolution === null &&
        proposal.original_business.expense_id !== p.operation_id,
    );
    if (p.kind === "review") check(proposal.can_review);
    else check(proposal.author_person_id === p.scope.person_id);
  }
  return freeze(structuredClone(o) as PlanningGovernanceOriginal);
}
export function preparePlanningProposalOriginal(
  source_url: string,
  operation_id: string,
  context: PlanningProposalContext,
): PlanningGovernanceOriginal {
  const c = parsePlanningProposalContext(context);
  return parsePlanningGovernanceOriginal({
    format: "family.expense-planning-governance-original.v1",
    source_url,
    proposal: null,
    command: {
      format: "family.expense-planning-governance-command.v1",
      operation_id,
      scope: c.scope,
      kind: "propose",
      context: c,
    },
  });
}
export function preparePlanningReviewOriginal(
  source_url: string,
  operation_id: string,
  proposal: PlanningProposal,
  accept: boolean,
  decisionNote: string | null,
): PlanningGovernanceOriginal {
  const p = parsePlanningProposal(proposal);
  return parsePlanningGovernanceOriginal({
    format: "family.expense-planning-governance-original.v1",
    source_url,
    proposal: p,
    command: {
      format: "family.expense-planning-governance-command.v1",
      operation_id,
      scope: p.scope,
      kind: "review",
      proposal_id: p.proposal_id,
      command_sha256: p.command_sha256,
      accept,
      note: decisionNote,
    },
  });
}
export function preparePlanningWithdrawalOriginal(
  source_url: string,
  operation_id: string,
  proposal: PlanningProposal,
): PlanningGovernanceOriginal {
  const p = parsePlanningProposal(proposal);
  return parsePlanningGovernanceOriginal({
    format: "family.expense-planning-governance-original.v1",
    source_url,
    proposal: p,
    command: {
      format: "family.expense-planning-governance-command.v1",
      operation_id,
      scope: p.scope,
      kind: "withdraw",
      proposal_id: p.proposal_id,
      command_sha256: p.command_sha256,
    },
  });
}
function parseEffect(
  value: unknown,
  command: PlanningGovernanceCommand,
  b: PlanningBusiness,
): PlanningGovernanceEffect {
  const e = fields(
      value,
      "format operation_id expense_id trip_id changed state_before state_after trip_revision_after business_sha256 read_current_required",
    ),
    before = parseExpensePlanningState(e.state_before),
    after = parseExpensePlanningState(e.state_after),
    changed = !same(b.planning.desired, b.desired);
  hash(e.business_sha256);
  check(
    e.format === "family.expense-planning-governance-effect.v1" &&
      e.operation_id === command.operation_id &&
      e.expense_id === b.expense_id &&
      e.trip_id === b.trip_id &&
      e.changed === changed &&
      e.read_current_required === true,
  );
  check(
    same(before, b.planning) &&
      after.expense_id === b.expense_id &&
      same(after.desired, b.desired) &&
      BigInt(after.planning_revision) ===
        BigInt(before.planning_revision) + (changed ? 1n : 0n),
  );
  check(
    typeof e.trip_revision_after === "number" &&
      Number.isSafeInteger(e.trip_revision_after) &&
      [0, 1].includes(
        e.trip_revision_after - b.financial.observation.trip_revision,
      ) &&
      (changed ||
        e.trip_revision_after === b.financial.observation.trip_revision),
  );
  return freeze(structuredClone(e) as PlanningGovernanceEffect);
}
export function parsePlanningGovernanceAck(
  value: unknown,
  original: PlanningGovernanceOriginal,
): PlanningGovernanceAck {
  const o = parsePlanningGovernanceOriginal(original),
    p = o.command,
    a = fields(
      value,
      "format operation_id trip_id kind proposal_id expense_id decision result read_current_required",
    ),
    b =
      p.kind === "propose" ? p.context.business : o.proposal!.original_business;
  check(
    a.format === "family.expense-planning-governance-ack.v1" &&
      a.operation_id === p.operation_id &&
      a.trip_id === p.scope.trip_id &&
      a.kind === p.kind &&
      a.expense_id === b.expense_id &&
      a.read_current_required === true,
  );
  expenseId(a.proposal_id);
  if (p.kind === "propose")
    check(
      a.decision === "proposed" &&
        a.result === null &&
        a.proposal_id !== p.operation_id &&
        a.proposal_id !== b.expense_id,
    );
  else {
    check(a.proposal_id === p.proposal_id);
    const decision =
      p.kind === "withdraw" ? "withdrawn" : p.accept ? "approved" : "rejected";
    check(a.decision === decision);
    if (decision === "approved") parseEffect(a.result, p, b);
    else check(a.result === null);
  }
  return freeze(structuredClone(a) as PlanningGovernanceAck);
}
export function parsePlanningGovernanceOutcome(
  value: unknown,
  original: PlanningGovernanceOriginal,
): PlanningGovernanceOutcome {
  const p = parsePlanningGovernanceOriginal(original).command,
    o = fields(
      value,
      "format current_scope operation_id kind status acknowledgement",
    ),
    scope = parseExpenseScope(o.current_scope);
  check(
    o.format === "family.expense-planning-governance-outcome.v1" &&
      o.operation_id === p.operation_id &&
      o.kind === p.kind &&
      same({ ...p.scope, session_id: scope.session_id }, scope),
  );
  check(
    ["unknown", "superseded", "proposed", "committed", "cancelled"].includes(
      o.status,
    ),
  );
  if (o.status === "proposed" || o.status === "committed") {
    parsePlanningGovernanceAck(o.acknowledgement, original);
    check((o.status === "proposed") === (p.kind === "propose"));
  } else {
    check(o.acknowledgement === null);
    if (o.status === "superseded") check(p.kind !== "propose");
  }
  return freeze(structuredClone(o) as PlanningGovernanceOutcome);
}
export function parsePlanningProposalList(
  value: unknown,
): PlanningProposalList {
  const p = fields(value, "format scope pending complete");
  parseExpenseScope(p.scope);
  check(
    p.format === "family.expense-planning-proposals.v1" &&
      p.complete === true &&
      Array.isArray(p.pending) &&
      p.pending.length <= 256,
  );
  let previous = "";
  for (const raw of p.pending) {
    const row = fields(
        raw,
        "proposal_id expense_id author_person_id command_sha256",
      ),
      id = expenseId(row.proposal_id);
    expenseId(row.expense_id);
    expenseId(row.author_person_id);
    hash(row.command_sha256);
    check(id > previous);
    previous = id;
  }
  return freeze(structuredClone(p) as PlanningProposalList);
}
export type PlanningGovernancePort = {
  context(query: ExpensePlanningQuery): Promise<unknown>;
  detail(trip: string, proposal: string): Promise<unknown>;
  list(trip: string): Promise<unknown>;
  save(command: PlanningGovernanceCommand): Promise<unknown>;
  outcome(
    command: PlanningGovernanceCommand,
    cancel: boolean,
  ): Promise<unknown>;
};
/** No default transport, native admission, automatic retry, original rebasing or
 * successor-session write. Stored outcomes remain historical evidence. */
export function createPlanningGovernanceClient(
  port: PlanningGovernancePort,
  owner: ExpenseClientOwner,
) {
  const surface = owner.surface;
  check(surface === "web");
  const capture = (
    trip: string,
    original?: PlanningGovernanceOriginal,
    successor = false,
  ) => {
    owner.assertCurrent();
    const scope = parseExpenseScope(owner.scope(trip)),
      source = origin(owner.source());
    check(owner.surface === surface && scope.trip_id === trip);
    if (original)
      check(
        source === origin(original.source_url) &&
          same(
            successor
              ? { ...original.command.scope, session_id: scope.session_id }
              : original.command.scope,
            scope,
          ),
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
  const guarded = async (call: () => Promise<unknown>, fence: () => void) => {
    try {
      fence();
      return await call();
    } finally {
      fence();
    }
  };
  return {
    async context(query: ExpensePlanningQuery) {
      fields(query, "trip_id expense_id desired");
      expenseId(query.trip_id);
      expenseId(query.expense_id);
      parseExpensePlanningDesired(query.desired);
      const q = structuredClone(query),
        { scope, fence } = capture(q.trip_id),
        c = parsePlanningProposalContext(
          await guarded(() => port.context(structuredClone(q)), fence),
        );
      check(
        same(c.scope, scope) &&
          c.business.expense_id === q.expense_id &&
          same(c.business.desired, q.desired),
      );
      fence();
      return c;
    },
    async detail(trip: string, proposal: string) {
      expenseId(trip);
      expenseId(proposal);
      const { scope, fence } = capture(trip),
        p = parsePlanningProposal(
          await guarded(() => port.detail(trip, proposal), fence),
        );
      check(same(p.scope, scope) && p.proposal_id === proposal);
      fence();
      return p;
    },
    async list(trip: string) {
      expenseId(trip);
      const { scope, fence } = capture(trip),
        p = parsePlanningProposalList(
          await guarded(() => port.list(trip), fence),
        );
      check(same(p.scope, scope));
      fence();
      return p;
    },
    async save(value: PlanningGovernanceOriginal) {
      const o = parsePlanningGovernanceOriginal(value),
        { fence } = capture(o.command.scope.trip_id, o),
        a = parsePlanningGovernanceAck(
          await guarded(() => port.save(structuredClone(o.command)), fence),
          o,
        );
      fence();
      return a;
    },
    async outcome(value: PlanningGovernanceOriginal, cancel = false) {
      check(typeof cancel === "boolean");
      const o = parsePlanningGovernanceOriginal(value),
        { scope, fence } = capture(o.command.scope.trip_id, o, true),
        result = parsePlanningGovernanceOutcome(
          await guarded(
            () => port.outcome(structuredClone(o.command), cancel),
            fence,
          ),
          o,
        );
      check(same(result.current_scope, scope));
      fence();
      return result;
    },
  };
}
