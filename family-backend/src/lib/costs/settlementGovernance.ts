import {
  expenseId,
  expenseIdentity,
  parseExpenseScope,
  type ExpenseScope,
} from "./expenseContract";
import {
  parseSettlementContext,
  parseSettlementContextQuery,
  parseSettlementMoney,
  parseSettlementBatchAck,
  type SettlementContext,
  type SettlementContextQuery,
  type SettlementBatchAck,
  type SettlementMoney,
} from "./settlementBatch";
import type { ExpenseClientOwner } from "./expenseCommandClient";
type Row = Record<string, any>;
export type SettlementProposalBusiness = Omit<
  SettlementContext,
  "format" | "scope" | "admission"
> & { format: "family.settlement-proposal-business.v1"; trip_id: string };
export type SettlementProposalContext = {
  format: "family.settlement-proposal-context.v1";
  scope: ExpenseScope;
  business: SettlementProposalBusiness;
  admission: { commands: boolean; native_controls: false };
};
export type SettlementProposal = {
  format: "family.settlement-proposal.v1";
  scope: ExpenseScope;
  proposal_id: string;
  author_person_id: string;
  command_sha256: string;
  original_business: SettlementProposalBusiness;
  resolution: null | "approved" | "rejected" | "withdrawn";
  can_review: boolean;
  current_money: SettlementMoney;
  admission: { commands: false; native_controls: false };
};
type Common = {
  format: "family.settlement-governance-command.v1";
  operation_id: string;
  scope: ExpenseScope;
};
export type SettlementGovernanceCommand = Common &
  (
    | { kind: "propose"; context: SettlementProposalContext }
    | {
        kind: "review";
        proposal_id: string;
        command_sha256: string;
        accept: boolean;
        note: string | null;
      }
    | { kind: "withdraw"; proposal_id: string; command_sha256: string }
  );
export type SettlementGovernanceAck = {
  format: "family.settlement-governance-ack.v1";
  operation_id: string;
  trip_id: string;
  kind: SettlementGovernanceCommand["kind"];
  proposal_id: string;
  mode: SettlementContext["mode"];
  decision: "proposed" | "approved" | "rejected" | "withdrawn";
  result: SettlementBatchAck | null;
  read_current_required: true;
};
export type SettlementGovernanceOriginal = {
  format: "family.settlement-governance-original.v1";
  source_url: string;
  command: SettlementGovernanceCommand;
  proposal: SettlementProposal | null;
};
export const sameSettlementGovernance = (a: unknown, b: unknown) =>
  expenseIdentity(a) === expenseIdentity(b);
function check(v: unknown): asserts v {
  if (!v) throw Error("Invalid retained settlement governance protocol");
}
function fields(v: unknown, keys: string): Row {
  check(v && typeof v === "object" && !Array.isArray(v));
  const r = v as Row;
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
function size(v: unknown, max = 262144) {
  check(new TextEncoder().encode(JSON.stringify(v)).length <= max);
}
function hash(v: unknown) {
  check(typeof v === "string" && /^[a-f0-9]{64}$/.test(v));
}
/** Shared data validation uses the actual caller's scope. It does not create an
 * author's Auth identity or confer Direct permission. The business stays scope-free. */
function dataContext(
  b: SettlementProposalBusiness,
  scope: ExpenseScope,
): SettlementContext {
  const { trip_id: _, format: __, ...body } = b;
  return parseSettlementContext({
    ...body,
    format: "family.settlement-batch-context.v1",
    scope,
    admission: {
      commands: b.money.status === "known" && b.blockers.length === 0,
      native_controls: false,
    },
  });
}
export function parseSettlementProposalBusiness(
  value: unknown,
  scope: ExpenseScope,
): SettlementProposalBusiness {
  const b = fields(
    value,
    "format trip_id mode selection metadata money transfers blockers observation",
  );
  check(
    b.format === "family.settlement-proposal-business.v1" &&
      b.trip_id === scope.trip_id,
  );
  size(b);
  dataContext(b as SettlementProposalBusiness, parseExpenseScope(scope));
  return freeze(structuredClone(b) as SettlementProposalBusiness);
}
export function parseSettlementProposalContext(
  value: unknown,
): SettlementProposalContext {
  const c = fields(value, "format scope business admission");
  size(c);
  check(c.format === "family.settlement-proposal-context.v1");
  const b = parseSettlementProposalBusiness(
      c.business,
      parseExpenseScope(c.scope),
    ),
    ctx = dataContext(b, c.scope);
  check(sameSettlementGovernance(c.admission, ctx.admission));
  return freeze(structuredClone(c) as SettlementProposalContext);
}
export function parseSettlementGovernanceCommand(
  value: unknown,
): SettlementGovernanceCommand {
  const r = value as Row,
    kind = r?.kind;
  const p = fields(
    value,
    kind === "propose"
      ? "format operation_id scope kind context"
      : kind === "review"
        ? "format operation_id scope kind proposal_id command_sha256 accept note"
        : "format operation_id scope kind proposal_id command_sha256",
  );
  size(p);
  check(p.format === "family.settlement-governance-command.v1");
  expenseId(p.operation_id);
  const scope = parseExpenseScope(p.scope);
  if (kind === "propose") {
    const c = parseSettlementProposalContext(p.context);
    check(sameSettlementGovernance(c.scope, scope) && c.admission.commands);
  } else {
    check(kind === "review" || kind === "withdraw");
    check(expenseId(p.proposal_id) !== p.operation_id);
    hash(p.command_sha256);
    if (kind === "review")
      check(
        typeof p.accept === "boolean" &&
          (p.note === null ||
            (typeof p.note === "string" &&
              new TextEncoder().encode(p.note).length <= 20000)),
      );
  }
  return freeze(structuredClone(p) as SettlementGovernanceCommand);
}
export function parseSettlementProposal(value: unknown): SettlementProposal {
  const p = fields(
    value,
    "format scope proposal_id author_person_id command_sha256 original_business resolution can_review current_money admission",
  );
  size(p, 524288);
  check(p.format === "family.settlement-proposal.v1");
  const s = parseExpenseScope(p.scope),
    b = parseSettlementProposalBusiness(p.original_business, s);
  expenseId(p.proposal_id);
  expenseId(p.author_person_id);
  hash(p.command_sha256);
  check(
    p.resolution === null ||
      ["approved", "rejected", "withdrawn"].includes(p.resolution),
  );
  check(
    typeof p.can_review === "boolean" &&
      (!p.can_review ||
        (p.resolution === null && p.author_person_id !== s.person_id)),
  );
  check(
    sameSettlementGovernance(p.admission, {
      commands: false,
      native_controls: false,
    }),
  );
  parseSettlementMoney(p.current_money);
  return freeze(structuredClone(p) as SettlementProposal);
}
export function parseSettlementProposals(value: unknown) {
  const p = fields(value, "format scope proposals admission");
  size(p, 524288);
  check(p.format === "family.settlement-proposals.v1");
  parseExpenseScope(p.scope);
  check(
    sameSettlementGovernance(p.admission, {
      commands: false,
      native_controls: false,
    }),
  );
  check(Array.isArray(p.proposals) && p.proposals.length <= 256);
  const ids = new Set<string>();
  for (const raw of p.proposals) {
    const q = fields(
      raw,
      "proposal_id mode author_person_id command_sha256 can_review",
    );
    check(!ids.has(expenseId(q.proposal_id)));
    ids.add(q.proposal_id);
    expenseId(q.author_person_id);
    hash(q.command_sha256);
    check(
      ["quick", "all"].includes(q.mode) && typeof q.can_review === "boolean",
    );
  }
  return freeze(structuredClone(p)) as Readonly<{
    format: "family.settlement-proposals.v1";
    scope: ExpenseScope;
    proposals: readonly Row[];
    admission: { commands: false; native_controls: false };
  }>;
}
export function parseSettlementGovernanceAck(
  value: unknown,
  command?: SettlementGovernanceCommand,
  proposal?: SettlementProposal,
): SettlementGovernanceAck {
  const a = fields(
    value,
    "format operation_id trip_id kind proposal_id mode decision result read_current_required",
  );
  size(a, 1048576);
  check(
    a.format === "family.settlement-governance-ack.v1" &&
      a.read_current_required === true,
  );
  for (const k of ["operation_id", "trip_id", "proposal_id"]) expenseId(a[k]);
  check(a.operation_id !== a.proposal_id && ["quick", "all"].includes(a.mode));
  check(
    (a.kind === "propose" && a.decision === "proposed") ||
      (a.kind === "review" && ["approved", "rejected"].includes(a.decision)) ||
      (a.kind === "withdraw" && a.decision === "withdrawn"),
  );
  if (a.decision === "approved") {
    const result = parseSettlementBatchAck(a.result);
    check(
      result.trip_id === a.trip_id &&
        result.mode === a.mode &&
        result.operation_id !== a.operation_id,
    );
  } else check(a.result === null);
  if (command) {
    const p = parseSettlementGovernanceCommand(command);
    check(
      a.operation_id === p.operation_id &&
        a.trip_id === p.scope.trip_id &&
        a.kind === p.kind,
    );
    if (p.kind === "propose") check(a.mode === p.context.business.mode);
    else {
      check(a.proposal_id === p.proposal_id);
      if (p.kind === "review")
        check(a.decision === (p.accept ? "approved" : "rejected"));
      if (proposal) {
        const q = parseSettlementProposal(proposal);
        check(
          q.proposal_id === p.proposal_id &&
            q.command_sha256 === p.command_sha256 &&
            sameSettlementGovernance(q.scope, p.scope) &&
            a.mode === q.original_business.mode,
        );
        if (a.decision === "approved")
          parseSettlementBatchAck(a.result, {
            format: "family.settlement-batch-command.v1",
            operation_id: a.result.operation_id,
            scope: p.scope,
            context: dataContext(q.original_business, p.scope),
          });
      }
    }
  }
  return freeze(structuredClone(a) as SettlementGovernanceAck);
}
export function parseSettlementGovernanceOutcome(
  value: unknown,
  command: SettlementGovernanceCommand,
  proposal?: SettlementProposal,
) {
  const p = parseSettlementGovernanceCommand(command),
    r = fields(
      value,
      "format current_scope operation_id kind status acknowledgement",
    ),
    s = parseExpenseScope(r.current_scope);
  check(
    r.format === "family.settlement-governance-outcome.v1" &&
      r.operation_id === p.operation_id &&
      r.kind === p.kind &&
      sameSettlementGovernance(s, { ...p.scope, session_id: s.session_id }),
  );
  check(
    [
      "unknown",
      "cancelled",
      ...(p.kind === "propose" ? ["proposed"] : ["committed", "superseded"]),
    ].includes(r.status),
  );
  if (["committed", "proposed"].includes(r.status))
    parseSettlementGovernanceAck(r.acknowledgement, p, proposal);
  else check(r.acknowledgement === null);
  return freeze(structuredClone(r)) as Readonly<{
    format: "family.settlement-governance-outcome.v1";
    current_scope: ExpenseScope;
    operation_id: string;
    kind: SettlementGovernanceCommand["kind"];
    status: "unknown" | "cancelled" | "proposed" | "committed" | "superseded";
    acknowledgement: SettlementGovernanceAck | null;
  }>;
}
function source(value: unknown) {
  check(typeof value === "string" && value.length <= 2048);
  const u = new URL(value);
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
export function parseSettlementGovernanceOriginal(
  value: unknown,
): SettlementGovernanceOriginal {
  const o = fields(value, "format source_url command proposal");
  check(o.format === "family.settlement-governance-original.v1");
  source(o.source_url);
  size(o, 2097152);
  const p = parseSettlementGovernanceCommand(o.command);
  if (p.kind === "propose") check(o.proposal === null);
  else {
    const q = parseSettlementProposal(o.proposal);
    check(
      q.proposal_id === p.proposal_id &&
        q.command_sha256 === p.command_sha256 &&
        sameSettlementGovernance(q.scope, p.scope) &&
        q.resolution === null,
    );
    if (p.kind === "review") check(q.can_review);
    else check(q.author_person_id === p.scope.person_id);
  }
  return freeze(structuredClone(o) as SettlementGovernanceOriginal);
}
export type SettlementGovernancePort = {
  context(query: SettlementContextQuery): Promise<unknown>;
  list(trip: string): Promise<unknown>;
  detail(trip: string, proposal: string): Promise<unknown>;
  save(command: SettlementGovernanceCommand): Promise<unknown>;
  outcome(
    command: SettlementGovernanceCommand,
    cancel: boolean,
  ): Promise<unknown>;
};
/** Host retention must precede dispatch. This client never rebuilds or retries an
 * original automatically; matching successor sign-ins may only inspect/cancel. */
export function createSettlementGovernanceClient(
  port: SettlementGovernancePort,
  owner: ExpenseClientOwner,
) {
  const surface = owner.surface;
  check(["web", "native"].includes(surface));
  const capture = (
    trip: string,
    original?: SettlementGovernanceOriginal,
    successor = false,
  ) => {
    owner.assertCurrent();
    const url = source(owner.source()),
      scope = parseExpenseScope(owner.scope(trip));
    check(scope.trip_id === trip && owner.surface === surface);
    if (original)
      check(
        url === source(original.source_url) &&
          sameSettlementGovernance(
            scope,
            successor
              ? { ...original.command.scope, session_id: scope.session_id }
              : original.command.scope,
          ),
      );
    return () => {
      owner.assertCurrent();
      check(
        source(owner.source()) === url &&
          owner.surface === surface &&
          sameSettlementGovernance(owner.scope(trip), scope),
      );
    };
  };
  const guarded = async <T>(work: () => Promise<T>, fence: () => void) => {
    try {
      return await work();
    } finally {
      fence();
    }
  };
  const original = (
    command: SettlementGovernanceCommand,
    proposal: SettlementProposal | null,
  ) =>
    parseSettlementGovernanceOriginal({
      format: "family.settlement-governance-original.v1",
      source_url: owner.source(),
      command,
      proposal,
    });
  return Object.freeze({
    async prepare(query: SettlementContextQuery, operation: string) {
      const q = parseSettlementContextQuery(query);
      expenseId(operation);
      const fence = capture(q.trip_id),
        c = parseSettlementProposalContext(
          await guarded(() => port.context(q), fence),
        );
      check(
        sameSettlementGovernance(c.scope, owner.scope(q.trip_id)) &&
          c.business.mode === q.mode &&
          sameSettlementGovernance(c.business.selection, q.selection) &&
          sameSettlementGovernance(c.business.metadata, q.metadata),
      );
      return original(
        {
          format: "family.settlement-governance-command.v1",
          operation_id: operation,
          scope: c.scope,
          kind: "propose",
          context: c,
        },
        null,
      );
    },
    async list(trip: string) {
      expenseId(trip);
      const fence = capture(trip),
        q = parseSettlementProposals(
          await guarded(() => port.list(trip), fence),
        );
      check(sameSettlementGovernance(q.scope, owner.scope(trip)));
      return q;
    },
    async detail(trip: string, proposal: string) {
      expenseId(trip);
      expenseId(proposal);
      const fence = capture(trip),
        q = parseSettlementProposal(
          await guarded(() => port.detail(trip, proposal), fence),
        );
      check(
        q.proposal_id === proposal &&
          sameSettlementGovernance(q.scope, owner.scope(trip)),
      );
      return q;
    },
    prepareDecision(
      raw: SettlementProposal,
      operation: string,
      choice: { accept: boolean; note: string | null } | null,
    ) {
      const q = parseSettlementProposal(raw),
        fence = capture(q.scope.trip_id);
      check(sameSettlementGovernance(q.scope, owner.scope(q.scope.trip_id)));
      const common = {
        format: "family.settlement-governance-command.v1" as const,
        operation_id: expenseId(operation),
        scope: q.scope,
        proposal_id: q.proposal_id,
        command_sha256: q.command_sha256,
      };
      const o = original(
        choice === null
          ? { ...common, kind: "withdraw" }
          : ({
              ...common,
              kind: "review",
              ...fields(choice, "accept note"),
            } as SettlementGovernanceCommand),
        q,
      );
      fence();
      return o;
    },
    async dispatch(value: unknown) {
      const o = parseSettlementGovernanceOriginal(value),
        fence = capture(o.command.scope.trip_id, o);
      return parseSettlementGovernanceAck(
        await guarded(() => port.save(o.command), fence),
        o.command,
        o.proposal ?? undefined,
      );
    },
    async inspect(value: unknown, cancel = false) {
      check(typeof cancel === "boolean");
      const o = parseSettlementGovernanceOriginal(value),
        fence = capture(o.command.scope.trip_id, o, true),
        result = parseSettlementGovernanceOutcome(
          await guarded(() => port.outcome(o.command, cancel), fence),
          o.command,
          o.proposal ?? undefined,
        );
      check(
        sameSettlementGovernance(
          result.current_scope,
          owner.scope(o.command.scope.trip_id),
        ),
      );
      return result;
    },
  });
}
