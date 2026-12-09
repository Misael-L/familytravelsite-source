import { beforeEach, expect, it, vi } from 'vitest';
import wire from './expenseSqlFixture.json';
import reviewWire from './expenseReviewFixture.json';
import {
  createExpenseRpc,
  expenseRpc,
  expenseCommandPort,
  type ExpenseRpcArgs,
} from '../src/data/supabase/expenseRpc';
import { expenseReviewPort } from '../src/data/supabase/expenseReviewRpc';
import { withFamilyOperationContext } from '../src/data/supabase/operationContext';
import { parseExpenseCommand } from '../src/lib/costs/expenseContract';
import { parseExpenseReview } from '../src/lib/costs/expenseReview';
const state = vi.hoisted(() => ({
  rpc: vi.fn(),
  auth: vi.fn(),
  source: 'http://127.0.0.1:58071',
  client: {} as { rpc: ReturnType<typeof vi.fn> },
}));
vi.mock('../src/data/supabase/client', () => ({ getSupabaseBrowserClient: () => state.client }));
vi.mock('../src/data/supabase/env', () => ({ getSupabaseUrl: () => state.source }));
vi.mock('../src/data/supabase/stayRpc', () => ({ stayAuthIdentity: () => state.auth() }));
const command = () => parseExpenseCommand(wire.records.original),
  review = () => parseExpenseReview(reviewWire.review);
const args: ExpenseRpcArgs = {
  get_family_expense_command_context_v1: {
    p_trip_id: command().scope.trip_id,
    p_expense_id: command().expense_id,
    p_currency_code: 'USD',
    p_reservation_id: null,
  },
  save_family_expense_command_v1: { p_command: command() },
  get_family_expense_command_outcome_v1: { p_command: command(), p_cancel: false },
  review_family_expense_command_v1: { p_command: review() },
  get_family_expense_review_outcome_v1: { p_command: review(), p_cancel: false },
  get_family_expense_proposals_v1: { p_trip_id: command().scope.trip_id },
  get_family_expense_proposal_v1: { p_trip_id: review().scope.trip_id, p_proposal_id: review().proposal_id },
  get_family_expense_snapshot_v1: { p_trip_id: command().scope.trip_id },
};
beforeEach(() => {
  state.source = 'http://127.0.0.1:58071';
  state.rpc.mockReset().mockResolvedValue({ data: { format: 'synthetic wire' }, error: null });
  state.client = { rpc: state.rpc };
  state.auth
    .mockReset()
    .mockResolvedValue({ user_id: command().scope.user_id, session_id: command().scope.session_id });
});
it.each(Object.keys(args) as (keyof ExpenseRpcArgs)[])(
  'uses the exact public wrapper and fields for %s',
  async (name) => {
    const input = args[name],
      p = 'p_command' in input ? input.p_command : undefined;
    if (p) state.auth.mockResolvedValue({ user_id: p.scope.user_id, session_id: p.scope.session_id });
    expect(await expenseRpc(name, input)).toEqual({ format: 'synthetic wire' });
    expect(state.rpc).toHaveBeenCalledExactlyOnceWith(name, input);
  }
);
it.each([
  ['legacy', 'save_family_stay_v1', {}],
  [
    'actor override',
    'get_family_expense_snapshot_v1',
    { ...args.get_family_expense_snapshot_v1, p_actor_user_id: command().scope.user_id },
  ],
  ['missing cancellation choice', 'get_family_expense_command_outcome_v1', { p_command: command() }],
  [
    'numeric money',
    'save_family_expense_command_v1',
    { p_command: { ...command(), desired: { ...command().desired, total: 10.01 } } },
  ],
  [
    'missing target',
    'get_family_expense_command_context_v1',
    { ...args.get_family_expense_command_context_v1, p_reservation_id: undefined },
  ],
] as const)('refuses %s before accessing authentication or RPC', async (_label, name, input) => {
  await expect(expenseRpc(name as never, input as never)).rejects.toThrow();
  expect(state.rpc).not.toHaveBeenCalled();
  expect(state.auth).not.toHaveBeenCalled();
});
it('uses the real command/reviewer port mappings without raw-table or legacy fallback', async () => {
  await expenseCommandPort().context({
    trip_id: command().scope.trip_id,
    expense_id: command().expense_id,
    currency_code: 'USD',
    reservation_id: null,
  });
  await expenseCommandPort().save(command());
  await expenseCommandPort().outcome(command(), true);
  state.auth.mockResolvedValue({ user_id: review().scope.user_id, session_id: review().scope.session_id });
  await expenseReviewPort().list(review().scope.trip_id);
  await expenseReviewPort().detail(review().scope.trip_id, review().proposal_id);
  await expenseReviewPort().review(review());
  await expenseReviewPort().outcome(review(), true);
  expect(state.rpc.mock.calls.map((c) => c[0])).toEqual([
    'get_family_expense_command_context_v1',
    'save_family_expense_command_v1',
    'get_family_expense_command_outcome_v1',
    'get_family_expense_proposals_v1',
    'get_family_expense_proposal_v1',
    'review_family_expense_command_v1',
    'get_family_expense_review_outcome_v1',
  ]);
});
it('refuses a predecessor sign-in for a save but permits successor outcome recovery', async () => {
  state.auth.mockResolvedValue({ user_id: command().scope.user_id, session_id: crypto.randomUUID() });
  await expect(expenseCommandPort().save(command())).rejects.toThrow('sign-in');
  expect(state.rpc).not.toHaveBeenCalled();
  await expenseCommandPort().outcome(command(), false);
  expect(state.rpc).toHaveBeenCalledOnce();
});
it('refuses another user before any original operation request', async () => {
  state.auth.mockResolvedValue({ user_id: crypto.randomUUID(), session_id: command().scope.session_id });
  await expect(expenseCommandPort().outcome(command(), false)).rejects.toThrow('sign-in');
  expect(state.rpc).not.toHaveBeenCalled();
});
it('binds query calls to the host captured sign-in independently of editable request data', async () => {
  const call = createExpenseRpc({ user_id: command().scope.user_id, session_id: crypto.randomUUID() });
  await expect(call('get_family_expense_snapshot_v1', args.get_family_expense_snapshot_v1)).rejects.toThrow(
    'sign-in'
  );
  expect(state.rpc).not.toHaveBeenCalled();
});
it.each(['source', 'client', 'sign-in', 'owner'] as const)(
  'fences successful and failed responses after %s drift',
  async (kind) => {
    for (const failed of [false, true]) {
      let active = true;
      const client = state.client,
        origin = state.source;
      state.rpc.mockImplementationOnce(async () => {
        if (kind === 'source') state.source = 'https://other.invalid';
        if (kind === 'client') state.client = { rpc: vi.fn() };
        if (kind === 'sign-in')
          state.auth.mockResolvedValue({ user_id: command().scope.user_id, session_id: crypto.randomUUID() });
        if (kind === 'owner') active = false;
        if (failed) throw Error('Old response');
        return { data: 'stale', error: null };
      });
      await expect(
        withFamilyOperationContext(
          {
            assertCurrent: () => {
              if (!active) throw Error('Owner ended');
            },
          },
          () => expenseCommandPort().save(command())
        )
      ).rejects.not.toThrow('Old response');
      state.source = origin;
      state.client = client;
      state.auth.mockResolvedValue({
        user_id: command().scope.user_id,
        session_id: command().scope.session_id,
      });
    }
  }
);
it('preserves the captured argument bytes while authentication is pending', async () => {
  let release!: () => void;
  const wait = new Promise<void>((r) => (release = r));
  state.auth.mockImplementationOnce(async () => {
    await wait;
    return { user_id: command().scope.user_id, session_id: command().scope.session_id };
  });
  const input = command(),
    before = structuredClone(input),
    pending = expenseCommandPort().save(input);
  if (input.desired) input.desired.note = 'Later edit';
  release();
  await pending;
  expect(state.rpc.mock.calls[0][1]).toEqual({ p_command: before });
});
it('returns the current server refusal unchanged after both lifecycle checks pass', async () => {
  const error = { code: '42501', message: 'Current Family permission required' };
  state.rpc.mockResolvedValue({ data: null, error });
  await expect(expenseCommandPort().save(command())).rejects.toBe(error);
});
