import type { SupabaseClient } from '@supabase/supabase-js';
import 'fake-indexeddb/auto';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import {
  ActualPlannerTransport,
  CompleteRemovalPlannerHarness,
  needPlanner as need,
  type RemovalPlannerConfig,
} from '../../../tests/helpers/planningRemovalPlanner';
import { installTestLocks } from '../../../tests/helpers/webLocks';
import { captureWriteSession } from '../../sync/writeSession';
import { checkedExpensePlanningDeleteEntry, readExpensePlanningDeleteJournal } from './expensePlanningDeleteJournal';
import { currentPlannerBoundaryOwner } from './plannerBoundaryOwner';
const provider = vi.hoisted(() => ({ source: '', client: null as SupabaseClient | null }));
vi.mock('@family/backend/supabase/client', () => ({ getSupabaseBrowserClient: () => provider.client }));
vi.mock('@family/backend/supabase/env', () => ({ getSupabaseUrl: () => provider.source }));
const config = process.env.FAMILY_PLANNING_REMOVAL_PLANNER_LIVE_CONFIG;
async function directPublication(h: CompleteRemovalPlannerHarness) {
  expect(h.head().expenses.entries).toHaveLength(7);
  expect(h.state().files).toHaveLength(1);
  expect(h.state().days).toHaveLength(3);
  const days = h.state().days.map((d) => need(h.repo().knownViews()).ids.uuid('day', d.id)),
    work = await h.removal(0);
  expect(work.context.planning.desired).toMatchObject({ person_count: 2, day_count: 3 });
  await work.draft.review('direct');
  expect(h.writes()).toBe(0);
  expect((await work.draft.submit()).status).toBe('committed');
  expect(h.head().expenses.entries).toHaveLength(6);
  expect(h.state().files).toHaveLength(1);
  expect(h.state().days.map((d) => need(h.repo().knownViews()).ids.uuid('day', d.id))).toEqual(days);
  expect(currentPlannerBoundaryOwner()?.get()).not.toBeNull();
  return days;
}
async function interruptedPublication(h: CompleteRemovalPlannerHarness) {
  const work = await h.removal(1);
  await work.draft.review('direct');
  const before = h.state().familyCosts;
  h.transport.failRead = 'get_family_trip_files_workspace_v1';
  await expect(work.draft.submit()).rejects.toBeDefined();
  expect(h.writes()).toBe(2);
  expect(h.state().familyCosts).toBe(before);
  expect(currentPlannerBoundaryOwner()?.get()).toBeNull();
  const task = need(await need(currentPlannerBoundaryOwner()?.getProblem()?.taskRecovery).inspect());
  expect(await task.check()).toBe('committed');
  expect(h.writes()).toBe(2);
  expect(h.head().expenses.entries).toHaveLength(5);
  expect(currentPlannerBoundaryOwner()?.getProblem()).toBeNull();
  expect(currentPlannerBoundaryOwner()?.get()).not.toBeNull();
  await h.mount(h.config.owner_session, h.config.owner);
  expect(h.head().expenses.entries).toHaveLength(5);
  expect(h.writes()).toBe(2);
}
async function interruptedReply(h: CompleteRemovalPlannerHarness) {
  const work = await h.removal(2);
  await work.draft.review('direct');
  h.transport.drop = 'save_family_expense_fx_delete_v2';
  await expect(work.draft.submit()).rejects.toBeDefined();
  const task = await h.cold();
  expect(await task.check()).toBe('committed');
  expect(h.writes()).toBe(3);
  expect(h.head().expenses.entries).toHaveLength(4);
}
async function reviewDecisions(h: CompleteRemovalPlannerHarness) {
  let work = await h.removal(3);
  await work.draft.review('propose');
  let result = await work.draft.submit();
  expect(result.status).toBe('proposed');
  let port = await h.port(),
    proposal = await port.proposal(need(result.outcome.acknowledgement?.proposal_id));
  expect((await port.review(proposal, { operation_id: randomUUID(), decision: 'withdraw', note: null })).status).toBe(
    'committed'
  );
  expect(h.head().expenses.entries).toHaveLength(4);
  work = await h.removal(3);
  await work.draft.review('propose');
  result = await work.draft.submit();
  const proposalId = need(result.outcome.acknowledgement?.proposal_id);
  await h.mount(h.config.reviewer_session, h.config.reviewer);
  port = await h.port();
  proposal = await port.proposal(proposalId);
  expect(proposal.can_review).toBe(true);
  h.transport.drop = 'review_family_expense_fx_delete_v2';
  await expect(
    port.review(proposal, { operation_id: randomUUID(), decision: 'approve', note: 'Complete planner approval' })
  ).rejects.toBeDefined();
  const task = await h.cold();
  expect(await task.check()).toBe('committed');
  expect(h.head().expenses.entries).toHaveLength(3);
  expect(h.writes()).toBe(7);
}
async function stagingScopeFences(h: CompleteRemovalPlannerHarness) {
  for (const [index, kind] of [
    [5, 'source'],
    [6, 'account'],
  ] as const) {
    await h.mount(h.config.owner_session, h.config.owner);
    const before = h.state().familyCosts,
      work = await h.removal(index);
    await work.draft.review('direct');
    h.transport.afterRead = {
      rpc: 'get_family_trip_files_workspace_v1',
      run: async () => {
        if (kind === 'source') {
          h.provider.source = 'http://127.0.0.1:58074';
          h.repo().refreshContext();
        } else expect((await need(h.sdk).auth.setSession(h.config.reviewer_session)).error).toBeNull();
      },
    };
    await expect(work.draft.submit()).rejects.toBeDefined();
    expect(h.state().familyCosts).toBe(before);
    expect(currentPlannerBoundaryOwner()?.get()).toBeNull();
    h.provider.source = h.config.api;
    await h.mount(h.config.owner_session, h.config.owner);
    expect(h.head().expenses.entries).toHaveLength(index === 5 ? 2 : 1);
  }
  expect(h.writes()).toBe(9);
}
async function scopeRefusals(h: CompleteRemovalPlannerHarness) {
  let work = await h.removal(4);
  await work.draft.review('direct');
  h.provider.source = 'http://127.0.0.1:58074';
  h.repo().refreshContext();
  await expect(work.draft.submit()).rejects.toBeDefined();
  expect(h.writes()).toBe(9);
  h.provider.source = h.config.api;
  await h.mount(h.config.reviewer_session, h.config.reviewer);
  work = await h.removal(4);
  await work.draft.review('direct');
  expect((await need(h.sdk).auth.setSession(h.config.owner_session)).error).toBeNull();
  await expect(work.draft.submit()).rejects.toBeDefined();
  expect(h.writes()).toBe(9);
}
it.skipIf(!config)(
  'actual complete planner publishes v2 removals and decisions and recovers interrupted reads and replies without replay',
  async () => {
    if (!config?.startsWith('/private/tmp/family-removal-planner301-'))
      throw Error('Owned fixture configuration required');
    const c = JSON.parse(readFileSync(config, 'utf8')) as RemovalPlannerConfig,
      h = new CompleteRemovalPlannerHarness(c, provider, new ActualPlannerTransport(c.api));
    try {
      installTestLocks();
      Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
      for (const [k, v] of Object.entries({
        VITE_SUPABASE_URL: c.api,
        VITE_DATA_PLANE: 'supabase',
        VITE_FAMILY_EXPENSE_READ_QUALIFICATION: 'local-v5',
        VITE_FAMILY_EXPENSE_COMMAND_QUALIFICATION: 'local-original-v1',
        VITE_FAMILY_EXPENSE_FX_RECOVERY_QUALIFICATION: 'local-original-v1',
        VITE_FAMILY_RECEIPT_RECOVERY_QUALIFICATION: 'local-original-v1',
        VITE_FAMILY_EXPENSE_BUNDLE_RECOVERY_QUALIFICATION: 'local-original-v1',
        VITE_FAMILY_PAYMENT_RECOVERY_QUALIFICATION: 'local-original-v1',
        VITE_FAMILY_SETTLEMENT_READ_QUALIFICATION: 'local-complete-v1',
        VITE_FAMILY_COSTS_EXPENSE_DELETE_QUALIFICATION: 'local-exact-v1',
        VITE_FAMILY_EXPENSE_PLANNING_DELETE_QUALIFICATION: 'local-journal-v2',
        VITE_FAMILY_EXPENSE_PLANNING_DELETE_WORKSPACE_QUALIFICATION: 'local-workspace-v2',
        VITE_FAMILY_COSTS_PLANNING_REMOVAL_QUALIFICATION: 'local-controls-v2',
      }))
        vi.stubEnv(k, v);
      await h.mount(c.owner_session, c.owner);
      const days = await directPublication(h);
      await interruptedPublication(h);
      await interruptedReply(h);
      await reviewDecisions(h);
      await stagingScopeFences(h);
      const entries = (await readExpensePlanningDeleteJournal(captureWriteSession())).entries;
      expect(entries.some((e) => checkedExpensePlanningDeleteEntry(e).phase === 'committed')).toBe(true);
      expect(h.state().files).toHaveLength(1);
      expect(h.state().days.map((d) => need(h.repo().knownViews()).ids.uuid('day', d.id))).toEqual(days);
      await scopeRefusals(h);
    } finally {
      await h.close();
      vi.unstubAllEnvs();
      vi.restoreAllMocks();
    }
  },
  180000
);
