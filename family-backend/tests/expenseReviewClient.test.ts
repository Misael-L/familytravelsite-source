import { beforeEach, expect, it, vi } from 'vitest';
import wire from './expenseReviewFixture.json';
import expenseWire from './expenseSqlFixture.json';
import {
  parseExpenseProposal,
  parseExpenseReview,
  type ExpenseProposal,
} from '../src/lib/costs/expenseReview';
import { createExpenseReviewClient, parseExpenseReviewOriginal } from '../src/lib/costs/expenseReviewClient';
import { parseExactExpenseState, type ExpenseScope } from '../src/lib/costs/expenseContract';
let detail: ExpenseProposal, scope: ExpenseScope, source: string, surface: 'web' | 'native', active: boolean;
const list = vi.fn(),
  read = vi.fn(),
  review = vi.fn(),
  outcome = vi.fn();
const client = () =>
  createExpenseReviewClient(
    { list, detail: read, review, outcome },
    {
      scope: () => scope,
      source: () => source,
      surface,
      assertCurrent: () => {
        if (!active) throw Error('Owner ended');
      },
    }
  );
const original = (accept = true) =>
  client().prepare(detail, { operation_id: wire.review.operation_id, accept, note: null });
beforeEach(() => {
  detail = { ...parseExpenseProposal(wire.detail), native_controls: true };
  scope = structuredClone(detail.scope);
  source = 'http://127.0.0.1:58071';
  surface = 'native';
  active = true;
  list.mockReset().mockResolvedValue({ ...wire.list, native_controls: true });
  read.mockReset().mockImplementation(async () => structuredClone(detail));
  review.mockReset().mockResolvedValue(wire.receipt);
  outcome.mockReset().mockImplementation(async () => ({ ...wire.outcome, current_scope: scope }));
});
it('reads checked proposal lists/details and freezes prepared business/reviewer originals independently', async () => {
  const c = client();
  expect((await c.list(scope.trip_id)).proposals).toHaveLength(1);
  expect(await c.detail(scope.trip_id, detail.proposal_id)).toEqual(detail);
  const p = original();
  expect(p.command).toEqual(parseExpenseReview(wire.review));
  expect(p.proposal.original).not.toHaveProperty('scope');
  expect(Object.isFrozen(p.command)).toBe(true);
  expect(Object.isFrozen(p.proposal.original)).toBe(true);
});
it('submits only the frozen exact review and binds the nested author result', async () => {
  const p = original();
  expect(await client().review(p, detail)).toEqual(wire.receipt);
  expect(review).toHaveBeenCalledExactlyOnceWith(p.command);
});
it.each(['can_review', 'native_controls', 'resolution'] as const)(
  'refuses %s before preparing or dispatching',
  async (field) => {
    const p = original();
    if (field === 'resolution') detail.resolution = 'approved';
    else detail[field] = false;
    expect(() => original()).toThrow();
    await expect(client().review(p, detail)).rejects.toThrow();
    expect(review).not.toHaveBeenCalled();
  }
);
it('does not require the author old session or substitute the reviewer scope into the author business command', async () => {
  const p = original();
  expect(p.proposal.author_person_id).not.toBe(p.command.scope.person_id);
  await client().review(p, detail);
  expect(review.mock.calls[0][0]).not.toHaveProperty('desired');
});
it('a successor may inspect/cancel but cannot replay the predecessor review', async () => {
  const p = original();
  scope = { ...scope, session_id: crypto.randomUUID() };
  await expect(client().review(p, detail)).rejects.toThrow();
  expect(review).not.toHaveBeenCalled();
  expect((await client().outcome(p, true)).status).toBe('committed');
  expect(outcome).toHaveBeenCalledExactlyOnceWith(p.command, true);
});
it.each(['source', 'family_id', 'person_id', 'user_id', 'trip_id'] as const)(
  'refuses a foreign %s original',
  async (field) => {
    const p = original();
    if (field === 'source') source = 'https://other.invalid';
    else scope = { ...scope, [field]: crypto.randomUUID() };
    await expect(client().outcome(p)).rejects.toThrow();
    expect(outcome).not.toHaveBeenCalled();
  }
);
it('changed proposal bytes/hash cannot replace the original business decision', async () => {
  const p = original(),
    changed = structuredClone(detail);
  if (!changed.original.desired) throw Error('Expected a create original');
  changed.original.desired.name = 'Changed business original';
  await expect(client().review(p, changed)).rejects.toThrow();
  expect(review).not.toHaveBeenCalled();
});
it('refuses stale approval but can reject without rebasing the retained business original', async () => {
  const approval = original(),
    rejection = original(false),
    changed = structuredClone(detail);
  changed.current_state = parseExactExpenseState({
    ...structuredClone(expenseWire.records.ticket_context.state),
    id: detail.original.expense_id,
    trip_id: detail.scope.trip_id,
  });
  expect(changed.current_state).not.toEqual(detail.current_state);
  await expect(client().review(approval, changed)).rejects.toThrow();
  expect(review).not.toHaveBeenCalled();
  review.mockResolvedValue({
    ...wire.receipt,
    decision: 'rejected',
    result: {
      ...wire.receipt.result,
      status: 'rejected',
      changed: false,
      trip_revision_after: null,
      expense_revision_after: null,
      expense_sha256_after: null,
    },
  });
  expect((await client().review(rejection, changed)).decision).toBe('rejected');
  expect(review).toHaveBeenCalledExactlyOnceWith(rejection.command);
  expect(rejection.proposal.current_state).toBe(null);
});
it('refuses a changed caller surface during a pending reply', async () => {
  const owner = {
    scope: () => scope,
    source: () => source,
    surface: 'native' as 'native' | 'web',
    assertCurrent: () => {},
  };
  const c = createExpenseReviewClient({ list, detail: read, review, outcome }, owner);
  const p = c.prepare(detail, { operation_id: wire.review.operation_id, accept: true, note: null });
  review.mockImplementationOnce(async () => {
    owner.surface = 'web';
    return wire.receipt;
  });
  await expect(c.review(p, detail)).rejects.toThrow();
});
it.each(['source', 'session', 'owner'] as const)(
  'fences both response outcomes after %s drift',
  async (kind) => {
    for (const failed of [false, true]) {
      const p = original();
      review.mockImplementationOnce(async () => {
        if (kind === 'source') source = 'https://other.invalid';
        if (kind === 'session') scope = { ...scope, session_id: crypto.randomUUID() };
        if (kind === 'owner') active = false;
        if (failed) throw Error('Old response');
        return wire.receipt;
      });
      await expect(client().review(p, detail)).rejects.not.toThrow('Old response');
      scope = structuredClone(detail.scope);
      source = p.source_url;
      active = true;
    }
  }
);
it('rejects malformed original/proposal/decision tuples and fabricated outcomes', async () => {
  const p = original();
  expect(() =>
    parseExpenseReviewOriginal({ ...p, proposal: { ...p.proposal, command_sha256: '0'.repeat(64) } })
  ).toThrow();
  outcome.mockResolvedValue({ ...wire.outcome, operation_id: crypto.randomUUID() });
  await expect(client().outcome(p)).rejects.toThrow();
});
