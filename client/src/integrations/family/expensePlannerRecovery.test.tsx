import {recoveryEnglish} from '../../../tests/helpers/recoveryText';
import {activateFamilyFrontend} from './runtime';
import { syntheticExpenseFxCurrent } from '../../../tests/helpers/familyExpenseFx';
import { projectExpenseFxExpenses } from './expenseFxPublication';
import { parseExpenseSnapshot } from '@family/backend/lib/costs/expenseSnapshot';
import { parseExpenseOriginal } from '@family/backend/lib/costs/expenseCommandClient';
import { parseExpenseReviewOriginal } from '@family/backend/lib/costs/expenseReviewClient';
import 'fake-indexeddb/auto';
import { useState, useSyncExternalStore } from 'react';
import { Route, Routes } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import reviewWire from '../../../../family-backend/tests/expenseReviewFixture.json';
import commandWire from '../../../../family-backend/tests/expenseSqlFixture.json';
import { exactTripCapture } from '../../../tests/helpers/familyCompleteTripV5';
import { resetOfflineTestDatabase } from '../../../tests/helpers/offlineDb';
import { cleanup, fireEvent, render, screen, waitFor } from '../../../tests/helpers/render';
import { resetAllStores } from '../../../tests/helpers/store';
import { installTestLocks } from '../../../tests/helpers/webLocks';
import { offlineDb } from '../../db/offlineDb';
import { ORIGINAL_COMMAND_ARCHIVE_KEY, originalCommandDomains } from '../../db/originalCommandArchive';
import { useTripStore } from '../../store/tripStore';
import { setAuthed } from '../../sync/authGate';
import { _resetNetworkMode, setForcedOffline } from '../../sync/networkMode';
import { installFamilyCommandRetention } from '../../sync/retainedCommand';
import { captureWriteSession } from '../../sync/writeSession';
import { projectCompleteTrip } from './completeTripProjection';
import { serializeCompleteTripV5 } from './completeTripV5';
import { expenseArchiveSnapshot, preserveExpenseDecision } from './expenseCommandArchive';
import { expenseCommandQueue } from './expenseCommandOriginal';
import { assertExpenseCurrentPublication } from './expenseCurrentPublication';
import { expenseReviewArchiveSnapshot, preserveExpenseReviewDecision } from './expenseReviewArchive';
import { expenseReviewQueue } from './expenseReviewOriginal';
import { FamilyPlannerReadProblem } from './FamilyPlannerReadProblem';
import { FamilyPlannerTaskRecovery } from './FamilyPlannerTaskRecovery';
import { PlannerBoundaryOwner, installPlannerBoundaryOwner } from './plannerBoundaryOwner';
import { PlannerCohortReads } from './plannerCohortReads';
import { FamilyPlannerControllerContext } from './plannerControllerContext';
import { createPlannerExpenseRecovery } from './plannerExpenseRecovery';
import {
  createPlannerExpenseWorkspacePort,
  type PlannerExpenseWorkspace,
  type PlannerExpenseWorkspacePort,
} from './plannerExpenseWorkspacePort';
import type { PlannerRecoveryResult } from './plannerTaskRecovery';
import { FamilyFrontendRepository, type FamilySession } from './repository';
import { usePlannerExpenseWorkspace } from './usePlannerExpenseWorkspace';

const sdk = vi.hoisted(() => ({
  source: 'http://127.0.0.1:58071',
  rpc: vi.fn(),
  auth: vi.fn(),
  client: {} as { rpc: ReturnType<typeof vi.fn> },
}));
vi.mock('@family/backend/supabase/client', () => ({ getSupabaseBrowserClient: () => sdk.client }));
vi.mock('@family/backend/supabase/env', () => ({ getSupabaseUrl: () => sdk.source }));
vi.mock('@family/backend/supabase/stayRpc', async (imported) => ({
  ...(await imported<object>()),
  stayAuthIdentity: () => sdk.auth(),
}));
let c: ReturnType<typeof exactTripCapture>,
  repo: FamilyFrontendRepository,
  actor: FamilySession,
  boundary: PlannerBoundaryOwner,
  reads: PlannerCohortReads,
  release: () => void;
let proposal = false, receiptView = false, fxView = false;
let stopRetention = () => {};
let selectedPort: PlannerExpenseWorkspacePort | undefined;
let sid: string,
  disposed: boolean,
  kind: 'expense' | 'review',
  result: PlannerRecoveryResult,
  failBundle: boolean;
const loader = vi.fn();
function originalExpense() {
  return parseExpenseOriginal({
    format: 'family.expense-intent.v1',
    source_url: sdk.source,
    command: {
      ...commandWire.records.original,
      publication: proposal ? 'propose' : 'direct',
      scope: c.data.expenses.scope,
      observation: { ...commandWire.records.original.observation, trip_revision: c.data.core.trip_revision },
    },
  });
}
function originalReview() {
  const scope = c.data.expenses.scope,
    proposal = { ...structuredClone(reviewWire.detail), scope, native_controls: true };
  proposal.original.observation.trip_revision = c.data.core.trip_revision;
  return parseExpenseReviewOriginal({
    format: 'family.expense-review-intent.v1',
    source_url: sdk.source,
    command: { ...reviewWire.review, scope },
    proposal,
  });
}
const original = () => (kind === 'expense' ? originalExpense() : originalReview());
async function seed(archived = false, journalOnly = false) {
  const p = original(),
    owner = captureWriteSession(),
    native = (await repo.views()).ids.register('trip', p.command.scope.trip_id);
  if (kind === 'expense') await expenseCommandQueue.retain(owner, originalExpense(), native);
  else await expenseReviewQueue.retain(owner, originalReview(), native);
  const row = await offlineDb.mutationQueue.get(p.command.operation_id);
  if (!row) throw Error('Missing synthetic original');
  if (archived) {
    if (kind === 'expense')
      await preserveExpenseDecision(owner, await expenseArchiveSnapshot(owner), row, null);
    else await preserveExpenseReviewDecision(owner, await expenseReviewArchiveSnapshot(owner), row, null);
  }
  if (journalOnly) await offlineDb.mutationQueue.delete(row.id);
  return row;
}
async function currentBundle() {
  const captured = {
    ...c,
    data: {
      ...c.data,
      expenses: { ...c.data.expenses, scope: { ...c.data.expenses.scope, session_id: sid } },
    },
  };
  const envelope = await serializeCompleteTripV5(captured),
    projected = await projectCompleteTrip(envelope, () => {});
  return {
    ...projected.bundle,
    ...(receiptView ? { familyExpenseSnapshot: receiptSnapshot(), budgetItems: projected.bundle.budgetItems.map(row => ({...row,receipts:[]})), files: [] } : {}),
    ...(fxView ? { familyExpenseSnapshot: syntheticExpenseFxCurrent(receiptSnapshot()), budgetItems: projectExpenseFxExpenses(syntheticExpenseFxCurrent(receiptSnapshot()), await repo.views(), []), files: [] } : {}),
    familyFileWorkspace: null,
    familyPackingProjection: projected.packing,
    familyStayProjection: { accommodations: projected.accommodations ?? [], generation: envelope.generation },
  };
}
function receipt() {
  const p = originalExpense();
  return {
    ...commandWire.records.receipt,
    operation_id: p.command.operation_id,
    trip_id: p.command.scope.trip_id,
    trip_revision_before: p.command.observation.trip_revision,
    trip_revision_after: c.data.core.trip_revision,
    status: result,
    proposal_id: proposal ? 'fc257000-0000-4000-8000-000000000101' : null,
    ...(result === 'committed'
      ? {}
      : {
          changed: false,
          trip_revision_after: null,
          expense_revision_after: null,
          expense_sha256_after: null,
        }),
  };
}
beforeEach(async () => {
  resetAllStores();
  await resetOfflineTestDatabase();
  installTestLocks();
  _resetNetworkMode();
  setAuthed(true);
  sdk.source = 'http://127.0.0.1:58071';
  vi.stubEnv('VITE_FAMILY_EXPENSE_READ_QUALIFICATION', 'local-v5');
  vi.stubEnv('VITE_FAMILY_EXPENSE_COMMAND_QUALIFICATION', 'local-original-v1');
  c = exactTripCapture();
  sid = c.data.expenses.scope.session_id;
  disposed = false;
  kind = 'expense';
  proposal = false;
  receiptView = false;
  fxView = false;
  result = 'committed';
  failBundle = false;
  selectedPort = undefined;
  const s = c.scope;
  actor = {
    userId: s.user_id,
    familyId: s.family_id,
    personId: s.person_id,
    user: {
      username: 'Synthetic startup',
      email: 'startup@fixture.invalid',
      avatar_url: null,
      created_at: '2026-01-01',
    },
  };
  repo = new FamilyFrontendRepository(
    async () => actor,
    undefined,
    () => ({ source: sdk.source, userId: actor.userId, personId: actor.personId, familyId: actor.familyId })
  );
  await repo.session();
  (await repo.views()).ids.register('trip', s.trip_id);
  sdk.auth.mockReset().mockImplementation(async () => ({ user_id: actor.userId, session_id: sid }));
  sdk.client = { rpc: sdk.rpc };
  sdk.rpc.mockReset().mockImplementation(async (name, args) => {
    if (name === 'get_family_expense_snapshot_v1')
      return {
        data: { ...c.data.expenses, scope: { ...c.data.expenses.scope, session_id: sid } },
        error: null,
      };
    if (name === 'get_family_expense_command_outcome_v1')
      return {
        data: {
          format: 'family.expense-outcome.v1',
          current_scope: { ...c.data.expenses.scope, session_id: sid },
          operation_id: args.p_command.operation_id,
          expense_id: args.p_command.expense_id,
          status: result,
          acknowledgement: result === 'unknown' || result === 'cancelled' ? null : receipt(),
        },
        error: null,
      };
    if (name === 'get_family_expense_review_outcome_v1') {
      const p = originalReview();
      const ack = {
        ...structuredClone(reviewWire.receipt),
        result: {
          ...structuredClone(reviewWire.receipt.result),
          trip_id: p.command.scope.trip_id,
          trip_revision_before: p.proposal.original.observation.trip_revision,
          trip_revision_after: c.data.core.trip_revision,
        },
      };
      return {
        data: {
          format: 'family.expense-review-outcome.v1',
          current_scope: { ...c.data.expenses.scope, session_id: sid },
          operation_id: p.command.operation_id,
          proposal_id: p.command.proposal_id,
          status: result,
          acknowledgement: result === 'committed' ? ack : null,
        },
        error: null,
      };
    }
    if (name === 'get_family_expense_snapshot_v2') return { data: receiptSnapshot(), error: null };
    if (name === 'get_family_expense_snapshot_v3') return { data: syntheticExpenseFxCurrent(receiptSnapshot()), error: null };
    throw Error('Unexpected request ' + name);
  });
  boundary = new PlannerBoundaryOwner(repo, {} as never, {
    get expenseWorkspace() {
      return selectedPort;
    },
  });
  release = installPlannerBoundaryOwner(boundary);
  loader.mockReset().mockImplementation(async (_trip, _signal, guard) => {
    await guard.check();
    if (failBundle) throw Error('Complete bundle refused');
    return currentBundle();
  });
  reads = new PlannerCohortReads(repo, {} as never, loader as never, {
    boundary,
    coherentStays: true,
    expenseCommands: true,
    get receiptCommands() { return receiptView; },
    get expenseFx() { return fxView; },
    disposed: () => disposed,
    source: () => sdk.source,
    reset: () => {},
    tasks: () => {},
    packing: () => {},
  });
});
afterEach(async () => {
  stopRetention();
  cleanup();
  release();
  reads.cancel();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  _resetNetworkMode();
  setAuthed(false);
  await resetOfflineTestDatabase();
});

async function selectedWorkspace(bundles = false) {
  await reads.load(c.scope.trip_id);
  stopRetention = installFamilyCommandRetention();
  const port = createPlannerExpenseWorkspacePort(repo, {
    qualified: true,
    receiptCommands: bundles,
    expenseBundles: bundles,
    expenseFx: fxView,
    source: () => sdk.source,
    disposed: () => disposed,
    reads: () => reads,
    boundary: () => boundary,
  });
  selectedPort = port;
  return { port, workspace: await port.open(c.scope.trip_id) };
}
it.each([false, true])('checks bundle upload admission through the selected planner facade (open=%s)', async (open) => {
  vi.stubEnv('VITE_FAMILY_RECEIPT_RECOVERY_QUALIFICATION', 'local-original-v1');
  vi.stubEnv('VITE_FAMILY_EXPENSE_BUNDLE_RECOVERY_QUALIFICATION', 'local-original-v1');
  const { workspace } = await selectedWorkspace(true),
    b = workspace.bundles;
  if (!b) throw Error('Missing modeled bundle facade');
  const p = originalExpense().command,
    before = boundary.get();
  sdk.rpc.mockResolvedValueOnce({
    data: {
      format: 'family.expense-bundle-upload-preflight.v1',
      scope: p.scope,
      expense_id: p.expense_id,
      publication: 'direct',
      targets: p.targets,
      observation: p.observation,
      authority: { costs: true, files_metadata: true, upload: true },
      admission: { uploads: open, commands: open, native_controls: open },
    },
    error: null,
  });
  const pending = b.preflight({ expense_id: p.expense_id, ...p.targets, publication: 'direct' });
  if (open) expect((await pending).admission.uploads).toBe(true);
  else await expect(pending).rejects.toThrow('not admitted');
  expect(sdk.rpc.mock.calls[sdk.rpc.mock.calls.length - 1]?.[0]).toBe('get_family_expense_bundle_upload_preflight_v1');
  expect(boundary.get()).toBe(before);
  expect(boundary.getProblem()).toBeNull();
  expect(await offlineDb.familyFileUploads.count()).toBe(0);
  expect(await offlineDb.mutationQueue.count()).toBe(0);
});
function selectedTransport(options: { lose?: boolean; refuse?: boolean } = {}) {
  result = 'unknown';
  const base = sdk.rpc.getMockImplementation();
  sdk.rpc.mockImplementation(async (name, args) => {
    const p = originalExpense(),
      command = args.p_command;
    if (name === 'get_family_expense_command_context_v1')
      return {
        data: {
          format: 'family.expense-command-context.v1',
          scope: p.command.scope,
          expense_id: p.command.expense_id,
          state: null,
          targets: p.command.targets,
          observation: p.command.observation,
          authority: { direct: true, propose: true },
          admission: { dispatch: !options.refuse, native_controls: !options.refuse },
        },
        error: null,
      };
    if (name === 'get_family_expense_proposal_v1') return { data: originalReview().proposal, error: null };
    if (name === 'save_family_expense_command_v1' || name === 'review_family_expense_command_v1') {
      expect((await offlineDb.mutationQueue.get(command.operation_id))?.body).toHaveProperty(
        'command',
        command
      );
      expect(boundary.get()).toBeNull();
      result = proposal ? 'proposed' : 'committed';
      if (options.lose) throw Error('Lost selected acceptance');
      if (name === 'save_family_expense_command_v1')
        return { data: { ...receipt(), operation_id: command.operation_id }, error: null };
      return { data: selectedReviewReceipt(command), error: null };
    }
    if (name === 'get_family_expense_command_outcome_v1')
      return {
        data: {
          format: 'family.expense-outcome.v1',
          current_scope: { ...c.data.expenses.scope, session_id: sid },
          operation_id: command.operation_id,
          expense_id: command.expense_id,
          status: result,
          acknowledgement: result === 'unknown' ? null : { ...receipt(), operation_id: command.operation_id },
        },
        error: null,
      };
    if (name === 'get_family_expense_review_outcome_v1')
      return {
        data: {
          format: 'family.expense-review-outcome.v1',
          current_scope: { ...c.data.expenses.scope, session_id: sid },
          operation_id: command.operation_id,
          proposal_id: command.proposal_id,
          status: result,
          acknowledgement: result === 'unknown' ? null : selectedReviewReceipt(command),
        },
        error: null,
      };
    if (!base) throw Error('Missing selected RPC fixture');
    return base(name, args);
  });
}
function selectedReviewReceipt(command: ReturnType<typeof originalReview>['command']) {
  const p = originalReview();
  return {
    ...structuredClone(reviewWire.receipt),
    operation_id: command.operation_id,
    decision: command.accept ? 'approved' : 'rejected',
    result: {
      ...structuredClone(reviewWire.receipt.result),
      trip_id: p.command.scope.trip_id,
      trip_revision_before: p.proposal.original.observation.trip_revision,
      trip_revision_after: command.accept ? c.data.core.trip_revision : null,
      status: command.accept ? 'committed' : 'rejected',
      changed: command.accept,
      expense_revision_after: command.accept ? reviewWire.receipt.result.expense_revision_after : null,
      expense_sha256_after: command.accept ? reviewWire.receipt.result.expense_sha256_after : null,
    },
  };
}
async function selectedOriginal(workspace: PlannerExpenseWorkspace, review = false, accept = true) {
  if (review) {
    const detail = await workspace.reviews.detail(originalReview().command.proposal_id),
      p = workspace.reviews.prepare(detail, { accept, note: null });
    return { original: p, submit: () => workspace.reviews.submit(p) };
  }
  const command = originalExpense().command;
  const observed = await workspace.observe({ expense_id: command.expense_id, ...command.targets });
  const p = workspace.prepare(observed, {
    action: command.action,
    publication: command.publication,
    desired: command.desired,
  });
  return { original: p, submit: () => workspace.submit(p) };
}
it.each([false, true])(
  'publishes the complete selected Trip through the actual %s review caller',
  async (review) => {
    selectedTransport();
    const { workspace } = await selectedWorkspace(),
      form = await selectedOriginal(workspace, review);
    const before = useTripStore.getState().trip;
    expect(form.original.command.operation_id).not.toBe(original().command.operation_id);
    expect((await form.submit()).status).toBe('committed');
    expect(useTripStore.getState().trip).not.toBe(before);
    expect(boundary.get()).not.toBeNull();
    expect(boundary.getProblem()).toBeNull();
    expect(await offlineDb.mutationQueue.get(form.original.command.operation_id)).toBeUndefined();
    const domains = originalCommandDomains(await offlineDb.syncMeta.get(ORIGINAL_COMMAND_ARCHIVE_KEY));
    expect((review ? domains.expense_reviews : domains.expense_commands)[0].row.body).toEqual(form.original);
    expect(loader).toHaveBeenCalledTimes(2);
  }
);
it.each([false, true])(
  'hands a lost selected %s review acceptance to shared recovery without replay',
  async (review) => {
    selectedTransport({ lose: true });
    const { workspace } = await selectedWorkspace(),
      form = await selectedOriginal(workspace, review);
    await expect(form.submit()).rejects.toThrow('Lost selected acceptance');
    expect(boundary.get()).toBeNull();
    const problem = boundary.getProblem();
    expect(problem?.taskRecovery).toBeDefined();
    if (!problem?.taskRecovery) throw Error('Recovery handoff is missing');
    const task = await problem.taskRecovery.inspect();
    if (!task) throw Error('Original recovery is missing');
    expect(await task.check()).toBe('committed');
    expect(
      sdk.rpc.mock.calls.filter(
        ([name]) => name === (review ? 'review_family_expense_command_v1' : 'save_family_expense_command_v1')
      )
    ).toHaveLength(1);
    expect(await offlineDb.mutationQueue.get(form.original.command.operation_id)).toBeUndefined();
    expect(boundary.get()).not.toBeNull();
  }
);
it.each([false, true])(
  'preserves a selected %s review original when the complete publisher fails',
  async (review) => {
    selectedTransport();
    const { workspace } = await selectedWorkspace(),
      form = await selectedOriginal(workspace, review);
    const before = useTripStore.getState().trip;
    failBundle = true;
    await expect(form.submit()).rejects.toThrow('Complete bundle refused');
    expect(useTripStore.getState().trip).toBe(before);
    expect((await offlineDb.mutationQueue.get(form.original.command.operation_id))?.body).toEqual(
      form.original
    );
    expect(boundary.get()).toBeNull();
    expect(boundary.getProblem()?.taskRecovery).toBeDefined();
  }
);
it('keeps proposed expense and rejected review decisions distinct on the selected caller', async () => {
  proposal = true;
  selectedTransport();
  const { workspace } = await selectedWorkspace(),
    form = await selectedOriginal(workspace);
  expect((await form.submit()).status).toBe('proposed');
  expect(
    originalCommandDomains(await offlineDb.syncMeta.get(ORIGINAL_COMMAND_ARCHIVE_KEY))?.expense_commands[0]
      .state
  ).toBe('proposed');
  expect(boundary.get()).not.toBeNull();
  proposal = false;
  result = 'unknown';
  const review = await selectedOriginal(workspace, true, false);
  const decision = await review.submit();
  expect(decision.status).toBe('committed');
  if (!('outcome' in decision)) throw Error('Expected a review outcome');
  expect(decision.outcome?.acknowledgement).toHaveProperty('decision', 'rejected');
  expect(boundary.getProblem()).toBeNull();
});
it.each(['close', 'reset', 'dispose', 'source', 'view', 'session', 'person'] as const)(
  'does not retain or dispatch a selected original after %s changes',
  async (change) => {
    selectedTransport();
    const { workspace, port } = await selectedWorkspace(),
      form = await selectedOriginal(workspace);
    sdk.rpc.mockClear();
    if (change === 'close') workspace.close();
    if (change === 'reset') port.reset();
    if (change === 'dispose') disposed = true;
    if (change === 'source') sdk.source = 'https://foreign.invalid';
    if (change === 'view') useTripStore.setState({ trip: { id: 999 } as never });
    if (change === 'session') sid = crypto.randomUUID();
    if (change === 'person') actor = { ...actor, personId: crypto.randomUUID() };
    await expect(form.submit()).rejects.toThrow();
    expect(await offlineDb.mutationQueue.get(form.original.command.operation_id)).toBeUndefined();
    expect(sdk.rpc).not.toHaveBeenCalled();
  }
);
it('refuses copied originals and copied observations before retaining or dispatching', async () => {
  selectedTransport();
  const { workspace } = await selectedWorkspace(),
    form = await selectedOriginal(workspace);
  await expect(
    workspace.submit(structuredClone(form.original) as ReturnType<typeof originalExpense>)
  ).rejects.toThrow('observed original');
  const command = originalExpense().command,
    observed = await workspace.observe({ expense_id: command.expense_id, ...command.targets });
  expect(() =>
    workspace.prepare(structuredClone(observed), {
      action: command.action,
      publication: command.publication,
      desired: command.desired,
    })
  ).toThrow('Reopen');
  expect(await offlineDb.mutationQueue.count()).toBe(0);
});
it('refuses a second selected action while the first owns readiness', async () => {
  selectedTransport();
  const { workspace } = await selectedWorkspace(),
    first = await selectedOriginal(workspace),
    second = await selectedOriginal(workspace);
  const running = first.submit();
  await expect(second.submit()).rejects.toThrow();
  await running;
  expect(sdk.rpc.mock.calls.filter(([name]) => name === 'save_family_expense_command_v1')).toHaveLength(1);
});
it('refuses new retention when the current SQL observation closes admission', async () => {
  selectedTransport({ refuse: true });
  const { workspace } = await selectedWorkspace(),
    form = await selectedOriginal(workspace);
  await expect(form.submit()).rejects.toThrow('qualified');
  expect(await offlineDb.mutationQueue.count()).toBe(0);
  expect(boundary.getProblem()).not.toBeNull();
  expect(sdk.rpc.mock.calls.filter(([name]) => name === 'save_family_expense_command_v1')).toHaveLength(0);
});
async function blockedStart() {
  await expect(reads.load(c.scope.trip_id)).rejects.toMatchObject({ code: 'planner_local_work' });
  const problem = boundary.getProblem();
  if (!problem?.taskRecovery) throw Error('Recovery was not installed');
  return problem;
}
it.each(['expense', 'review'] as const)(
  'cold startup discovers the %s original without a command request and publishes the real checked Trip on inspection',
  async (domain) => {
    kind = domain;
    const row = await seed(),
      before = structuredClone(row);
    const problem = await blockedStart();
    expect(useTripStore.getState().trip).toBeNull();
    expect(sdk.rpc).not.toHaveBeenCalled();
    const task = await problem.taskRecovery.inspect();
    expect(task?.domain).toBe('expense');
    expect(sdk.rpc).not.toHaveBeenCalled();
    expect(await task.check()).toBe('committed');
    expect(useTripStore.getState().trip?.id).toBe((await repo.views()).ids.register('trip', c.scope.trip_id));
    expect(boundary.get()).not.toBeNull();
    expect(boundary.getProblem()).toBeNull();
    expect(await offlineDb.mutationQueue.get(row.id)).toBeUndefined();
    const domains = originalCommandDomains(await offlineDb.syncMeta.get(ORIGINAL_COMMAND_ARCHIVE_KEY));
    expect((domain === 'expense' ? domains.expense_commands : domains.expense_reviews)[0].row).toEqual(
      before
    );
    expect(
      sdk.rpc.mock.calls.some((call) =>
        ['save_family_expense_command_v1', 'review_family_expense_command_v1'].includes(call[0])
      )
    ).toBe(false);
  }
);
it.each(['expense', 'review'] as const)(
  'cold %s journal-only cancellation survives reopen and resolves through actual planner publication',
  async (domain) => {
    kind = domain;
    const row = await seed(true, true);
    offlineDb.close();
    await offlineDb.open();
    sid = crypto.randomUUID();
    result = 'cancelled';
    const problem = await blockedStart(),
      task = await problem.taskRecovery.inspect();
    expect(task?.intent).toBe('cancel-command');
    expect(await task.check()).toBe('cancelled');
    expect(useTripStore.getState().trip).not.toBeNull();
    expect(boundary.getProblem()).toBeNull();
    const domains = originalCommandDomains(await offlineDb.syncMeta.get(ORIGINAL_COMMAND_ARCHIVE_KEY));
    expect((domain === 'expense' ? domains.expense_commands : domains.expense_reviews)[0].state).toBe(
      'cancelled'
    );
    expect(await offlineDb.mutationQueue.get(row.id)).toBeUndefined();
  }
);
it('renders the actual startup recovery screen and checking it publishes a complete Trip', async () => {
  await seed();
  await blockedStart();
  const native = (await repo.views()).ids.register('trip', c.scope.trip_id);
  activateFamilyFrontend();
  render(
    <Routes>
      <Route path="/trips/:id" element={<FamilyPlannerReadProblem owner={boundary} />} />
    </Routes>,
    { initialEntries: ['/trips/' + native] }
  );
  const button = await screen.findByRole('button', { name: 'Check original result: Expense' });
  expect(sdk.rpc).not.toHaveBeenCalled();
  fireEvent.click(button);
  await waitFor(() => expect(boundary.getProblem()).toBeNull());
  expect(useTripStore.getState().trip).not.toBeNull();
  expect(await offlineDb.mutationQueue.count()).toBe(0);
});
it('preserves original and blocked startup after a failed complete read, then retries only inspection', async () => {
  const row = await seed();
  const problem = await blockedStart(),
    task = await problem.taskRecovery.inspect();
  failBundle = true;
  await expect(task.check()).rejects.toThrow('Complete bundle refused');
  expect(useTripStore.getState().trip).toBeNull();
  expect(await offlineDb.mutationQueue.get(row.id)).toEqual(row);
  expect(boundary.getProblem()).toBe(problem);
  failBundle = false;
  const again = await problem.taskRecovery.inspect();
  expect(await again.check()).toBe('committed');
  expect(boundary.getProblem()).toBeNull();
  expect(sdk.rpc.mock.calls.filter((call) => call[0] === 'save_family_expense_command_v1')).toHaveLength(0);
});
it.each(['scope', 'revision', 'collection', 'projection', 'missing'] as const)(
  'refuses a mixed %s publication without retiring the original',
  async (field) => {
    const row = await seed(),
      problem = await blockedStart(),
      task = await problem.taskRecovery.inspect();
    loader.mockImplementationOnce(async () => {
      const bundle = structuredClone(await currentBundle());
      if (field === 'scope') bundle.familyExpenseSnapshot.scope.session_id = crypto.randomUUID();
      if (field === 'revision') bundle.trip.family_calendar.trip_revision++;
      if (field === 'collection') bundle.familyExpenseSnapshot.collection_revision = '0';
      if (field === 'projection') bundle.budgetItems[0].total_price = 999;
      if (field === 'missing') delete bundle.familyExpenseSnapshot;
      return bundle;
    });
    await expect(task.check()).rejects.toThrow();
    expect(await offlineDb.mutationQueue.get(row.id)).toEqual(row);
    expect(useTripStore.getState().trip).toBeNull();
    expect(boundary.getProblem()).toBe(problem);
  }
);
it('never resends or cancels an unknown predecessor when its Retry button is only an inspection', async () => {
  const row = await seed();
  sid = crypto.randomUUID();
  result = 'unknown';
  const problem = await blockedStart(),
    task = await problem.taskRecovery.inspect();
  expect(recoveryEnglish(task.retryLabel)).toBe('Check original result: Expense');
  expect(await task.retry()).toBe('unknown');
  expect(await offlineDb.mutationQueue.get(row.id)).toEqual(row);
  expect(sdk.rpc.mock.calls.map((call) => call[0])).toEqual(['get_family_expense_command_outcome_v1']);
  expect(sdk.rpc.mock.lastCall[1].p_cancel).toBe(false);
});
it('requires the second cancellation confirmation and does not arm cancellation on inspection or dismissal', async () => {
  const row = await seed();
  result = 'unknown';
  const problem = await blockedStart();
  const current = () => problem.current();
  activateFamilyFrontend();
  render(<FamilyPlannerTaskRecovery problem={problem} recovery={problem.taskRecovery} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Cancel original request: Expense…' }));
  await screen.findByRole('button', { name: 'Confirm cancellation' });
  expect(sdk.rpc).not.toHaveBeenCalled();
  expect(await offlineDb.syncMeta.get(ORIGINAL_COMMAND_ARCHIVE_KEY)).toBeUndefined();
  fireEvent.click(screen.getByRole('button', { name: 'Keep original save' }));
  expect(current()).toBe(true);
  expect(await offlineDb.mutationQueue.get(row.id)).toEqual(row);
});
it.each(['source', 'session', 'person', 'view', 'abort'] as const)(
  'refuses stale recovery after %s drift without sending an operation',
  async (field) => {
    const row = await seed(),
      problem = await blockedStart(),
      abort = new AbortController(),
      task = await problem.taskRecovery.inspect(() => true, abort.signal);
    if (field === 'source') sdk.source = 'https://other.invalid';
    if (field === 'session') sid = crypto.randomUUID();
    if (field === 'person') actor = { ...actor, personId: crypto.randomUUID() };
    if (field === 'view') useTripStore.setState({ trip: { id: 999 } as never });
    if (field === 'abort') abort.abort();
    await expect(task.check()).rejects.toThrow();
    expect(await offlineDb.mutationQueue.get(row.id)).toEqual(row);
    expect(sdk.rpc).not.toHaveBeenCalled();
  }
);
it('keeps unknown future journals opaque and does not expose a financial action', async () => {
  await seed();
  await offlineDb.syncMeta.put({
    tripId: ORIGINAL_COMMAND_ARCHIVE_KEY,
    status: 'idle',
    lastSyncedAt: null,
    tilesBbox: null,
    filesCachedCount: 0,
    familyBookingCreationArchive: { format: 'family.original-command-archive.v99' },
  });
  const problem = await blockedStart();
  const financial = createPlannerExpenseRecovery(repo, c.scope.trip_id, {
    source: () => sdk.source,
    current: problem.current,
  });
  expect(await financial.inspect()).toBeNull();
  await expect(problem.taskRecovery.inspect()).rejects.toThrow();
  expect(sdk.rpc).not.toHaveBeenCalled();
});
it('refuses competing Trip work instead of choosing a financial original', async () => {
  const row = await seed();
  await offlineDb.mutationQueue.add({ ...row, id: crypto.randomUUID() });
  const problem = await blockedStart();
  expect(await problem.taskRecovery.inspect()).toBeNull();
  expect(sdk.rpc).not.toHaveBeenCalled();
});
it.each(['proposed', 'rejected', 'superseded'] as const)(
  'the recovery UI preserves %s as a distinct result',
  async (status) => {
    const retry = vi.fn(),
      task = {
        domain: 'expense' as const,
        name: 'Synthetic expense',
        action: 'review',
        check: async () => status,
        retry: async () => status,
      };
    let inspected = false;
    const recovery = {
      inspect: async () => {
        if (inspected) return null;
        inspected = true;
        return task;
      },
      export: async () => {},
    };
    activateFamilyFrontend();
    render(<FamilyPlannerTaskRecovery problem={{ current: () => true, retry }} recovery={recovery} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Check original save' }));
    await waitFor(() => expect(retry).toHaveBeenCalledOnce());
    expect(screen.getByRole('status').textContent).toContain(
      status === 'proposed'
        ? 'proposal is saved'
        : status === 'rejected'
          ? 'proposal was rejected'
          : 'did not decide'
    );
  }
);
it('allows newer complete financial observations but rejects different rows under the same collection revision', async () => {
  const raw = structuredClone(await currentBundle()),
    bundle = { ...raw, familyExpenseSnapshot: structuredClone(parseExpenseSnapshot(raw.familyExpenseSnapshot)) },
    before = structuredClone(bundle.familyExpenseSnapshot),
    views = await repo.views();
  bundle.familyExpenseSnapshot.collection_revision = String(BigInt(before.collection_revision) + 1n);
  expect(() => assertExpenseCurrentPublication(before, bundle, views)).not.toThrow();
  bundle.familyExpenseSnapshot.collection_revision = before.collection_revision;
  bundle.familyExpenseSnapshot.entries[0].created_at = '2026-01-01T00:00:00.000000+00:00';
  expect(() => assertExpenseCurrentPublication(before, bundle, views)).toThrow();
});

it.each(['proposed', 'rejected'] as const)(
  'publishes the current Trip while preserving an expense %s result distinctly',
  async (status) => {
    proposal = true;
    result = status;
    const row = await seed(),
      problem = await blockedStart(),
      task = await problem.taskRecovery.inspect();
    expect(await task.check()).toBe(status);
    expect(useTripStore.getState().trip).not.toBeNull();
    expect(
      originalCommandDomains(await offlineDb.syncMeta.get(ORIGINAL_COMMAND_ARCHIVE_KEY)).expense_commands[0]
        .state
    ).toBe(status);
    expect(await offlineDb.mutationQueue.get(row.id)).toBeUndefined();
  }
);
it('keeps startup blocked when an armed withdrawal still reports a pending proposal', async () => {
  proposal = true;
  result = 'proposed';
  const row = await seed(true),
    problem = await blockedStart(),
    task = await problem.taskRecovery.inspect();
  await expect(task.check()).rejects.toThrow('awaiting withdrawal');
  expect(useTripStore.getState().trip).toBeNull();
  expect(boundary.getProblem()).toBe(problem);
  expect(await offlineDb.mutationQueue.get(row.id)).toBeUndefined();
  const pending = originalCommandDomains(await offlineDb.syncMeta.get(ORIGINAL_COMMAND_ARCHIVE_KEY)).expense_commands[0];
  expect(pending.state).toBe('pending');
  expect(pending.row).toEqual(row);
});
it('recovers a warm planner through the same exact publication guard', async () => {
  await reads.load(c.scope.trip_id);
  const before = useTripStore.getState().trip;
  expect(boundary.get()).not.toBeNull();
  const row = await seed();
  await expect(reads.hydrate(c.scope.trip_id)).rejects.toMatchObject({ code: 'planner_local_work' });
  const task = await boundary.getProblem().taskRecovery.inspect();
  expect(await task.check()).toBe('committed');
  expect(useTripStore.getState().trip.id).toBe(before.id);
  expect(boundary.getProblem()).toBeNull();
  expect(await offlineDb.mutationQueue.get(row.id)).toBeUndefined();
});

it('keeps a selected offline original for shared recovery without dispatch', async () => {
  selectedTransport();
  const { workspace } = await selectedWorkspace(),
    form = await selectedOriginal(workspace);
  sdk.rpc.mockClear();
  setForcedOffline(true);
  await expect(form.submit()).rejects.toThrow('Reconnect');
  expect((await offlineDb.mutationQueue.get(form.original.command.operation_id))?.body).toEqual(
    form.original
  );
  expect(sdk.rpc).not.toHaveBeenCalled();
  expect(boundary.getProblem()?.taskRecovery).toBeDefined();
});
it.each(['close', 'reset', 'source', 'session', 'view'] as const)(
  'preserves a selected acceptance original when %s changes during its response',
  async (change) => {
    selectedTransport();
    const { workspace, port } = await selectedWorkspace(),
      form = await selectedOriginal(workspace);
    const before = useTripStore.getState().trip,
      base = sdk.rpc.getMockImplementation();
    sdk.rpc.mockImplementation(async (name, args) => {
      if (!base) throw Error('Missing selected fixture');
      const value = await base(name, args);
      if (name === 'save_family_expense_command_v1') {
        if (change === 'close') workspace.close();
        if (change === 'reset') port.reset();
        if (change === 'source') sdk.source = 'https://foreign.invalid';
        if (change === 'session') sid = crypto.randomUUID();
        if (change === 'view') useTripStore.setState({ trip: { id: 999 } as never });
      }
      return value;
    });
    await expect(form.submit()).rejects.toThrow();
    expect((await offlineDb.mutationQueue.get(form.original.command.operation_id))?.body).toEqual(
      form.original
    );
    if (change !== 'view') expect(useTripStore.getState().trip).toBe(before);
    else expect(boundary.getProblem()).toBeNull();
    expect(loader).toHaveBeenCalledTimes(1);
  }
);
it('keeps an unknown selected original blocked without publishing or replaying', async () => {
  selectedTransport();
  const { workspace } = await selectedWorkspace(),
    form = await selectedOriginal(workspace);
  const base = sdk.rpc.getMockImplementation();
  sdk.rpc.mockImplementation(async (name, args) => {
    if (name === 'save_family_expense_command_v1') throw Error('Request unreceived');
    if (!base) throw Error('Missing selected fixture');
    return base(name, args);
  });
  await expect(form.submit()).rejects.toThrow('unreceived');
  const task = await boundary.getProblem()?.taskRecovery?.inspect();
  if (!task) throw Error('Missing selected recovery');
  expect(await task.check()).toBe('unknown');
  expect((await offlineDb.mutationQueue.get(form.original.command.operation_id))?.body).toEqual(
    form.original
  );
  expect(boundary.get()).toBeNull();
  expect(loader).toHaveBeenCalledTimes(1);
});
it('does not expose a new workspace when local financial qualification is closed', async () => {
  const { port } = await selectedWorkspace();
  vi.stubEnv('VITE_FAMILY_EXPENSE_COMMAND_QUALIFICATION', '');
  sdk.rpc.mockClear();
  await expect(port.open(c.scope.trip_id)).rejects.toThrow();
  expect(sdk.rpc).not.toHaveBeenCalled();
});

function SelectedCallerHarness({ reviewing }: { reviewing: boolean }) {
  const publication = useSyncExternalStore(boundary.subscribe, boundary.get, boundary.get);
  return (
    <FamilyPlannerControllerContext.Provider value={{ owner: boundary, publication, gov: {} as never }}>
      <SelectedCallerButton reviewing={reviewing} />
    </FamilyPlannerControllerContext.Provider>
  );
}
function SelectedCallerButton({ reviewing }: { reviewing: boolean }) {
  const actions = usePlannerExpenseWorkspace(repo.knownViews()?.ids.register('trip', c.scope.trip_id) ?? ''),
    [message, setMessage] = useState('');
  const run = async () => {
    try {
      const session = await actions.open(),
        form = await selectedOriginal(session, reviewing);
      setMessage((await form.submit()).status);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Caller failed');
    }
  };
  return (
    <>
      <button
        disabled={!actions.available}
        onClick={() => {
          void run();
        }}
      >
        Submit selected original
      </button>
      <output>{message}</output>
    </>
  );
}
it.each([false, true])(
  'connects the rendered React caller to the actual selected %s review publisher',
  async (reviewing) => {
    selectedTransport();
    await selectedWorkspace();
    activateFamilyFrontend();
    render(<SelectedCallerHarness reviewing={reviewing} />);
    fireEvent.click(screen.getByRole('button', { name: 'Submit selected original' }));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('committed'));
    expect(await offlineDb.mutationQueue.count()).toBe(0);
    expect(boundary.get()).not.toBeNull();
    expect(loader).toHaveBeenCalledTimes(2);
  }
);
it.each([false, true])(
  'publishes a selected new form without receipts through the real exact SDK (proposal=%s)',
  async (proposed) => {
    proposal = proposed;
    receiptView = true;
    vi.stubEnv('VITE_FAMILY_RECEIPT_RECOVERY_QUALIFICATION', 'local-original-v1');
    vi.stubEnv('VITE_FAMILY_EXPENSE_BUNDLE_RECOVERY_QUALIFICATION', 'local-original-v1');
    selectedTransport();
    const { workspace } = await selectedWorkspace(true),
      command = originalExpense().command;
    if (!workspace.bundles) throw Error('Missing selected form');
    const form = workspace.bundles.newForm(),
      input = {
        expense_id: command.expense_id,
        publication: command.publication,
        desired: command.desired as NonNullable<typeof command.desired>,
        file_ids: [],
        files: [],
      };
    const pending = form.submit(input);
    expect(form.submit(input)).toBe(pending);
    expect((await pending).status).toBe(proposed ? 'proposed' : 'committed');
    expect(form.state()).toBe('complete');
    expect(boundary.get()).not.toBeNull();
    expect(boundary.getProblem()).toBeNull();
    expect(await offlineDb.mutationQueue.count()).toBe(0);
    const sent = sdk.rpc.mock.calls.filter((call) => call[0] === 'save_family_expense_command_v1');
    expect(sent).toHaveLength(1);
    expect(sent[0][1].p_command.desired).toEqual(command.desired);
    const journal=originalCommandDomains(await offlineDb.syncMeta.get(ORIGINAL_COMMAND_ARCHIVE_KEY));
    expect(journal.expense_commands[0].row.id).toBe(sent[0][1].p_command.operation_id);
  }
);
it('retains a lost selected new-form acceptance for ordinary recovery without rebuilding the command', async () => {
  vi.stubEnv('VITE_FAMILY_RECEIPT_RECOVERY_QUALIFICATION', 'local-original-v1');
  vi.stubEnv('VITE_FAMILY_EXPENSE_BUNDLE_RECOVERY_QUALIFICATION', 'local-original-v1');
  selectedTransport({ lose: true });
  const { workspace } = await selectedWorkspace(true),
    command = originalExpense().command;
  if (!workspace.bundles) throw Error('Missing selected form');
  const form = workspace.bundles.newForm(),
    input = {
      expense_id: command.expense_id,
      publication: command.publication,
      desired: command.desired as NonNullable<typeof command.desired>,
      file_ids: [],
      files: [],
    };
  const pending = form.submit(input);
  await expect(pending).rejects.toThrow('Lost selected acceptance');
  expect(form.submit(input)).toBe(pending);
  expect(form.state()).toBe('held');
  expect(boundary.get()).toBeNull();
  expect(boundary.getProblem()).not.toBeNull();
  const rows = await offlineDb.mutationQueue.toArray();
  expect(rows).toHaveLength(1);
  const problem = boundary.getProblem();
  if (!problem) throw Error('Missing recovery problem');
  const task = await problem.taskRecovery.inspect();
  expect(await task.check()).toBe('committed');
  expect(await offlineDb.mutationQueue.count()).toBe(0);
  expect(sdk.rpc.mock.calls.filter((call) => call[0] === 'save_family_expense_command_v1')).toHaveLength(1);
});

function receiptSnapshot() {
  const s = c.data.expenses;
  return {
    ...s,
    format: 'family.expense-snapshot.v2' as const,
    scope: { ...s.scope, session_id: sid },
    counts: { ...s.counts, receipts: 0 },
    receipts: [],
  };
}

function enableFxCohort() {
  fxView = true;
  receiptView = true;
  vi.stubEnv('VITE_FAMILY_RECEIPT_RECOVERY_QUALIFICATION', 'local-original-v1');
  vi.stubEnv('VITE_FAMILY_EXPENSE_BUNDLE_RECOVERY_QUALIFICATION', 'local-original-v1');
  vi.stubEnv('VITE_FAMILY_EXPENSE_FX_RECOVERY_QUALIFICATION', 'local-original-v1');
}
it.each(['expense', 'review'] as const)(
  'old %s startup publishes full v3 facts before retiring its unchanged original', async (domain) => {
    enableFxCohort();
    kind = domain;
    const row = await seed(), before = structuredClone(row);
    const problem = await blockedStart();
    const task = await problem.taskRecovery.inspect();
    expect(await task.check()).toBe('committed');
    expect(useTripStore.getState().budgetItems.map(e => e.family_fx)).toEqual(syntheticExpenseFxCurrent(receiptSnapshot()).entries.map(e => e.fx));
    expect(boundary.getProblem()).toBeNull();
    expect(await offlineDb.mutationQueue.get(row.id)).toBeUndefined();
    const journal = originalCommandDomains(await offlineDb.syncMeta.get(ORIGINAL_COMMAND_ARCHIVE_KEY));
    expect((domain === 'expense' ? journal.expense_commands : journal.expense_reviews)[0].row).toEqual(before);
    expect(sdk.rpc.mock.calls.some(([name]) => ['get_family_expense_snapshot_v1', 'get_family_expense_snapshot_v2', 'save_family_expense_command_v1', 'review_family_expense_command_v1'].includes(name))).toBe(false);
  }
);
it.each(['expense', 'review'] as const)(
  'old %s recovery holds its original when a v3 publication cannot be rebuilt', async (domain) => {
    enableFxCohort(); kind = domain;
    const row = await seed(), before = structuredClone(row);
    const problem = await blockedStart(), task = await problem.taskRecovery.inspect();
    failBundle = true;
    await expect(task.check()).rejects.toThrow('Complete bundle refused');
    expect(await offlineDb.mutationQueue.get(row.id)).toEqual(before);
    expect(boundary.get()).toBeNull();
    failBundle = false;
    const again = await boundary.getProblem()!.taskRecovery!.inspect();
    expect(await again!.check()).toBe('committed');
    expect(useTripStore.getState().budgetItems.every(e => e.family_fx)).toBe(true);
    expect(await offlineDb.mutationQueue.get(row.id)).toBeUndefined();
  }
);
it('old pending withdrawal stays pending in a v3 cohort instead of republishing the proposal as settled', async () => {
  enableFxCohort(); proposal = true; result = 'proposed';
  const row = await seed(true, true);
  const problem = await blockedStart(), task = await problem.taskRecovery.inspect();
  await expect(task.check()).rejects.toThrow('awaiting withdrawal');
  const journal = originalCommandDomains(await offlineDb.syncMeta.get(ORIGINAL_COMMAND_ARCHIVE_KEY));
  expect(journal.expense_commands[0].state).toBe('pending');
  expect(journal.expense_commands[0].row).toEqual(row);
  expect(loader).not.toHaveBeenCalled();
});

it.each([['expense', false], ['review', false], ['expense', true], ['review', true]] as const)(
  'selected old %s caller uses the v3 publisher, including lost acceptance=%s', async (domain, lose) => {
    enableFxCohort(); selectedTransport({ lose });
    const { workspace } = await selectedWorkspace();
    const form = await selectedOriginal(workspace, domain === 'review');
    if (lose) {
      await expect(form.submit()).rejects.toThrow('Lost selected acceptance');
      const task = await boundary.getProblem()!.taskRecovery!.inspect();
      expect(await task!.check()).toBe('committed');
    } else expect((await form.submit()).status).toBe('committed');
    expect(useTripStore.getState().budgetItems.map(e => e.family_fx)).toEqual(syntheticExpenseFxCurrent(receiptSnapshot()).entries.map(e => e.fx));
    expect(boundary.getProblem()).toBeNull();
    expect(await offlineDb.mutationQueue.get(form.original.command.operation_id)).toBeUndefined();
    expect(sdk.rpc.mock.calls.filter(([n]) => n === (domain === 'expense' ? 'save_family_expense_command_v1' : 'review_family_expense_command_v1'))).toHaveLength(1);
    expect(sdk.rpc.mock.calls.some(([n]) => ['get_family_expense_snapshot_v1', 'get_family_expense_snapshot_v2'].includes(n))).toBe(false);
  }
);
