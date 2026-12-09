import {
  expenseId,
  expenseIdentity,
  parseExpenseScope,
  type ExpenseScope,
} from "./expenseContract";
import {
  parsePaymentContext,
  parsePaymentAck,
  type PaymentContext,
  type PaymentDesired,
  type PaymentAck,
  type PaymentCommand,
} from "./paymentCommand";
import {
  parseExactPaymentState,
  type ExactPaymentState,
} from "./settlementSnapshot";
import type { ExpenseClientOwner } from "./expenseCommandClient";
type Row = Record<string, any>;
export type PaymentProposalBusiness = {
  format: "family.payment-proposal-business.v1";
  trip_id: string;
  payment_id: string;
  action: PaymentCommand["action"];
  desired: PaymentDesired | null;
  state: PaymentContext["state"];
  observation: PaymentContext["observation"];
};
export type PaymentProposalContext = {
  format: "family.payment-proposal-context.v1";
  scope: ExpenseScope;
  business: PaymentProposalBusiness;
  admission: { commands: true; native_controls: false };
};
export type PaymentProposal = {
  format: "family.payment-proposal.v1";
  scope: ExpenseScope;
  proposal_id: string;
  author_person_id: string;
  command_sha256: string;
  original_business: PaymentProposalBusiness;
  resolution: null | "approved" | "rejected" | "withdrawn";
  can_review: boolean;
  current_state: ExactPaymentState | null;
  admission: { commands: false; native_controls: false };
};
type Common = {
  format: "family.payment-governance-command.v1";
  operation_id: string;
  scope: ExpenseScope;
};
export type PaymentGovernanceCommand = Common &
  (
    | { kind: "propose"; context: PaymentProposalContext }
    | {
        kind: "review";
        proposal_id: string;
        command_sha256: string;
        accept: boolean;
        note: string | null;
      }
    | { kind: "withdraw"; proposal_id: string; command_sha256: string }
  );
export type PaymentGovernanceAck = {
  format: "family.payment-governance-ack.v1";
  operation_id: string;
  trip_id: string;
  kind: PaymentGovernanceCommand["kind"];
  proposal_id: string;
  payment_id: string;
  decision: "proposed" | "approved" | "rejected" | "withdrawn";
  result: PaymentAck | null;
  read_current_required: true;
};
export type PaymentGovernanceOriginal = {
  format: "family.payment-governance-original.v1";
  source_url: string;
  command: PaymentGovernanceCommand;
  proposal: PaymentProposal | null;
};
export const samePaymentGovernance = (a: unknown, b: unknown) =>
  expenseIdentity(a) === expenseIdentity(b);
function check(v: unknown): asserts v {
  if (!v) throw Error("Invalid retained payment governance protocol");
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
function size(v: unknown, max = 131072) {
  check(new TextEncoder().encode(JSON.stringify(v)).length <= max);
}
function hash(v: unknown) {
  check(typeof v === "string" && /^[a-f0-9]{64}$/.test(v));
}
/** Shared data validation uses the actual caller's scope. It does not create an
 * author's Auth identity or confer Direct permission. The business stays scope-free. */
function dataContext(
  b: PaymentProposalBusiness,
  scope: ExpenseScope,
): PaymentContext {
  return parsePaymentContext({
    format: "family.payment-context.v1",
    scope,
    payment_id: b.payment_id,
    state: b.state,
    desired: b.desired,
    observation: b.observation,
    authority: { direct: true, propose: false },
    admission: { commands: true, native_controls: false },
  });
}
export function parsePaymentProposalBusiness(
  value: unknown,
  scope: ExpenseScope,
): PaymentProposalBusiness {
  const b = fields(
    value,
    "format trip_id payment_id action desired state observation",
  );
  check(
    b.format === "family.payment-proposal-business.v1" &&
      b.trip_id === scope.trip_id,
  );
  size(b);
  dataContext(b as PaymentProposalBusiness, parseExpenseScope(scope));
  check(["create", "replace", "delete"].includes(b.action));
  check(
    (b.action === "create") === (b.state === null) &&
      (b.action === "delete") === (b.desired === null),
  );
  return freeze(structuredClone(b) as PaymentProposalBusiness);
}
export function parsePaymentProposalContext(
  value: unknown,
): PaymentProposalContext {
  const c = fields(value, "format scope business admission");
  size(c);
  check(
    c.format === "family.payment-proposal-context.v1" &&
      samePaymentGovernance(c.admission, {
        commands: true,
        native_controls: false,
      }),
  );
  parsePaymentProposalBusiness(c.business, parseExpenseScope(c.scope));
  return freeze(structuredClone(c) as PaymentProposalContext);
}
export function parsePaymentGovernanceCommand(
  value: unknown,
): PaymentGovernanceCommand {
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
  check(p.format === "family.payment-governance-command.v1");
  expenseId(p.operation_id);
  const scope = parseExpenseScope(p.scope);
  if (kind === "propose") {
    const c = parsePaymentProposalContext(p.context);
    check(
      samePaymentGovernance(c.scope, scope) &&
        p.operation_id !== c.business.payment_id,
    );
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
  return freeze(structuredClone(p) as PaymentGovernanceCommand);
}
export function parsePaymentProposal(value: unknown): PaymentProposal {
  const p = fields(
    value,
    "format scope proposal_id author_person_id command_sha256 original_business resolution can_review current_state admission",
  );
  size(p, 262144);
  check(p.format === "family.payment-proposal.v1");
  const s = parseExpenseScope(p.scope),
    b = parsePaymentProposalBusiness(p.original_business, s);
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
    samePaymentGovernance(p.admission, {
      commands: false,
      native_controls: false,
    }),
  );
  if (p.current_state !== null) {
    const state = parseExactPaymentState(p.current_state);
    check(state.trip_id === s.trip_id && state.id === b.payment_id);
  }
  return freeze(structuredClone(p) as PaymentProposal);
}
export function parsePaymentProposals(value: unknown) {
  const p = fields(value, "format scope proposals admission");
  size(p, 262144);
  check(p.format === "family.payment-proposals.v1");
  parseExpenseScope(p.scope);
  check(
    samePaymentGovernance(p.admission, {
      commands: false,
      native_controls: false,
    }),
  );
  check(Array.isArray(p.proposals) && p.proposals.length <= 256);
  const ids = new Set<string>();
  for (const raw of p.proposals) {
    const q = fields(
      raw,
      "proposal_id payment_id author_person_id action command_sha256 can_review",
    );
    check(!ids.has(expenseId(q.proposal_id)));
    ids.add(q.proposal_id);
    expenseId(q.payment_id);
    expenseId(q.author_person_id);
    hash(q.command_sha256);
    check(
      ["create", "replace", "delete"].includes(q.action) &&
        typeof q.can_review === "boolean",
    );
  }
  return freeze(structuredClone(p)) as Readonly<{
    format: "family.payment-proposals.v1";
    scope: ExpenseScope;
    proposals: readonly Row[];
    admission: { commands: false; native_controls: false };
  }>;
}
export function parsePaymentGovernanceAck(
  value: unknown,
  command?: PaymentGovernanceCommand,
  proposal?: PaymentProposal,
): PaymentGovernanceAck {
  const a = fields(
    value,
    "format operation_id trip_id kind proposal_id payment_id decision result read_current_required",
  );
  size(a);
  check(
    a.format === "family.payment-governance-ack.v1" &&
      a.read_current_required === true,
  );
  for (const k of ["operation_id", "trip_id", "proposal_id", "payment_id"])
    expenseId(a[k]);
  check(a.operation_id !== a.payment_id && a.operation_id !== a.proposal_id);
  check(
    (a.kind === "propose" && a.decision === "proposed") ||
      (a.kind === "review" && ["approved", "rejected"].includes(a.decision)) ||
      (a.kind === "withdraw" && a.decision === "withdrawn"),
  );
  if (a.decision === "approved") {
    const result = parsePaymentAck(a.result);
    check(
      result.payment_id === a.payment_id &&
        result.trip_id === a.trip_id &&
        result.operation_id !== a.operation_id,
    );
  } else check(a.result === null);
  if (command) {
    const p = parsePaymentGovernanceCommand(command);
    check(
      a.operation_id === p.operation_id &&
        a.trip_id === p.scope.trip_id &&
        a.kind === p.kind,
    );
    if (p.kind === "propose")
      check(a.payment_id === p.context.business.payment_id);
    else {
      check(a.proposal_id === p.proposal_id);
      if (p.kind === "review")
        check(a.decision === (p.accept ? "approved" : "rejected"));
      if (proposal) {
        const q = parsePaymentProposal(proposal);
        check(
          q.proposal_id === p.proposal_id &&
            q.command_sha256 === p.command_sha256 &&
            samePaymentGovernance(q.scope, p.scope) &&
            a.payment_id === q.original_business.payment_id,
        );
        if (a.decision === "approved") {
          const b = q.original_business;
          parsePaymentAck(a.result, {
            format: "family.payment-command.v1",
            operation_id: a.result.operation_id,
            payment_id: b.payment_id,
            scope: p.scope,
            action: b.action,
            context: dataContext(b, p.scope),
            desired: b.desired,
          });
        }
      }
    }
  }
  return freeze(structuredClone(a) as PaymentGovernanceAck);
}
export function parsePaymentGovernanceOutcome(
  value: unknown,
  command: PaymentGovernanceCommand,
  proposal?: PaymentProposal,
) {
  const p = parsePaymentGovernanceCommand(command),
    r = fields(
      value,
      "format current_scope operation_id kind status acknowledgement",
    ),
    s = parseExpenseScope(r.current_scope);
  check(
    r.format === "family.payment-governance-outcome.v1" &&
      r.operation_id === p.operation_id &&
      r.kind === p.kind &&
      samePaymentGovernance(s, { ...p.scope, session_id: s.session_id }),
  );
  check(
    [
      "unknown",
      "cancelled",
      ...(p.kind === "propose" ? ["proposed"] : ["committed", "superseded"]),
    ].includes(r.status),
  );
  if (["committed", "proposed"].includes(r.status))
    parsePaymentGovernanceAck(r.acknowledgement, p, proposal);
  else check(r.acknowledgement === null);
  return freeze(structuredClone(r)) as Readonly<{
    format: "family.payment-governance-outcome.v1";
    current_scope: ExpenseScope;
    operation_id: string;
    kind: PaymentGovernanceCommand["kind"];
    status: "unknown" | "cancelled" | "proposed" | "committed" | "superseded";
    acknowledgement: PaymentGovernanceAck | null;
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
export function parsePaymentGovernanceOriginal(
  value: unknown,
): PaymentGovernanceOriginal {
  const o = fields(value, "format source_url command proposal");
  check(o.format === "family.payment-governance-original.v1");
  source(o.source_url);
  size(o, 524288);
  const p = parsePaymentGovernanceCommand(o.command);
  if (p.kind === "propose") check(o.proposal === null);
  else {
    const q = parsePaymentProposal(o.proposal);
    check(
      q.proposal_id === p.proposal_id &&
        q.command_sha256 === p.command_sha256 &&
        samePaymentGovernance(q.scope, p.scope) &&
        q.resolution === null,
    );
    if (p.kind === "review") check(q.can_review);
    else check(q.author_person_id === p.scope.person_id);
  }
  return freeze(structuredClone(o) as PaymentGovernanceOriginal);
}
export type PaymentGovernancePort = {
  context(
    trip: string,
    payment: string,
    desired: PaymentDesired | null,
  ): Promise<unknown>;
  list(trip: string): Promise<unknown>;
  detail(trip: string, proposal: string): Promise<unknown>;
  save(command: PaymentGovernanceCommand): Promise<unknown>;
  outcome(command: PaymentGovernanceCommand, cancel: boolean): Promise<unknown>;
};
/** Host retention must precede dispatch. This client never rebuilds or retries an
 * original automatically; matching successor sign-ins may only inspect/cancel. */
export function createPaymentGovernanceClient(
  port: PaymentGovernancePort,
  owner: ExpenseClientOwner,
) {
  const surface = owner.surface;
  check(["web", "native"].includes(surface));
  const capture = (
    trip: string,
    original?: PaymentGovernanceOriginal,
    successor = false,
  ) => {
    owner.assertCurrent();
    const url = source(owner.source()),
      scope = parseExpenseScope(owner.scope(trip));
    check(scope.trip_id === trip && owner.surface === surface);
    if (original)
      check(
        url === source(original.source_url) &&
          samePaymentGovernance(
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
          samePaymentGovernance(owner.scope(trip), scope),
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
    command: PaymentGovernanceCommand,
    proposal: PaymentProposal | null,
  ) =>
    parsePaymentGovernanceOriginal({
      format: "family.payment-governance-original.v1",
      source_url: owner.source(),
      command,
      proposal,
    });
  return Object.freeze({
    async prepare(
      trip: string,
      payment: string,
      desired: PaymentDesired | null,
      operation: string,
    ) {
      expenseId(trip);
      expenseId(payment);
      expenseId(operation);
      const fence = capture(trip),
        c = parsePaymentProposalContext(
          await guarded(() => port.context(trip, payment, desired), fence),
        );
      check(
        samePaymentGovernance(c.scope, owner.scope(trip)) &&
          c.business.payment_id === payment &&
          samePaymentGovernance(c.business.desired, desired),
      );
      return original(
        {
          format: "family.payment-governance-command.v1",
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
        q = parsePaymentProposals(await guarded(() => port.list(trip), fence));
      check(samePaymentGovernance(q.scope, owner.scope(trip)));
      return q;
    },
    async detail(trip: string, proposal: string) {
      expenseId(trip);
      expenseId(proposal);
      const fence = capture(trip),
        q = parsePaymentProposal(
          await guarded(() => port.detail(trip, proposal), fence),
        );
      check(
        q.proposal_id === proposal &&
          samePaymentGovernance(q.scope, owner.scope(trip)),
      );
      return q;
    },
    prepareDecision(
      raw: PaymentProposal,
      operation: string,
      choice: { accept: boolean; note: string | null } | null,
    ) {
      const q = parsePaymentProposal(raw),
        fence = capture(q.scope.trip_id);
      check(samePaymentGovernance(q.scope, owner.scope(q.scope.trip_id)));
      const common = {
        format: "family.payment-governance-command.v1" as const,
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
            } as PaymentGovernanceCommand),
        q,
      );
      fence();
      return o;
    },
    async dispatch(value: unknown) {
      const o = parsePaymentGovernanceOriginal(value),
        fence = capture(o.command.scope.trip_id, o);
      return parsePaymentGovernanceAck(
        await guarded(() => port.save(o.command), fence),
        o.command,
        o.proposal ?? undefined,
      );
    },
    async inspect(value: unknown, cancel = false) {
      check(typeof cancel === "boolean");
      const o = parsePaymentGovernanceOriginal(value),
        fence = capture(o.command.scope.trip_id, o, true),
        result = parsePaymentGovernanceOutcome(
          await guarded(() => port.outcome(o.command, cancel), fence),
          o.command,
          o.proposal ?? undefined,
        );
      check(
        samePaymentGovernance(
          result.current_scope,
          owner.scope(o.command.scope.trip_id),
        ),
      );
      return result;
    },
  });
}
