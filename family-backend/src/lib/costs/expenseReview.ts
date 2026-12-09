import {
  expenseId,
  expenseIdentity,
  parseExactExpenseState,
  parseExpenseCommand,
  parseExpenseReceipt,
  parseExpenseScope,
  type ExactExpenseState,
  type ExpenseCommand,
  type ExpenseReceipt,
  type ExpenseScope,
} from './expenseContract';

function requireValue(ok: unknown): asserts ok {
  if (!ok) throw new Error('Invalid exact expense review contract');
}
function object(value: unknown, fields: string): Record<string, unknown> {
  requireValue(value && typeof value === 'object' && !Array.isArray(value));
  const row = value as Record<string, unknown>,
    keys = fields.split(' ');
  requireValue(
    Object.keys(row).length === keys.length && keys.every((k) => Object.prototype.hasOwnProperty.call(row, k))
  );
  requireValue(new TextEncoder().encode(JSON.stringify(value)).length <= 524288);
  return row;
}
function hash(value: unknown) {
  requireValue(typeof value === 'string' && /^[a-f0-9]{64}$/.test(value));
}
function bool(value: unknown) {
  requireValue(typeof value === 'boolean');
}
function same(a: unknown, b: unknown) {
  return expenseIdentity(a) === expenseIdentity(b);
}
export type ExpenseProposal = {
  format: 'family.expense-proposal.v1';
  scope: ExpenseScope;
  proposal_id: string;
  author_person_id: string;
  command_sha256: string;
  /** Business original only. The viewer's scope never becomes the author's sign-in. */
  original: Omit<ExpenseCommand, 'scope'>;
  can_review: boolean;
  resolution: null | 'approved' | 'rejected' | 'withdrawn';
  current_state: ExactExpenseState | null;
  native_controls: boolean;
};
export function parseExpenseProposal(value: unknown): ExpenseProposal {
  const p = object(
    value,
    'format scope proposal_id author_person_id command_sha256 original can_review resolution current_state native_controls'
  );
  requireValue(p.format === 'family.expense-proposal.v1');
  const scope = parseExpenseScope(p.scope);
  expenseId(p.proposal_id);
  expenseId(p.author_person_id);
  hash(p.command_sha256);
  bool(p.can_review);
  bool(p.native_controls);
  requireValue(
    p.resolution === null || ['approved', 'rejected', 'withdrawn'].includes(p.resolution as string)
  );
  const business = object(
    p.original,
    'format operation_id expense_id action publication targets observation desired'
  );
  // Reuse the business validator with the viewer scope temporarily. Discard that
  // scope immediately; this object is not an author command and cannot be saved.
  const { scope: _viewerScope, ...original } = parseExpenseCommand({ ...business, scope });
  requireValue(original.publication === 'propose');
  if (p.current_state !== null) {
    const state = parseExactExpenseState(p.current_state);
    requireValue(state.id === original.expense_id && state.trip_id === scope.trip_id);
  }
  return structuredClone({ ...p, scope, original }) as ExpenseProposal;
}
export type ExpenseProposalList = {
  format: 'family.expense-proposals.v1';
  scope: ExpenseScope;
  native_controls: boolean;
  proposals: {
    id: string;
    expense_id: string;
    action: ExpenseCommand['action'];
    author_person_id: string;
    command_sha256: string;
    can_review: boolean;
  }[];
};
export function parseExpenseProposalList(value: unknown): ExpenseProposalList {
  const p = object(value, 'format scope proposals native_controls');
  requireValue(p.format === 'family.expense-proposals.v1');
  parseExpenseScope(p.scope);
  bool(p.native_controls);
  requireValue(Array.isArray(p.proposals) && p.proposals.length <= 256);
  const ids = new Set<string>();
  for (const value of p.proposals) {
    const row = object(value, 'id expense_id action author_person_id command_sha256 can_review');
    const id = expenseId(row.id);
    expenseId(row.expense_id);
    expenseId(row.author_person_id);
    requireValue(!ids.has(id));
    ids.add(id);
    hash(row.command_sha256);
    bool(row.can_review);
    requireValue(['create', 'replace', 'delete'].includes(row.action as string));
  }
  return structuredClone(p) as ExpenseProposalList;
}
export type ExpenseReview = {
  format: 'family.expense-review.v1';
  operation_id: string;
  scope: ExpenseScope;
  proposal_id: string;
  command_sha256: string;
  accept: boolean;
  note: string | null;
};
export function parseExpenseReview(value: unknown): ExpenseReview {
  const p = object(value, 'format operation_id scope proposal_id command_sha256 accept note');
  requireValue(p.format === 'family.expense-review.v1');
  expenseId(p.operation_id);
  expenseId(p.proposal_id);
  parseExpenseScope(p.scope);
  hash(p.command_sha256);
  bool(p.accept);
  requireValue(p.operation_id !== p.proposal_id);
  requireValue(
    p.note === null || (typeof p.note === 'string' && new TextEncoder().encode(p.note).length <= 20000)
  );
  return structuredClone(p) as ExpenseReview;
}
function bind(review: ExpenseReview, proposal: ExpenseProposal) {
  requireValue(
    review.proposal_id === proposal.proposal_id &&
      review.command_sha256 === proposal.command_sha256 &&
      same(review.scope, proposal.scope)
  );
}
export type ExpenseReviewReceipt = {
  format: 'family.expense-review-receipt.v1';
  operation_id: string;
  proposal_id: string;
  decision: 'approved' | 'rejected';
  result: ExpenseReceipt;
  read_current_required: true;
};
/** Requires the retained review and its checked business original, never just IDs. */
export function parseExpenseReviewReceipt(
  value: unknown,
  request: ExpenseReview,
  detail: ExpenseProposal
): ExpenseReviewReceipt {
  const review = parseExpenseReview(request),
    proposal = parseExpenseProposal(detail);
  bind(review, proposal);
  const r = object(value, 'format operation_id proposal_id decision result read_current_required');
  requireValue(r.format === 'family.expense-review-receipt.v1' && r.read_current_required === true);
  requireValue(
    r.operation_id === review.operation_id &&
      r.proposal_id === review.proposal_id &&
      r.decision === (review.accept ? 'approved' : 'rejected')
  );
  const result = parseExpenseReceipt(r.result),
    original = proposal.original;
  requireValue(
    result.status === (review.accept ? 'committed' : 'rejected') &&
      result.proposal_id === proposal.proposal_id &&
      result.operation_id === original.operation_id &&
      result.expense_id === original.expense_id &&
      result.trip_id === review.scope.trip_id &&
      result.action === original.action &&
      result.trip_revision_before === original.observation.trip_revision &&
      result.expense_revision_before === original.observation.expense_revision
  );
  return structuredClone({ ...r, result }) as ExpenseReviewReceipt;
}
export type ExpenseReviewOutcome = {
  format: 'family.expense-review-outcome.v1';
  current_scope: ExpenseScope;
  operation_id: string;
  proposal_id: string;
  status: 'unknown' | 'cancelled' | 'committed' | 'superseded';
  acknowledgement: ExpenseReviewReceipt | null;
};
export function parseExpenseReviewOutcome(
  value: unknown,
  request: ExpenseReview,
  detail: ExpenseProposal
): ExpenseReviewOutcome {
  const review = parseExpenseReview(request),
    proposal = parseExpenseProposal(detail);
  bind(review, proposal);
  const o = object(value, 'format current_scope operation_id proposal_id status acknowledgement');
  requireValue(o.format === 'family.expense-review-outcome.v1');
  const scope = parseExpenseScope(o.current_scope);
  requireValue(
    same({ ...review.scope, session_id: scope.session_id }, scope) &&
      o.operation_id === review.operation_id &&
      o.proposal_id === review.proposal_id &&
      ['unknown', 'cancelled', 'committed', 'superseded'].includes(o.status as string)
  );
  if (o.acknowledgement === null) requireValue(o.status !== 'committed');
  else {
    requireValue(o.status === 'committed');
    parseExpenseReviewReceipt(o.acknowledgement, review, proposal);
  }
  return structuredClone(o) as ExpenseReviewOutcome;
}
