import { expenseId, expenseIdentity, parseExpenseScope, type ExpenseScope } from './expenseContract';
import type { ExpenseClientOwner } from './expenseCommandClient';
import {
  parseExpenseProposal,
  parseExpenseProposalList,
  parseExpenseReview,
  parseExpenseReviewOutcome,
  parseExpenseReviewReceipt,
  type ExpenseProposal,
  type ExpenseReview,
  type ExpenseReviewOutcome,
  type ExpenseReviewReceipt,
} from './expenseReview';
export type ExpenseReviewOriginal = {
  format: 'family.expense-review-intent.v1';
  source_url: string;
  command: ExpenseReview;
  proposal: ExpenseProposal;
};
export type ExpenseReviewPort = {
  list(trip: string): Promise<unknown>;
  detail(trip: string, proposal: string): Promise<unknown>;
  review(command: ExpenseReview): Promise<unknown>;
  outcome(command: ExpenseReview, cancel: boolean): Promise<unknown>;
};
function requireValue(ok: unknown): asserts ok {
  if (!ok) throw Error('The original expense review context changed');
}
function source(value: unknown) {
  requireValue(typeof value === 'string' && value.length <= 2048);
  const u = new URL(value);
  requireValue(
    ['http:', 'https:'].includes(u.protocol) &&
      !u.username &&
      !u.password &&
      !u.search &&
      !u.hash &&
      u.pathname === '/'
  );
  return u.origin;
}
function freeze<T>(value: T): T {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}
const same = (a: unknown, b: unknown) => expenseIdentity(a) === expenseIdentity(b);
function scopeMatches(a: ExpenseScope, b: ExpenseScope, successor = false) {
  return same(successor ? { ...a, session_id: b.session_id } : a, b);
}
export function parseExpenseReviewOriginal(raw: unknown): ExpenseReviewOriginal {
  requireValue(raw && typeof raw === 'object' && !Array.isArray(raw));
  const p = raw as Record<string, unknown>;
  requireValue(
    Object.keys(p).sort().join(',') === 'command,format,proposal,source_url' &&
      p.format === 'family.expense-review-intent.v1'
  );
  source(p.source_url);
  const command = parseExpenseReview(p.command),
    proposal = parseExpenseProposal(p.proposal);
  requireValue(
    command.proposal_id === proposal.proposal_id &&
      command.command_sha256 === proposal.command_sha256 &&
      same(command.scope, proposal.scope)
  );
  return freeze({
    format: 'family.expense-review-intent.v1',
    source_url: p.source_url as string,
    command,
    proposal,
  });
}
/** Captures a reviewer original independently of its author's business command. No default transport or journal is implied. */
export function createExpenseReviewClient(port: ExpenseReviewPort, owner: ExpenseClientOwner) {
  const surface = owner.surface;
  requireValue(['web', 'native'].includes(surface));
  const capture = (trip: string, original?: ExpenseReviewOriginal, successor = false) => {
    owner.assertCurrent();
    expenseId(trip);
    const origin = source(owner.source()),
      scope = parseExpenseScope(owner.scope(trip));
    requireValue(
      owner.surface === surface &&
        scope.trip_id === trip &&
        (!original ||
          (source(original.source_url) === origin && scopeMatches(original.command.scope, scope, successor)))
    );
    return () => {
      owner.assertCurrent();
      requireValue(
        owner.surface === surface &&
          source(owner.source()) === origin &&
          scopeMatches(scope, parseExpenseScope(owner.scope(trip)))
      );
    };
  };
  const guarded = async (request: () => Promise<unknown>, fence: () => void) => {
    try {
      return await request();
    } finally {
      fence();
    }
  };
  return {
    async list(trip: string) {
      const fence = capture(trip),
        raw = await guarded(() => port.list(trip), fence),
        result = parseExpenseProposalList(raw);
      fence();
      requireValue(same(result.scope, parseExpenseScope(owner.scope(trip))));
      return freeze(result);
    },
    async detail(trip: string, id: string) {
      expenseId(id);
      const fence = capture(trip),
        raw = await guarded(() => port.detail(trip, id), fence),
        result = parseExpenseProposal(raw);
      fence();
      requireValue(result.proposal_id === id && same(result.scope, parseExpenseScope(owner.scope(trip))));
      return freeze(result);
    },
    prepare(
      detail: ExpenseProposal,
      args: { operation_id: string; accept: boolean; note: string | null }
    ): ExpenseReviewOriginal {
      const p = parseExpenseProposal(detail),
        fence = capture(p.scope.trip_id);
      requireValue(same(p.scope, parseExpenseScope(owner.scope(p.scope.trip_id))));
      requireValue(p.can_review && p.resolution === null && (surface !== 'native' || p.native_controls));
      const command = parseExpenseReview({
        format: 'family.expense-review.v1',
        ...args,
        scope: p.scope,
        proposal_id: p.proposal_id,
        command_sha256: p.command_sha256,
      });
      fence();
      return parseExpenseReviewOriginal({
        format: 'family.expense-review-intent.v1',
        source_url: source(owner.source()),
        command,
        proposal: p,
      });
    },
    async review(original: ExpenseReviewOriginal, current: ExpenseProposal): Promise<ExpenseReviewReceipt> {
      const p = parseExpenseReviewOriginal(original),
        c = parseExpenseProposal(current),
        fence = capture(p.command.scope.trip_id, p);
      requireValue(
        c.proposal_id === p.proposal.proposal_id &&
          c.command_sha256 === p.proposal.command_sha256 &&
          c.author_person_id === p.proposal.author_person_id &&
          same(c.scope, p.proposal.scope) &&
          same(c.original, p.proposal.original) &&
          (!p.command.accept || same(c.current_state, p.proposal.current_state)) &&
          c.can_review &&
          c.resolution === null &&
          (surface !== 'native' || c.native_controls)
      );
      const raw = await guarded(() => port.review(p.command), fence);
      fence();
      return freeze(parseExpenseReviewReceipt(raw, p.command, p.proposal));
    },
    async outcome(original: ExpenseReviewOriginal, cancel = false): Promise<ExpenseReviewOutcome> {
      requireValue(typeof cancel === 'boolean');
      const p = parseExpenseReviewOriginal(original),
        fence = capture(p.command.scope.trip_id, p, true);
      const raw = await guarded(() => port.outcome(p.command, cancel), fence);
      fence();
      const result = parseExpenseReviewOutcome(raw, p.command, p.proposal);
      requireValue(same(result.current_scope, parseExpenseScope(owner.scope(p.command.scope.trip_id))));
      return freeze(result);
    },
  };
}
