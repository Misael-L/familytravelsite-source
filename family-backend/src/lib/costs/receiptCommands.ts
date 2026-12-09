import { boundedMinor } from "./exactMoney";
import {
  expenseId,
  expenseIdentity,
  parseExactExpenseState,
  parseExpenseScope,
  type ExpenseScope,
} from "./expenseContract";
import type { ExpenseClientOwner } from "./expenseCommandClient";
import type { ExpenseReceiptAssociation } from "./expenseReceiptSnapshot";

export type ReceiptObservation = {
  trip_revision: number;
  expense_revision: string;
  expense_sha256: string;
  receipts_sha256: string;
  file_sha256: string;
  pending_sha256: string;
  link: ExpenseReceiptAssociation | null;
};
export type ReceiptCommand = {
  format: "family.expense-receipt-command.v1";
  scope: ExpenseScope;
  operation_id: string;
  expense_id: string;
  file_id: string;
  action: "attach" | "detach";
  publication: "direct" | "propose";
  observation: ReceiptObservation;
};
export type ReceiptContext = {
  format: "family.expense-receipt-context.v1";
  scope: ExpenseScope;
  expense_id: string;
  file_id: string;
  observation: ReceiptObservation;
  authority: { direct: boolean; propose: boolean };
  admission: { dispatch: boolean; native_controls: boolean };
};
export type ReceiptAck = {
  format: "family.expense-receipt-ack.v1";
  operation_id: string;
  expense_id: string;
  file_id: string;
  trip_id: string;
  action: ReceiptCommand["action"];
  status: "committed" | "proposed" | "rejected" | "cancelled";
  changed: boolean;
  trip_revision_before: number;
  trip_revision_after: number | null;
  expense_revision_before: string;
  expense_revision_after: string | null;
  receipt_state_sha256_after: string | null;
  proposal_id: string | null;
  read_current_required: true;
};
export type ReceiptOutcome = {
  format: "family.expense-receipt-outcome.v1";
  current_scope: ExpenseScope;
  operation_id: string;
  expense_id: string;
  status: ReceiptAck["status"] | "unknown";
  acknowledgement: ReceiptAck | null;
};
export type ReceiptOriginal = {
  format: "family.expense-receipt-intent.v1";
  source_url: string;
  command: ReceiptCommand;
};
export type ReceiptReview = {
  format: "family.expense-receipt-review.v1";
  operation_id: string;
  scope: ExpenseScope;
  proposal_id: string;
  command_sha256: string;
  accept: boolean;
  note: string | null;
};
export type ReceiptProposal = {
  format: "family.expense-receipt-proposal.v1";
  scope: ExpenseScope;
  proposal_id: string;
  author_person_id: string;
  command_sha256: string;
  original: Omit<ReceiptCommand, "scope">;
  can_review: boolean;
  resolution: "approved" | "rejected" | "withdrawn" | null;
  current_state: {
    expense: ReturnType<typeof parseExactExpenseState> | null;
    receipts: ExpenseReceiptAssociation[];
  };
  native_controls: boolean;
  admission: ReceiptContext["admission"];
};
export type ReceiptReviewOriginal = {
  format: "family.expense-receipt-review-intent.v1";
  source_url: string;
  command: ReceiptReview;
  proposal: ReceiptProposal;
};
export type ReceiptReviewAck = {
  format: "family.expense-receipt-review-ack.v1";
  operation_id: string;
  proposal_id: string;
  decision: "approved" | "rejected";
  result: ReceiptAck;
  read_current_required: true;
};
export type ReceiptReviewOutcome = {
  format: "family.expense-receipt-review-outcome.v1";
  current_scope: ExpenseScope;
  operation_id: string;
  proposal_id: string;
  status: "committed" | "cancelled" | "unknown" | "superseded";
  acknowledgement: ReceiptReviewAck | null;
};
export type ReceiptCommandPort = {
  context(q: {
    trip_id: string;
    expense_id: string;
    file_id: string;
  }): Promise<unknown>;
  save(p: ReceiptCommand): Promise<unknown>;
  outcome(p: ReceiptCommand, cancel: boolean): Promise<unknown>;
};
export type ReceiptReviewPort = {
  detail(trip: string, proposal: string): Promise<unknown>;
  review(p: ReceiptReview): Promise<unknown>;
  outcome(p: ReceiptReview, cancel: boolean): Promise<unknown>;
};
function requireValue(ok: unknown): asserts ok {
  if (!ok) throw Error("Invalid or unowned receipt original");
}
function record(value: unknown, fields: string) {
  requireValue(value && typeof value === "object" && !Array.isArray(value));
  const r = value as Record<string, unknown>,
    keys = fields.split(" ");
  requireValue(
    Object.keys(r).length === keys.length &&
      keys.every((k) => Object.prototype.hasOwnProperty.call(r, k)),
  );
  return r;
}
function digest(v: unknown) {
  requireValue(typeof v === "string" && /^[a-f0-9]{64}$/.test(v));
}
function revision(v: unknown) {
  requireValue(typeof v === "number" && Number.isSafeInteger(v) && v > 0);
}
function exactRevision(v: unknown) {
  requireValue(boundedMinor(v) > 0n);
}
function boolean(v: unknown) {
  requireValue(typeof v === "boolean");
}
function stamp(v: unknown) {
  requireValue(
    typeof v === "string" &&
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(v),
  );
  requireValue(
    +v.slice(0, 4) > 0 &&
      Number.isFinite(Date.parse(v)) &&
      new Date(v).toISOString().slice(0, 19) === v.slice(0, 19),
  );
}
function freeze<T>(v: T): T {
  if (v && typeof v === "object") {
    Object.values(v).forEach(freeze);
    Object.freeze(v);
  }
  return v;
}
function copy<T>(v: unknown): T {
  return freeze(structuredClone(v) as T);
}
function limit(v: unknown, n: number) {
  requireValue(new TextEncoder().encode(JSON.stringify(v)).length <= n);
}
function origin(v: string) {
  requireValue(typeof v === "string" && v.length <= 2048);
  const u = new URL(v);
  requireValue(
    ["http:", "https:"].includes(u.protocol) &&
      !u.username &&
      !u.password &&
      !u.search &&
      !u.hash &&
      u.pathname === "/",
  );
  return u.origin;
}
function same(a: unknown, b: unknown) {
  return expenseIdentity(a) === expenseIdentity(b);
}
function scopeSame(a: ExpenseScope, b: ExpenseScope, successor = false) {
  return same(successor ? { ...a, session_id: b.session_id } : a, b);
}
function link(v: unknown, expense: unknown, file?: unknown) {
  const r = record(v, "expense_id file_id attached_at");
  expenseId(r.expense_id);
  expenseId(r.file_id);
  stamp(r.attached_at);
  requireValue(
    r.expense_id === expense && (file === undefined || r.file_id === file),
  );
}
function observation(v: unknown, expense: unknown, file: unknown) {
  const o = record(
    v,
    "trip_revision expense_revision expense_sha256 receipts_sha256 file_sha256 pending_sha256 link",
  );
  revision(o.trip_revision);
  exactRevision(o.expense_revision);
  for (const k of [
    "expense_sha256",
    "receipts_sha256",
    "file_sha256",
    "pending_sha256",
  ])
    digest(o[k]);
  if (o.link !== null) link(o.link, expense, file);
}
function business(v: unknown) {
  const p = record(
    v,
    "format operation_id expense_id file_id action publication observation",
  );
  requireValue(p.format === "family.expense-receipt-command.v1");
  for (const k of ["operation_id", "expense_id", "file_id"]) expenseId(p[k]);
  requireValue(
    p.operation_id !== p.expense_id &&
      p.operation_id !== p.file_id &&
      ["attach", "detach"].includes(p.action as string) &&
      ["direct", "propose"].includes(p.publication as string),
  );
  observation(p.observation, p.expense_id, p.file_id);
}
export function parseReceiptCommand(v: unknown): ReceiptCommand {
  limit(v, 24576);
  const p = record(
    v,
    "format scope operation_id expense_id file_id action publication observation",
  );
  parseExpenseScope(p.scope);
  const { scope: _scope, ...rest } = p;
  business(rest);
  return copy(v);
}
export function parseReceiptContext(v: unknown): ReceiptContext {
  limit(v, 524288);
  const c = record(
    v,
    "format scope expense_id file_id observation authority admission",
  );
  requireValue(c.format === "family.expense-receipt-context.v1");
  parseExpenseScope(c.scope);
  expenseId(c.expense_id);
  expenseId(c.file_id);
  observation(c.observation, c.expense_id, c.file_id);
  for (const x of [
    record(c.authority, "direct propose"),
    record(c.admission, "dispatch native_controls"),
  ])
    Object.values(x).forEach(boolean);
  return copy(v);
}
function bindAck(
  v: unknown,
  command: Omit<ReceiptCommand, "scope">,
  trip: string,
): ReceiptAck {
  const a = record(
    v,
    "format operation_id expense_id file_id trip_id action status changed trip_revision_before trip_revision_after expense_revision_before expense_revision_after receipt_state_sha256_after proposal_id read_current_required",
  );
  requireValue(
    a.format === "family.expense-receipt-ack.v1" &&
      a.read_current_required === true &&
      a.operation_id === command.operation_id &&
      a.expense_id === command.expense_id &&
      a.file_id === command.file_id &&
      a.trip_id === trip &&
      a.action === command.action &&
      a.trip_revision_before === command.observation.trip_revision &&
      a.expense_revision_before === command.observation.expense_revision &&
      ["committed", "proposed", "rejected", "cancelled"].includes(
        a.status as string,
      ),
  );
  boolean(a.changed);
  revision(a.trip_revision_before);
  exactRevision(a.expense_revision_before);
  requireValue(command.publication === "propose" || a.status === "committed");
  requireValue((command.publication === "direct") === (a.proposal_id === null));
  if (a.proposal_id !== null) expenseId(a.proposal_id);
  if (a.status === "committed") {
    revision(a.trip_revision_after);
    exactRevision(a.expense_revision_after);
    digest(a.receipt_state_sha256_after);
    const changed =
      command.action === "attach"
        ? command.observation.link === null
        : command.observation.link !== null;
    requireValue(
      a.changed === changed &&
        (a.trip_revision_after as number) >=
          command.observation.trip_revision &&
        (a.trip_revision_after as number) <=
          command.observation.trip_revision + 1,
    );
    requireValue(
      changed
        ? boundedMinor(a.expense_revision_after) >
            boundedMinor(command.observation.expense_revision)
        : a.expense_revision_after === command.observation.expense_revision &&
            a.trip_revision_after === command.observation.trip_revision,
    );
  } else
    requireValue(
      a.changed === false &&
        a.trip_revision_after === null &&
        a.expense_revision_after === null &&
        a.receipt_state_sha256_after === null,
    );
  return copy(v);
}
export function parseReceiptOriginal(v: unknown): ReceiptOriginal {
  const p = record(v, "format source_url command");
  requireValue(p.format === "family.expense-receipt-intent.v1");
  origin(p.source_url as string);
  parseReceiptCommand(p.command);
  return copy(v);
}
export function parseReceiptOutcome(
  v: unknown,
  original: ReceiptOriginal,
): ReceiptOutcome {
  limit(v, 524288);
  const p = parseReceiptOriginal(original),
    r = record(
      v,
      "format current_scope operation_id expense_id status acknowledgement",
    );
  requireValue(
    r.format === "family.expense-receipt-outcome.v1" &&
      r.operation_id === p.command.operation_id &&
      r.expense_id === p.command.expense_id,
  );
  parseExpenseScope(r.current_scope);
  requireValue(
    ["unknown", "committed", "proposed", "rejected", "cancelled"].includes(
      r.status as string,
    ),
  );
  if (r.acknowledgement === null)
    requireValue(["unknown", "cancelled"].includes(r.status as string));
  else
    requireValue(
      bindAck(r.acknowledgement, p.command, p.command.scope.trip_id).status ===
        r.status,
    );
  return copy(v);
}
export function parseReceiptReview(v: unknown): ReceiptReview {
  limit(v, 24576);
  const p = record(
    v,
    "format operation_id scope proposal_id command_sha256 accept note",
  );
  requireValue(p.format === "family.expense-receipt-review.v1");
  parseExpenseScope(p.scope);
  expenseId(p.operation_id);
  expenseId(p.proposal_id);
  requireValue(p.operation_id !== p.proposal_id);
  digest(p.command_sha256);
  boolean(p.accept);
  requireValue(
    p.note === null ||
      (typeof p.note === "string" &&
        new TextEncoder().encode(p.note).length <= 20000),
  );
  return copy(v);
}
export type ReceiptProposalList = {
  format: "family.expense-receipt-proposals.v1";
  scope: ExpenseScope;
  native_controls: boolean;
  proposals: {
    id: string;
    expense_id: string;
    file_id: string;
    action: "attach" | "detach";
    author_person_id: string;
    command_sha256: string;
    can_review: boolean;
  }[];
};
export function parseReceiptProposalList(v: unknown): ReceiptProposalList {
  limit(v, 524288);
  const p = record(v, "format scope proposals native_controls");
  requireValue(p.format === "family.expense-receipt-proposals.v1");
  parseExpenseScope(p.scope);
  boolean(p.native_controls);
  requireValue(Array.isArray(p.proposals) && p.proposals.length <= 256);
  const ids = new Set<string>();
  for (const value of p.proposals) {
    const r = record(
      value,
      "id expense_id file_id action author_person_id command_sha256 can_review",
    );
    for (const key of ["id", "expense_id", "file_id", "author_person_id"])
      expenseId(r[key]);
    requireValue(
      !ids.has(r.id as string) &&
        ["attach", "detach"].includes(r.action as string),
    );
    ids.add(r.id as string);
    digest(r.command_sha256);
    boolean(r.can_review);
  }
  return copy(v);
}
export function parseReceiptProposal(v: unknown): ReceiptProposal {
  limit(v, 524288);
  const p = record(
    v,
    "format scope proposal_id author_person_id command_sha256 original can_review resolution current_state native_controls admission",
  );
  requireValue(p.format === "family.expense-receipt-proposal.v1");
  const scope = parseExpenseScope(p.scope);
  expenseId(p.proposal_id);
  expenseId(p.author_person_id);
  digest(p.command_sha256);
  business(p.original);
  boolean(p.can_review);
  boolean(p.native_controls);
  const original = p.original as ReceiptProposal["original"];
  requireValue(original.publication === "propose");
  requireValue(
    p.resolution === null ||
      ["approved", "rejected", "withdrawn"].includes(p.resolution as string),
  );
  const state = record(p.current_state, "expense receipts");
  requireValue(Array.isArray(state.receipts) && state.receipts.length <= 128);
  if (state.expense === null)
    requireValue(state.receipts.length === 0 && p.resolution !== null);
  else {
    const e = parseExactExpenseState(state.expense);
    requireValue(e.id === original.expense_id && e.trip_id === scope.trip_id);
  }
  let previous = "";
  for (const r of state.receipts) {
    link(r, original.expense_id);
    const id = (r as ExpenseReceiptAssociation).file_id;
    requireValue(id > previous);
    previous = id;
  }
  const admission = record(p.admission, "dispatch native_controls");
  Object.values(admission).forEach(boolean);
  requireValue(p.native_controls === admission.native_controls);
  return copy(v);
}
export function parseReceiptReviewOriginal(v: unknown): ReceiptReviewOriginal {
  const p = record(v, "format source_url command proposal");
  requireValue(p.format === "family.expense-receipt-review-intent.v1");
  origin(p.source_url as string);
  const c = parseReceiptReview(p.command),
    d = parseReceiptProposal(p.proposal);
  requireValue(
    c.proposal_id === d.proposal_id &&
      c.command_sha256 === d.command_sha256 &&
      scopeSame(c.scope, d.scope),
  );
  return copy(v);
}
function reviewAck(v: unknown, o: ReceiptReviewOriginal): ReceiptReviewAck {
  const a = record(
    v,
    "format operation_id proposal_id decision result read_current_required",
  );
  requireValue(
    a.format === "family.expense-receipt-review-ack.v1" &&
      a.operation_id === o.command.operation_id &&
      a.proposal_id === o.command.proposal_id &&
      a.decision === (o.command.accept ? "approved" : "rejected") &&
      a.read_current_required === true,
  );
  const result = bindAck(
    a.result,
    o.proposal.original,
    o.command.scope.trip_id,
  );
  requireValue(
    result.proposal_id === a.proposal_id &&
      result.status === (o.command.accept ? "committed" : "rejected"),
  );
  return copy(v);
}
/** Pure journal validation; a successor session can inspect the same original account. */
export function parseReceiptReviewOutcome(
  v: unknown,
  original: ReceiptReviewOriginal,
): ReceiptReviewOutcome {
  limit(v, 524288);
  const o = parseReceiptReviewOriginal(original),
    p = o.command;
  const r = record(
    v,
    "format current_scope operation_id proposal_id status acknowledgement",
  );
  requireValue(
    r.format === "family.expense-receipt-review-outcome.v1" &&
      r.operation_id === p.operation_id &&
      r.proposal_id === p.proposal_id &&
      scopeSame(parseExpenseScope(r.current_scope), p.scope, true) &&
      ["committed", "cancelled", "unknown", "superseded"].includes(
        r.status as string,
      ),
  );
  if (r.acknowledgement === null) requireValue(r.status !== "committed");
  else {
    requireValue(r.status === "committed");
    reviewAck(r.acknowledgement, o);
  }
  return copy(r);
}
function guards(owner: ExpenseClientOwner) {
  const surface = owner.surface;
  requireValue(["web", "native"].includes(surface));
  return {
    surface,
    capture(
      trip: string,
      original?: { source_url: string; command: { scope: ExpenseScope } },
      successor = false,
    ) {
      owner.assertCurrent();
      expenseId(trip);
      const source = origin(owner.source()),
        scope = parseExpenseScope(owner.scope(trip));
      requireValue(
        owner.surface === surface &&
          scope.trip_id === trip &&
          (!original ||
            (origin(original.source_url) === source &&
              scopeSame(original.command.scope, scope, successor))),
      );
      return () => {
        owner.assertCurrent();
        requireValue(
          owner.surface === surface &&
            origin(owner.source()) === source &&
            scopeSame(scope, parseExpenseScope(owner.scope(trip))),
        );
      };
    },
  };
}
async function guarded<T>(call: () => Promise<T>, fence: () => void) {
  try {
    return await call();
  } finally {
    fence();
  }
}
/** Captures and inspects originals; dispatch requires a separately qualified
 * context and transport. Unknown outcomes never call save or delete a file. */
export function createReceiptCommandClient(
  port: ReceiptCommandPort,
  owner: ExpenseClientOwner,
) {
  const g = guards(owner);
  return {
    async context(q: { trip_id: string; expense_id: string; file_id: string }) {
      const r = record(q, "trip_id expense_id file_id");
      Object.values(r).forEach(expenseId);
      const input = copy<typeof q>(q),
        fence = g.capture(q.trip_id);
      const c = parseReceiptContext(
        await guarded(() => port.context(input), fence),
      );
      fence();
      requireValue(
        c.expense_id === q.expense_id &&
          c.file_id === q.file_id &&
          scopeSame(c.scope, owner.scope(q.trip_id)),
      );
      return c;
    },
    prepare(
      context: ReceiptContext,
      args: {
        operation_id: string;
        action: ReceiptCommand["action"];
        publication: ReceiptCommand["publication"];
      },
    ): ReceiptOriginal {
      record(args, "operation_id action publication");
      const c = parseReceiptContext(context),
        fence = g.capture(c.scope.trip_id);
      requireValue(scopeSame(c.scope, owner.scope(c.scope.trip_id)));
      const command = parseReceiptCommand({
        format: "family.expense-receipt-command.v1",
        scope: c.scope,
        expense_id: c.expense_id,
        file_id: c.file_id,
        observation: c.observation,
        ...args,
      });
      fence();
      return parseReceiptOriginal({
        format: "family.expense-receipt-intent.v1",
        source_url: origin(owner.source()),
        command,
      });
    },
    async save(original: ReceiptOriginal, context: ReceiptContext) {
      const o = parseReceiptOriginal(original),
        c = parseReceiptContext(context),
        p = o.command,
        fence = g.capture(p.scope.trip_id, o);
      requireValue(
        scopeSame(c.scope, p.scope) &&
          c.expense_id === p.expense_id &&
          c.file_id === p.file_id &&
          same(c.observation, p.observation),
      );
      requireValue(
        c.admission.dispatch &&
          (g.surface !== "native" || c.admission.native_controls) &&
          c.authority[p.publication === "direct" ? "direct" : "propose"],
      );
      const a = bindAck(
        await guarded(() => port.save(p), fence),
        p,
        p.scope.trip_id,
      );
      fence();
      requireValue(
        a.status === (p.publication === "direct" ? "committed" : "proposed"),
      );
      return a;
    },
    async outcome(original: ReceiptOriginal, cancel = false) {
      boolean(cancel);
      const o = parseReceiptOriginal(original),
        p = o.command,
        fence = g.capture(p.scope.trip_id, o, true);
      const r = parseReceiptOutcome(
        await guarded(() => port.outcome(p, cancel), fence),
        o,
      );
      fence();
      requireValue(scopeSame(r.current_scope, owner.scope(p.scope.trip_id)));
      return r;
    },
  };
}
export function createReceiptReviewClient(
  port: ReceiptReviewPort,
  owner: ExpenseClientOwner,
) {
  const g = guards(owner);
  return {
    async detail(trip: string, proposal: string) {
      expenseId(proposal);
      const fence = g.capture(trip),
        d = parseReceiptProposal(
          await guarded(() => port.detail(trip, proposal), fence),
        );
      fence();
      requireValue(
        d.proposal_id === proposal && scopeSame(d.scope, owner.scope(trip)),
      );
      return d;
    },
    prepare(
      detail: ReceiptProposal,
      args: { operation_id: string; accept: boolean; note: string | null },
    ): ReceiptReviewOriginal {
      record(args, "operation_id accept note");
      const d = parseReceiptProposal(detail),
        fence = g.capture(d.scope.trip_id);
      requireValue(
        scopeSame(d.scope, owner.scope(d.scope.trip_id)) &&
          d.can_review &&
          d.resolution === null,
      );
      const command = parseReceiptReview({
        format: "family.expense-receipt-review.v1",
        ...args,
        scope: d.scope,
        proposal_id: d.proposal_id,
        command_sha256: d.command_sha256,
      });
      fence();
      return parseReceiptReviewOriginal({
        format: "family.expense-receipt-review-intent.v1",
        source_url: origin(owner.source()),
        command,
        proposal: d,
      });
    },
    async review(original: ReceiptReviewOriginal, detail: ReceiptProposal) {
      const o = parseReceiptReviewOriginal(original),
        d = parseReceiptProposal(detail),
        fence = g.capture(o.command.scope.trip_id, o);
      requireValue(
        d.proposal_id === o.proposal.proposal_id &&
          d.command_sha256 === o.proposal.command_sha256 &&
          d.author_person_id === o.proposal.author_person_id &&
          scopeSame(d.scope, o.proposal.scope) &&
          same(d.original, o.proposal.original) &&
          (!o.command.accept ||
            same(d.current_state, o.proposal.current_state)) &&
          d.can_review &&
          d.resolution === null &&
          d.admission.dispatch &&
          (g.surface !== "native" || d.admission.native_controls),
      );
      const ack = reviewAck(
        await guarded(() => port.review(o.command), fence),
        o,
      );
      fence();
      return ack;
    },
    async outcome(
      original: ReceiptReviewOriginal,
      cancel = false,
    ): Promise<ReceiptReviewOutcome> {
      boolean(cancel);
      const o = parseReceiptReviewOriginal(original),
        p = o.command,
        fence = g.capture(p.scope.trip_id, o, true);
      const r = parseReceiptReviewOutcome(
        await guarded(() => port.outcome(p, cancel), fence),
        o,
      );
      fence();
      requireValue(scopeSame(r.current_scope, owner.scope(p.scope.trip_id)));
      return r;
    },
  };
}

/** Data-only binding for retained export evidence; it grants no dispatch authority. */
export function parseReceiptAcknowledgement(value: unknown, command: ReceiptCommand): ReceiptAck {
  const original = parseReceiptCommand(command);
  return bindAck(value, original, original.scope.trip_id);
}
