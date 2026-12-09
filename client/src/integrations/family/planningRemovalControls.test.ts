import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { planningRemovalUiModel } from '../../../tests/helpers/planningRemovalUi';
import { createFxExpenseReviewSession } from './fxExpenseReviewSession';
import type { PlannerExpenseWorkspace } from './plannerExpenseWorkspacePort';
import { createSelectedPlanningExpenseDeleteSession } from './selectedPlanningExpenseDeleteSession';
beforeEach(() => {
  for (const [k, v] of Object.entries({
    VITE_SUPABASE_URL: 'http://127.0.0.1:58071',
    VITE_FAMILY_EXPENSE_READ_QUALIFICATION: 'local-v5',
    VITE_FAMILY_EXPENSE_COMMAND_QUALIFICATION: 'local-original-v1',
    VITE_FAMILY_EXPENSE_FX_RECOVERY_QUALIFICATION: 'local-original-v1',
    VITE_FAMILY_PAYMENT_RECOVERY_QUALIFICATION: 'local-original-v1',
    VITE_FAMILY_SETTLEMENT_READ_QUALIFICATION: 'local-complete-v1',
    VITE_FAMILY_COSTS_EXPENSE_DELETE_QUALIFICATION: 'local-exact-v1',
    VITE_FAMILY_EXPENSE_PLANNING_DELETE_QUALIFICATION: 'local-journal-v2',
    VITE_FAMILY_EXPENSE_PLANNING_DELETE_WORKSPACE_QUALIFICATION: 'local-workspace-v2',
    VITE_FAMILY_COSTS_PLANNING_REMOVAL_QUALIFICATION: 'local-controls-v2',
  }))
    vi.stubEnv(k, v);
});
afterEach(() => vi.unstubAllEnvs());
it('one selected removal retains its operation and choice across repeated review and submit clicks', async () => {
  const m = planningRemovalUiModel(),
    s = m.draft();
  const a = s.review('direct');
  expect(s.review('direct')).toBe(a);
  await expect(s.review('propose')).rejects.toThrow();
  await a;
  const send = s.submit();
  expect(s.submit()).toBe(send);
  await send;
  expect(m.attempts).toHaveLength(1);
});
it('changed saved planning is refused before any author dispatch', async () => {
  const m = planningRemovalUiModel(),
    changed = structuredClone(m.context);
  changed.planning.desired.day_count = 4;
  const port = { ...m.port, observe: async () => changed },
    s = createSelectedPlanningExpenseDeleteSession(
      port,
      { check: () => {}, ready: () => {}, trip: m.context.money.scope.trip_id },
      m.baseline,
      m.context
    );
  await expect(s.review('direct')).rejects.toThrow();
  await expect(s.submit()).rejects.toThrow();
  expect(m.attempts).toHaveLength(0);
});
it('a lost removal reply remains one held request and cannot change publication', async () => {
  const m = planningRemovalUiModel(),
    remove = vi.fn(async () => {
      throw Error('lost reply');
    }),
    s = createSelectedPlanningExpenseDeleteSession(
      { ...m.port, remove },
      { check: () => {}, ready: () => {}, trip: m.context.money.scope.trip_id },
      m.baseline,
      m.context
    );
  await s.review('direct');
  await expect(s.submit()).rejects.toThrow('lost reply');
  await expect(s.submit()).rejects.toThrow('lost reply');
  await expect(s.review('propose')).rejects.toThrow();
  expect(remove).toHaveBeenCalledOnce();
});
it('retired selected views refuse review and dispatch', async () => {
  const m = planningRemovalUiModel(),
    s = m.draft();
  m.close();
  await expect(s.review('direct')).rejects.toThrow();
  expect(m.attempts).toHaveLength(0);
});
function reviewer(author = false) {
  const m = planningRemovalUiModel({ author }),
    legacy = vi.fn(async () => ({ payload: { proposals: [] } })),
    workspace = {
      current: m.current,
      close: m.close,
      planningRemoval: m.port,
      fx: { reviews: { list: legacy }, deletionReviews: { list: legacy } },
    } as unknown as PlannerExpenseWorkspace;
  return { m, legacy, view: createFxExpenseReviewSession(workspace, () => {}) };
}
it.each(['approve', 'reject', 'withdraw'] as const)(
  'v2 %s is one observed decision without a v1 translation',
  async (decision) => {
    const { m, view } = reviewer(decision === 'withdraw'),
      selection = await view.select((await view.list())[0]);
    const send =
      decision === 'withdraw'
        ? view.withdraw(selection, 'Exact note')
        : view.decide(selection, decision === 'approve', 'Exact note');
    expect(
      decision === 'withdraw'
        ? view.withdraw(selection, 'Exact note')
        : view.decide(selection, decision === 'approve', 'Exact note')
    ).toBe(send);
    await send;
    expect(m.reviews).toHaveLength(1);
    expect(m.reviews[0]).toMatchObject({ p: m.proposal, args: { decision, note: 'Exact note' } });
    await expect(view.decide(selection, decision !== 'approve', 'Changed')).rejects.toThrow();
  }
);
it.each(['utf8', 'unobserved', 'permission', 'hash'] as const)(
  'v2 %s is refused without preparing a decision',
  async (kind) => {
    const { m, view } = reviewer(kind === 'permission');
    const row = (await view.list())[0];
    if (kind === 'hash') {
      await expect(view.select({ ...row, command_sha256: '0'.repeat(64) })).rejects.toThrow();
    } else {
      const selected = await view.select(row);
      await expect(
        view.decide(kind === 'unobserved' ? { ...selected } : selected, true, kind === 'utf8' ? '😀'.repeat(501) : null)
      ).rejects.toThrow();
    }
    expect(m.reviews).toHaveLength(0);
    expect(view.held()).toBe(false);
  }
);
it('ordinary source admission stays closed even when every local flag is present', async () => {
  vi.stubEnv('VITE_SUPABASE_URL', 'https://remote-source.fixture.invalid');
  const m = planningRemovalUiModel();
  await expect(m.draft().review('direct')).rejects.toThrow();
  expect(m.observations).toHaveLength(0);
});
