import {
  expenseId,
  expenseIdentity,
  parseExpenseScope,
  type ExactExpenseDesired,
  type ExpenseScope,
} from "./expenseContract";
import type { ExpenseClientOwner } from "./expenseCommandClient";
import {
  parseExpenseBundleCommand,
  parseExpenseBundleContext,
  parseExpenseBundleOriginal,
  parseExpenseBundleAck,
  parseExpenseBundleOutcome,
  parseExpenseBundleProposal,
  parseExpenseBundleReview,
  parseExpenseBundleReviewAck,
  parseExpenseBundleReviewOutcome,
  type ExpenseBundleCommand,
  type ExpenseBundleContext,
  type ExpenseBundleOriginal,
  type ExpenseBundleProposal,
  type ExpenseBundleReview,
} from "./expenseBundle";

export type ExpenseBundleContextQuery = {
  trip_id: string;
  expense_id: string;
  currency_code: string;
  reservation_id: string | null;
  file_ids: string[];
};
export type ExpenseBundleCommandPort = {
  context(query: ExpenseBundleContextQuery): Promise<unknown>;
  save(command: ExpenseBundleCommand): Promise<unknown>;
  outcome(command: ExpenseBundleCommand, cancel: boolean): Promise<unknown>;
};
export type ExpenseBundleReviewPort = {
  detail(trip: string, proposal: string): Promise<unknown>;
  review(command: ExpenseBundleReview): Promise<unknown>;
  outcome(command: ExpenseBundleReview, cancel: boolean): Promise<unknown>;
};
export type ExpenseBundleReviewOriginal = {
  format: "family.expense-bundle-review-intent.v1";
  source_url: string;
  command: ExpenseBundleReview;
  proposal: ExpenseBundleProposal;
};
function requireValue(value: unknown): asserts value {
  if (!value) throw Error("Expense and receipt original context changed");
}
function fields(value: unknown, keys: string) {
  requireValue(value && typeof value === "object" && !Array.isArray(value));
  const r = value as Record<string, unknown>;
  requireValue(
    Object.keys(r).sort().join(",") === keys.split(" ").sort().join(","),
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
function source(value: unknown) {
  requireValue(typeof value === "string" && value.length <= 2048);
  const u = new URL(value);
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
const same = (a: unknown, b: unknown) =>
  expenseIdentity(a) === expenseIdentity(b);
const scopeSame = (a: ExpenseScope, b: ExpenseScope, successor = false) =>
  same(successor ? { ...a, session_id: b.session_id } : a, b);

/** Canonical order is required; silently sorting could replace retained request bytes. */
export function parseExpenseBundleContextQuery(
  value: unknown,
): ExpenseBundleContextQuery {
  const q = fields(
    value,
    "trip_id expense_id currency_code reservation_id file_ids",
  );
  expenseId(q.trip_id);
  expenseId(q.expense_id);
  requireValue(
    typeof q.currency_code === "string" && /^[A-Z]{3}$/.test(q.currency_code),
  );
  if (q.reservation_id !== null) expenseId(q.reservation_id);
  requireValue(
    Array.isArray(q.file_ids) &&
      q.file_ids.length > 0 &&
      q.file_ids.length <= 128,
  );
  let prior = "";
  for (const id of q.file_ids) {
    expenseId(id);
    requireValue(id > prior && id !== q.expense_id);
    prior = id;
  }
  return frozen(structuredClone(q) as ExpenseBundleContextQuery);
}
export function parseExpenseBundleReviewOriginal(
  value: unknown,
): ExpenseBundleReviewOriginal {
  const p = fields(value, "format source_url command proposal");
  requireValue(p.format === "family.expense-bundle-review-intent.v1");
  source(p.source_url);
  const command = parseExpenseBundleReview(p.command),
    proposal = parseExpenseBundleProposal(p.proposal);
  requireValue(
    command.proposal_id === proposal.proposal_id &&
      command.command_sha256 === proposal.command_sha256 &&
      scopeSame(command.scope, proposal.scope),
  );
  return frozen({
    format: "family.expense-bundle-review-intent.v1",
    source_url: p.source_url as string,
    command,
    proposal,
  });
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
      const origin = source(owner.source()),
        scope = parseExpenseScope(owner.scope(trip));
      requireValue(
        owner.surface === surface &&
          scope.trip_id === trip &&
          (!original ||
            (source(original.source_url) === origin &&
              scopeSame(original.command.scope, scope, successor))),
      );
      return () => {
        owner.assertCurrent();
        requireValue(
          owner.surface === surface &&
            source(owner.source()) === origin &&
            scopeSame(scope, parseExpenseScope(owner.scope(trip))),
        );
      };
    },
  };
}
async function guarded<T>(request: () => Promise<T>, fence: () => void) {
  try {
    return await request();
  } finally {
    fence();
  }
}

/** No queue, replay, upload or publication effect. The host must retain before dispatch. */
export function createExpenseBundleCommandClient(
  port: ExpenseBundleCommandPort,
  owner: ExpenseClientOwner,
) {
  const g = guards(owner);
  return {
    async context(query: ExpenseBundleContextQuery) {
      const q = parseExpenseBundleContextQuery(query),
        fence = g.capture(q.trip_id);
      const c = parseExpenseBundleContext(
        await guarded(() => port.context(q), fence),
      );
      fence();
      requireValue(
        scopeSame(c.scope, owner.scope(q.trip_id)) &&
          c.expense_id === q.expense_id &&
          c.targets.currency_code === q.currency_code &&
          c.targets.reservation_id === q.reservation_id &&
          same(
            c.receipt_files.map((f) => f.file_id),
            q.file_ids,
          ),
      );
      return c;
    },
    prepare(
      context: ExpenseBundleContext,
      args: {
        operation_id: string;
        publication: "direct" | "propose";
        desired: ExactExpenseDesired;
      },
    ): ExpenseBundleOriginal {
      fields(args, "operation_id publication desired");
      const c = parseExpenseBundleContext(context),
        fence = g.capture(c.scope.trip_id);
      requireValue(scopeSame(c.scope, owner.scope(c.scope.trip_id)));
      const command = parseExpenseBundleCommand({
        format: "family.expense-bundle-command.v1",
        action: "create",
        ...args,
        scope: c.scope,
        expense_id: c.expense_id,
        targets: c.targets,
        observation: c.observation,
        receipt_files: c.receipt_files,
      });
      fence();
      return parseExpenseBundleOriginal({
        format: "family.expense-bundle-intent.v1",
        source_url: source(owner.source()),
        command,
      });
    },
    async save(original: ExpenseBundleOriginal, context: ExpenseBundleContext) {
      const o = parseExpenseBundleOriginal(original),
        c = parseExpenseBundleContext(context),
        p = o.command,
        fence = g.capture(p.scope.trip_id, o);
      requireValue(
        scopeSame(c.scope, p.scope) &&
          c.expense_id === p.expense_id &&
          same(c.targets, p.targets) &&
          same(c.observation, p.observation) &&
          same(c.receipt_files, p.receipt_files),
      );
      requireValue(
        c.admission.dispatch &&
          (g.surface !== "native" || c.admission.native_controls) &&
          c.authority[p.publication === "direct" ? "direct" : "propose"],
      );
      const ack = parseExpenseBundleAck(
        await guarded(() => port.save(p), fence),
        p,
      );
      fence();
      requireValue(
        ack.status === (p.publication === "direct" ? "committed" : "proposed"),
      );
      return ack;
    },
    async outcome(original: ExpenseBundleOriginal, cancel = false) {
      requireValue(typeof cancel === "boolean");
      const o = parseExpenseBundleOriginal(original),
        p = o.command,
        fence = g.capture(p.scope.trip_id, o, true);
      const result = parseExpenseBundleOutcome(
        await guarded(() => port.outcome(p, cancel), fence),
        p,
      );
      fence();
      requireValue(
        scopeSame(result.current_scope, owner.scope(p.scope.trip_id)),
      );
      return result;
    },
  };
}
/** Reviewer identity is independent of the author's redacted business original. */
export function createExpenseBundleReviewClient(
  port: ExpenseBundleReviewPort,
  owner: ExpenseClientOwner,
) {
  const g = guards(owner);
  return {
    async detail(trip: string, proposal: string) {
      expenseId(proposal);
      const fence = g.capture(trip);
      const p = parseExpenseBundleProposal(
        await guarded(() => port.detail(trip, proposal), fence),
      );
      fence();
      requireValue(
        p.proposal_id === proposal && scopeSame(p.scope, owner.scope(trip)),
      );
      return p;
    },
    prepare(
      detail: ExpenseBundleProposal,
      args: { operation_id: string; accept: boolean; note: string | null },
    ) {
      fields(args, "operation_id accept note");
      const p = parseExpenseBundleProposal(detail),
        fence = g.capture(p.scope.trip_id);
      requireValue(
        scopeSame(p.scope, owner.scope(p.scope.trip_id)) &&
          p.can_review &&
          p.resolution === null,
      );
      const command = parseExpenseBundleReview({
        format: "family.expense-bundle-review.v1",
        ...args,
        scope: p.scope,
        proposal_id: p.proposal_id,
        command_sha256: p.command_sha256,
      });
      fence();
      return parseExpenseBundleReviewOriginal({
        format: "family.expense-bundle-review-intent.v1",
        source_url: source(owner.source()),
        command,
        proposal: p,
      });
    },
    async review(
      original: ExpenseBundleReviewOriginal,
      current: ExpenseBundleProposal,
    ) {
      const o = parseExpenseBundleReviewOriginal(original),
        p = parseExpenseBundleProposal(current),
        fence = g.capture(o.command.scope.trip_id, o);
      requireValue(
        p.proposal_id === o.proposal.proposal_id &&
          p.command_sha256 === o.proposal.command_sha256 &&
          p.author_person_id === o.proposal.author_person_id &&
          scopeSame(p.scope, o.proposal.scope) &&
          same(p.original, o.proposal.original) &&
          (!o.command.accept ||
            same(p.current_state, o.proposal.current_state)) &&
          p.can_review &&
          p.resolution === null &&
          p.admission.dispatch &&
          (g.surface !== "native" || p.admission.native_controls),
      );
      const ack = parseExpenseBundleReviewAck(
        await guarded(() => port.review(o.command), fence),
        o.command,
        o.proposal,
      );
      fence();
      return ack;
    },
    async outcome(original: ExpenseBundleReviewOriginal, cancel = false) {
      requireValue(typeof cancel === "boolean");
      const o = parseExpenseBundleReviewOriginal(original),
        p = o.command,
        fence = g.capture(p.scope.trip_id, o, true);
      const result = parseExpenseBundleReviewOutcome(
        await guarded(() => port.outcome(p, cancel), fence),
        p,
        o.proposal,
      );
      fence();
      requireValue(
        scopeSame(result.current_scope, owner.scope(p.scope.trip_id)),
      );
      return result;
    },
  };
}
