import {
  expenseId,
  expenseIdentity,
  type ExpenseScope,
} from "./expenseContract";
import type { ExpenseClientOwner } from "./expenseCommandClient";
import {
  expenseFxClientGuards,
  expenseFxGuarded,
  parseExpenseFxApiAccess,
  type ExpenseFxApiAccess,
} from "./expenseFxClient";
import {
  parseExpenseFxProposal,
  parseExpenseFxProposalList,
  parseExpenseFxReviewOriginal,
  parseExpenseFxReviewerAck,
  parseExpenseFxReviewerOutcome,
  type ExpenseFxProposal,
  type ExpenseFxReviewerCommand,
  type ExpenseFxReviewOriginal,
} from "./expenseFxReview";
export type ExpenseFxReviewPort = {
  list(trip: string): Promise<unknown>;
  detail(trip: string, proposal: string): Promise<unknown>;
  review(command: ExpenseFxReviewerCommand): Promise<unknown>;
  outcome(command: ExpenseFxReviewerCommand, cancel: boolean): Promise<unknown>;
};
function check(v: unknown): asserts v {
  if (!v) throw Error("FX review original or owner changed");
}
const same = (a: unknown, b: unknown) =>
  expenseIdentity(a) === expenseIdentity(b);
const scopeSame = (a: ExpenseScope, b: ExpenseScope) => same(a, b);
/** Review transport is separate from author writes; host retention is required before dispatch. */
export function createExpenseFxReviewClient(
  port: ExpenseFxReviewPort,
  owner: ExpenseClientOwner,
  deletion = false,
) {
  const g = expenseFxClientGuards(owner),
    parse = (v: unknown) => parseExpenseFxProposal(v, deletion);
  return {
    async list(trip: string) {
      const fence = g.capture(trip),
        a = parseExpenseFxApiAccess(
          await expenseFxGuarded(() => port.list(trip), fence),
          (v) => parseExpenseFxProposalList(v, deletion),
        );
      fence();
      check(scopeSame(a.payload.scope, g.scope(trip)));
      return a;
    },
    async detail(trip: string, proposal: string) {
      expenseId(proposal);
      const fence = g.capture(trip),
        a = parseExpenseFxApiAccess(
          await expenseFxGuarded(() => port.detail(trip, proposal), fence),
          parse,
        );
      fence();
      check(
        a.payload.proposal_id === proposal &&
          scopeSame(a.payload.scope, g.scope(trip)),
      );
      return a;
    },
    prepare(
      raw: ExpenseFxApiAccess<ExpenseFxProposal>,
      args: { operation_id: string; accept: boolean; note: string | null },
    ): ExpenseFxReviewOriginal {
      check(
        args &&
          Object.keys(args).sort().join(",") === "accept,note,operation_id",
      );
      const a = parseExpenseFxApiAccess(raw, parse),
        p = a.payload,
        fence = g.capture(p.scope.trip_id);
      check(
        p.resolution === null &&
          p.can_review &&
          scopeSame(p.scope, g.scope(p.scope.trip_id)),
      );
      const original = parseExpenseFxReviewOriginal({
        format: deletion
          ? "family.expense-fx-delete-review-intent.v1"
          : "family.expense-fx-review-intent.v1",
        source_url: g.source(),
        proposal: p,
        command: {
          format: deletion
            ? "family.expense-fx-delete-review.v1"
            : "family.expense-fx-review.v1",
          ...args,
          scope: p.scope,
          proposal_id: p.proposal_id,
          command_sha256: p.command_sha256,
        },
      });
      fence();
      return original;
    },
    async review(
      raw: ExpenseFxReviewOriginal,
      observed: ExpenseFxApiAccess<ExpenseFxProposal>,
    ) {
      const o = parseExpenseFxReviewOriginal(raw),
        a = parseExpenseFxApiAccess(observed, parse),
        r = o.command,
        fence = g.capture(r.scope.trip_id, o);
      check(
        same(o.proposal, a.payload) &&
          a.payload.can_review &&
          a.payload.resolution === null,
      );
      g.admit(a.admission);
      const result = parseExpenseFxReviewerAck(
        await expenseFxGuarded(() => port.review(r), fence),
        r,
        o.proposal,
      );
      fence();
      return result;
    },
    async outcome(raw: ExpenseFxReviewOriginal, cancel = false) {
      check(typeof cancel === "boolean");
      const o = parseExpenseFxReviewOriginal(raw);
      parse(o.proposal);
      const r = o.command,
        fence = g.capture(r.scope.trip_id, o, true),
        result = parseExpenseFxReviewerOutcome(
          await expenseFxGuarded(() => port.outcome(r, cancel), fence),
          r,
          o.proposal,
        );
      fence();
      check(scopeSame(result.current_scope, g.scope(r.scope.trip_id)));
      return result;
    },
  };
}
