import {recoveryEnglish} from '../../../tests/helpers/recoveryText';
import { activateFamilyFrontend } from './runtime';
import { assertExpenseFxCurrentPublication, expenseFxReceipts, projectExpenseFxExpenses } from './expenseFxPublication';
import { syntheticExpenseFxCurrent } from '../../../tests/helpers/familyExpenseFx';
import {
  parseExpenseBundleContext,
  parseExpenseBundleOriginal,
  parseExpenseBundleProposal,
} from '@family/backend/lib/costs/expenseBundle';
import { parseExpenseBundleReviewOriginal } from '@family/backend/lib/costs/expenseBundleClient';
import { parseExpenseReceiptSnapshot } from '@family/backend/lib/costs/expenseReceiptSnapshot';
import type { ExpenseBundleRpc } from '@family/backend/supabase/expenseBundleRpc';
import 'fake-indexeddb/auto';
import { createElement } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import wire from '../../../../family-backend/tests/expenseBundleSqlFixture.json';
import { familyImportFixture } from '../../../tests/helpers/familyImport';
import fileWire from '../../../tests/helpers/fixtures/fileWorkspaceWire.json';
import { resetOfflineTestDatabase } from '../../../tests/helpers/offlineDb';
import { cleanup, fireEvent, render, screen, waitFor } from '../../../tests/helpers/render';
import { resetAllStores } from '../../../tests/helpers/store';
import { installTestLocks } from '../../../tests/helpers/webLocks';
import { clearAll, deleteCurrentUserDb, invalidateOfflineSession, offlineDb, reopenForUser } from '../../db/offlineDb';
import {
  ORIGINAL_COMMAND_ARCHIVE_KEY as KEY,
  originalCommandDomains,
  originalCommandMetadata,
} from '../../db/originalCommandArchive';
import { installReadOnlySession } from '../../db/readOnlySession';
import { useTripStore } from '../../store/tripStore';
import { _resetNetworkMode, setForcedOffline } from '../../sync/networkMode';
import { prepareOriginalWorkExport } from '../../sync/originalWorkExport';
import { captureWriteSession } from '../../sync/writeSession';
import { createAuthenticatedExpenseWorkspace } from './authenticatedExpenseWorkspace';
import { expenseBundleArchiveSnapshot, preserveExpenseBundleDecision } from './expenseBundleArchive';
import { ExpenseBundleCommandSession } from './expenseBundleCommandSession';
import { expenseBundleQueue, type RetainedExpenseBundle } from './expenseBundleOriginal';
import { FamilyPlannerTaskRecovery } from './FamilyPlannerTaskRecovery';
import { createPlannerCommandRecovery } from './plannerCommandRecovery';
import type { PlannerReadGuard } from './plannerReadGuard';
import { assertReceiptCurrentPublication, projectReceiptExpenses } from './receiptCurrentPublication';
import { openTripFileUploadStore } from './tripFileUploadStore';
const downloaded = vi.hoisted(() => vi.fn());
vi.mock('../../utils/fileDownload', () => ({ downloadBlob: downloaded }));
const config = vi.hoisted(() => ({
  source: 'http://127.0.0.1:58071',
  fxRead: vi.fn(),
  auth: vi.fn(),
  rpc: vi.fn(),
  client: {} as { rpc: ReturnType<typeof vi.fn> },
}));
vi.mock('./legacy/data/supabase/env', () => ({ getSupabaseUrl: () => config.source }));
vi.mock('@family/backend/supabase/env', () => ({ getSupabaseUrl: () => config.source }));
vi.mock('@family/backend/supabase/expenseFxRpc', async (imported) => ({ ...(await imported<object>()), expenseFxRpc: config.fxRead }));
vi.mock('@family/backend/supabase/stayRpc', () => ({ stayAuthIdentity: () => config.auth() }));
vi.mock('@family/backend/supabase/client', () => ({ getSupabaseBrowserClient: () => config.client }));
const data = wire.fixtures,
  source = 'http://127.0.0.1:58071';
let fixture: Awaited<ReturnType<typeof familyImportFixture>>,
  repo: Awaited<ReturnType<typeof familyImportFixture>>['repo'];
let original: RetainedExpenseBundle,
  context: ReturnType<typeof parseExpenseBundleContext>,
  detail: ReturnType<typeof parseExpenseBundleProposal>;
let sid: string, native: number, active: boolean;
let status: 'unknown' | 'committed' | 'cancelled' | 'proposed' | 'rejected';
const call = vi.fn<ExpenseBundleRpc>(),
  readCurrent = vi.fn(),
  publish = vi.fn(),
  complete = vi.fn(),
  discard = vi.fn(),
  beforeRetain = vi.fn(),
  prepareCurrent = vi.fn(), prepareFxCurrent = vi.fn();
const row = () => offlineDb.mutationQueue.get(original.command.operation_id);
const domains = async () => originalCommandDomains(await offlineDb.syncMeta.get(KEY));
const need = <T>(v: T | null | undefined): T => {
  if (v == null) throw Error('Missing fixture');
  return v;
};
const business = () =>
  original.format === 'family.expense-bundle-intent.v1' ? original.command : original.proposal.original;
function acknowledgement() {
  if (original.format === 'family.expense-bundle-review-intent.v1') return structuredClone(data.bundle_approved_ack);
  const p = original.command;
  return {
    ...structuredClone(data.bundle_direct_ack),
    operation_id: p.operation_id,
    expense_id: p.expense_id,
    trip_id: p.scope.trip_id,
    status,
    changed: status === 'committed',
    trip_revision_before: p.observation.trip_revision,
    trip_revision_after: status === 'committed' ? p.observation.trip_revision : null,
    expense_revision_after: status === 'committed' ? '5' : null,
    expense_sha256_after: status === 'committed' ? data.bundle_direct_ack.expense_sha256_after : null,
    receipt_state_sha256_after: status === 'committed' ? data.bundle_direct_ack.receipt_state_sha256_after : null,
    proposal_id: p.publication === 'propose' ? data.bundle_reviewer_detail.proposal_id : null,
  };
}
function outcome() {
  if (original.format === 'family.expense-bundle-review-intent.v1')
    return {
      ...structuredClone(data.bundle_approved_outcome),
      current_scope: { ...original.command.scope, session_id: sid },
      status,
      acknowledgement: status === 'committed' ? acknowledgement() : null,
    };
  return {
    ...structuredClone(data.bundle_direct_outcome),
    operation_id: original.command.operation_id,
    expense_id: original.command.expense_id,
    current_scope: { ...original.command.scope, session_id: sid },
    status,
    acknowledgement:
      status === 'unknown' || (status === 'cancelled' && original.command.publication === 'direct')
        ? null
        : acknowledgement(),
  };
}
function snapshot() {
  const p = business(),
    e = structuredClone(need(data.bundle_approved_detail.current_state.expense));
  e.id = p.expense_id;
  e.trip_id = original.command.scope.trip_id;
  e.expense_revision = '5';
  const published = status === 'committed';
  return parseExpenseReceiptSnapshot({
    format: 'family.expense-snapshot.v2',
    scope: { ...original.command.scope, session_id: sid },
    trip_revision: p.observation.trip_revision,
    collection_revision: '20',
    trip_currency_code: 'USD',
    complete: true,
    admission: { commands: false, native_controls: false },
    counts: published
      ? {
          expenses: 1,
          shares: e.shares.length,
          payers: e.payers.length,
          items: e.items.length,
          item_participants: 0,
          receipts: p.receipt_files.length,
        }
      : { expenses: 0, shares: 0, payers: 0, items: 0, item_participants: 0, receipts: 0 },
    entries: published ? [{ state: e, created_at: '2026-01-01T00:00:00.000000Z' }] : [],
    receipts: published
      ? p.receipt_files.map((f) => ({
          expense_id: p.expense_id,
          file_id: f.file_id,
          attached_at: '2026-01-02T00:00:00.000000Z',
        }))
      : [],
  });
}
async function retain() {
  await expenseBundleQueue.retain(captureWriteSession(), original, native);
  return need(await row());
}
function engine(
  options: { fx?: boolean; observed?: boolean; cold?: boolean; expected?: Awaited<ReturnType<typeof retain>>; refresh?: boolean } = {}
) {
  return new ExpenseBundleCommandSession(
    repo,
    {
      source: () => config.source,
      disposed: () => !active,
      beforeRetain,
      expenseFx: options.fx,
      prepareFxCurrent: options.refresh === false ? undefined : prepareFxCurrent,
      ...(options.refresh === false ? {} : { prepareCurrent }),
    },
    original,
    {
      call,
      readCurrent,
      auth: () => config.auth(),
      expected: options.expected,
      cold: options.cold,
      ...(options.observed === false
        ? {}
        : { observed: original.format === 'family.expense-bundle-intent.v1' ? context : detail }),
    }
  );
}
function reviewing() {
  original = parseExpenseBundleReviewOriginal({
    format: 'family.expense-bundle-review-intent.v1',
    source_url: source,
    command: data.bundle_approved_review,
    proposal: detail,
  });
}
beforeEach(async () => {
  resetAllStores();
  await resetOfflineTestDatabase();
  installTestLocks();
  _resetNetworkMode();
  vi.stubEnv('VITE_FAMILY_EXPENSE_READ_QUALIFICATION', 'local-v5');
  vi.stubEnv('VITE_FAMILY_EXPENSE_COMMAND_QUALIFICATION', 'local-original-v1');
  vi.stubEnv('VITE_FAMILY_RECEIPT_RECOVERY_QUALIFICATION', 'local-original-v1');
  vi.stubEnv('VITE_FAMILY_EXPENSE_BUNDLE_RECOVERY_QUALIFICATION', 'local-original-v1');
  config.source = source;
  active = true;
  status = 'unknown';
  original = parseExpenseBundleOriginal({
    format: 'family.expense-bundle-intent.v1',
    source_url: source,
    command: data.bundle_direct_original,
  });
  const s = original.command.scope;
  sid = s.session_id;
  context = parseExpenseBundleContext({
    ...data.bundle_context,
    scope: s,
    expense_id: original.command.expense_id,
    targets: original.command.targets,
    observation: original.command.observation,
    receipt_files: original.command.receipt_files,
    admission: { dispatch: true, native_controls: true },
  });
  detail = parseExpenseBundleProposal({
    ...data.bundle_reviewer_detail,
    native_controls: true,
    admission: { dispatch: true, native_controls: true },
  });
  fixture = await familyImportFixture({
    format: 'family.native-owner.v1',
    source,
    user_id: s.user_id,
    family_id: s.family_id,
    person_id: s.person_id,
    native_user: 26489,
  });
  repo = fixture.repo;
  await repo.session();
  native = (await repo.views()).ids.register('trip', s.trip_id);
  useTripStore.setState({ trip: { id: native } as never });
  config.auth.mockReset().mockImplementation(async () => ({ user_id: s.user_id, session_id: sid }));
  downloaded.mockReset();
  publish.mockReset();
  complete.mockReset();
  discard.mockReset();
  beforeRetain.mockReset();
  config.fxRead.mockReset().mockImplementation(async () => syntheticExpenseFxCurrent(snapshot()));
  prepareFxCurrent.mockReset().mockImplementation(async (_current, guard) => { await guard.check(); return { publish, complete, discard }; });
  prepareCurrent.mockReset().mockImplementation(async (_s, _o, guard) => {
    await guard.check();
    return { publish, complete, discard };
  });
  readCurrent.mockReset().mockImplementation(async () => snapshot());
  call.mockReset().mockImplementation(async (name, args) => {
    if (name === 'get_family_expense_bundle_context_v1') return context;
    if (name === 'get_family_expense_bundle_proposal_v1') return detail;
    if (name === 'save_family_expense_bundle_v1') {
      status = business().publication === 'direct' ? 'committed' : 'proposed';
      return acknowledgement();
    }
    if (name === 'review_family_expense_bundle_v1') {
      status = 'committed';
      return acknowledgement();
    }
    if ('p_cancel' in args && args.p_cancel && status === 'unknown') status = 'cancelled';
    return outcome();
  });
  config.rpc.mockReset().mockImplementation(async (name, args) => ({
    data: name === 'get_family_expense_snapshot_v2' ? snapshot() : await call(name, args),
    error: null,
  }));
  config.client = { rpc: config.rpc };
});
afterEach(async () => {
  cleanup();
  await fixture.close();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  _resetNetworkMode();
  await resetOfflineTestDatabase();
});
it('retains before the first request and publishes a complete two-receipt expense before archiving', async () => {
  call.mockImplementationOnce(async () => {
    expect(await row()).toBeDefined();
    return outcome();
  });
  publish.mockImplementation(() => {
    expect(complete).not.toHaveBeenCalled();
    expect(originalCommandDomains(undefined)?.expense_bundles).toEqual([]);
  });
  expect((await engine().submit()).status).toBe('committed');
  expect(call.mock.calls.map((c) => c[0])).toEqual([
    'get_family_expense_bundle_outcome_v1',
    'get_family_expense_bundle_context_v1',
    'save_family_expense_bundle_v1',
  ]);
  expect(readCurrent).toHaveBeenCalledOnce();
  expect(publish).toHaveBeenCalledOnce();
  expect(complete).toHaveBeenCalledOnce();
  expect(await row()).toBeUndefined();
  expect((await domains())?.expense_bundles[0].state).toBe('committed');
});
it('refuses closed admission before retention or any authenticated command', async () => {
  context = parseExpenseBundleContext({ ...context, admission: { dispatch: false, native_controls: false } });
  await expect(engine().submit()).rejects.toThrow('not admitted');
  expect(await row()).toBeUndefined();
  expect(call).not.toHaveBeenCalled();
});
it('blocks an unresolved retained upload before financial retention or any expense request', async () => {
  const store = await openTripFileUploadStore(repo, original.command.scope.trip_id);
  const p = await store.prepare(new File(['receipt'], 'receipt.pdf', { type: 'application/pdf' }));
  await store.retain(crypto.randomUUID(), p);
  await expect(engine().submit()).rejects.toThrow('retained upload');
  expect(await row()).toBeUndefined();
  expect(call).not.toHaveBeenCalled();
  expect((await store.read(p.id)).state).toBe('retained');
});
it('a second submit inspects its retained original and never blindly resends', async () => {
  const expected = await retain();
  expect((await engine({ expected }).submit()).status).toBe('unknown');
  expect(call.mock.calls.map((c) => c[0])).toEqual(['get_family_expense_bundle_outcome_v1']);
  expect(await row()).toEqual(expected);
});
it('only explicit same-sign-in retry sends a retained unknown original', async () => {
  const expected = await retain(),
    c = engine({ expected, observed: false });
  expect((await c.reconcile()).status).toBe('unknown');
  expect((await c.retry()).status).toBe('committed');
  expect(call.mock.calls.filter((c) => c[0] === 'save_family_expense_bundle_v1')).toHaveLength(1);
});
it('does not resubmit after a lost accepted reply', async () => {
  call
    .mockImplementationOnce(async () => outcome())
    .mockImplementationOnce(async () => context)
    .mockImplementationOnce(async () => {
      status = 'committed';
      throw Error('Lost reply');
    });
  await expect(engine().submit()).rejects.toThrow('Lost reply');
  const expected = need(await row());
  expect((await engine({ expected, observed: false }).reconcile()).status).toBe('committed');
  expect(call.mock.calls.filter((c) => c[0] === 'save_family_expense_bundle_v1')).toHaveLength(1);
});
it('holds accepted work until a complete current publication succeeds', async () => {
  prepareCurrent.mockRejectedValueOnce(Error('Complete read failed'));
  await expect(engine().submit()).rejects.toThrow('Complete read failed');
  const expected = need(await row());
  expect(await offlineDb.syncMeta.get(KEY)).toBeUndefined();
  expect((await engine({ expected, observed: false }).reconcile()).status).toBe('committed');
  expect(call.mock.calls.filter((c) => c[0] === 'save_family_expense_bundle_v1')).toHaveLength(1);
});
it('discards failed publication while preserving the exact accepted original', async () => {
  publish.mockImplementationOnce(() => {
    throw Error('Publication failed');
  });
  await expect(engine().submit()).rejects.toThrow('Publication failed');
  expect(await row()).toBeDefined();
  expect(discard).toHaveBeenCalledOnce();
  expect(complete).not.toHaveBeenCalled();
});
it('retains acceptance when no complete publication callback exists', async () => {
  await expect(engine({ refresh: false }).submit()).rejects.toThrow('Complete current Trip');
  expect(await row()).toBeDefined();
});
it('recovers cancelled work after database reopen and successor cold sign-in without submission', async () => {
  const expected = await retain();
  call.mockRejectedValueOnce(Error('Lost cancellation reply'));
  await expect(engine({ expected }).reconcile(true)).rejects.toThrow('Lost cancellation reply');
  expect((await domains())?.expense_bundles[0].state).toBe('pending');
  offlineDb.close();
  await offlineDb.open();
  sid = crypto.randomUUID();
  useTripStore.setState({ trip: null });
  expect((await engine({ expected, cold: true, observed: false }).reconcile(true)).status).toBe('cancelled');
  expect(await row()).toBeUndefined();
  expect(call.mock.calls.some((c) => c[0] === 'save_family_expense_bundle_v1')).toBe(false);
});
it('permits successor inspection but refuses predecessor dispatch', async () => {
  const expected = await retain();
  sid = crypto.randomUUID();
  expect((await engine({ expected }).reconcile()).status).toBe('unknown');
  await expect(engine({ expected }).retry()).rejects.toThrow();
  expect(call.mock.calls.every((c) => c[0] === 'get_family_expense_bundle_outcome_v1')).toBe(true);
});
it('recovers reviewer acceptance without deciding again', async () => {
  reviewing();
  const expected = await retain();
  status = 'committed';
  expect((await engine({ expected, observed: false }).reconcile()).status).toBe('committed');
  expect((await domains())?.expense_bundle_reviews[0].state).toBe('committed');
  expect(call.mock.calls.map((c) => c[0])).toEqual(['get_family_expense_bundle_review_outcome_v1']);
});
it('cancelling an unreceived reviewer intent does not decide the author proposal', async () => {
  reviewing();
  const expected = await retain();
  expect((await engine({ expected }).reconcile(true)).status).toBe('cancelled');
  expect(call.mock.calls.map((c) => c[0])).toEqual(['get_family_expense_bundle_review_outcome_v1']);
});
it('rejects changed file observations before saving and preserves the original', async () => {
  call
    .mockImplementationOnce(async () => outcome())
    .mockImplementationOnce(async () => ({
      ...context,
      receipt_files: context.receipt_files.map((f) => ({ ...f, state_sha256: 'f'.repeat(64) })),
    }));
  await expect(engine().submit()).rejects.toThrow();
  expect((await row())?.body).toEqual(original);
  expect(call.mock.calls.some((c) => c[0] === 'save_family_expense_bundle_v1')).toBe(false);
});
it.each(['v1', 'missing-file', 'extra-file', 'missing-expense', 'old-revision'] as const)(
  'refuses incomplete current publication: %s',
  async (kind) => {
    const expected = await retain();
    status = 'committed';
    const s = structuredClone(snapshot());
    if (kind === 'v1') Object.assign(s, { format: 'family.expense-snapshot.v1' });
    if (kind === 'missing-file') {
      s.receipts.pop();
      s.counts.receipts--;
    }
    if (kind === 'extra-file') {
      s.receipts.push({
        expense_id: business().expense_id,
        file_id: 'ffffffff-ffff-4fff-8fff-ffffffffffff',
        attached_at: '2026-01-01T00:00:00.000000Z',
      });
      s.counts.receipts++;
    }
    if (kind === 'missing-expense') {
      s.entries = [];
      s.receipts = [];
      s.counts = { expenses: 0, shares: 0, payers: 0, items: 0, item_participants: 0, receipts: 0 };
    }
    if (kind === 'old-revision') s.entries[0].state.expense_revision = '1';
    readCurrent.mockResolvedValue(s);
    await expect(engine({ expected }).reconcile()).rejects.toThrow();
    expect(await row()).toEqual(expected);
    expect(publish).not.toHaveBeenCalled();
  }
);
it.each(['source', 'session', 'trip', 'database'] as const)('refuses stale acceptance after %s drift', async (kind) => {
  const expected = await retain();
  call.mockImplementationOnce(async () => {
    if (kind === 'source') config.source = 'https://other.invalid';
    if (kind === 'session') sid = crypto.randomUUID();
    if (kind === 'trip') useTripStore.setState({ trip: { id: native + 1 } as never });
    if (kind === 'database') invalidateOfflineSession();
    return outcome();
  });
  await expect(engine({ expected }).reconcile()).rejects.toThrow();
  expect(await row()).toEqual(expected);
  expect(publish).not.toHaveBeenCalled();
});
it('projects every receipt through current protected file metadata', async () => {
  status = 'committed';
  const s = snapshot(),
    views = await repo.views();
  const files = business().receipt_files.map((f, index) => {
    const id = views.ids.register('file', f.file_id);
    return {
      id,
      trip_id: native,
      filename: `synthetic/${index}.pdf`,
      original_name: `receipt-${index}.pdf`,
      url: `/api/family/files/${id}/open`,
    };
  });
  const budgetItems = projectReceiptExpenses(s, views, files),
    bundle = {
      familyExpenseSnapshot: s,
      files,
      budgetItems,
      trip: { id: native, currency: 'USD', family_calendar: { trip_revision: s.trip_revision } },
    };
  expect(assertReceiptCurrentPublication(s, bundle, views)).toEqual(s);
  expect(budgetItems[0].receipts).toHaveLength(2);
  expect(() => projectReceiptExpenses(s, views, files.slice(0, 1))).toThrow();
});
it('authenticates the observed workspace and dispatches only its captured original', async () => {
  const workspace = await createAuthenticatedExpenseWorkspace(
    repo,
    {
      source: () => source,
      disposed: () => false,
      receiptCommands: true,
      expenseBundles: true,
      beforeRetain,
      prepareCurrent,
      prepareReceiptCurrent: (s, g) => prepareCurrent(s, null, g),
    },
    native
  );
  const b = need(workspace.bundles),
    p = need(original.format === 'family.expense-bundle-intent.v1' ? original : null);
  const observed = await b.observe({
    expense_id: p.command.expense_id,
    ...p.command.targets,
    file_ids: p.command.receipt_files.map((f) => f.file_id),
  });
  expect(() =>
    b.prepare(context, {
      operation_id: p.command.operation_id,
      publication: 'direct',
      desired: need(p.command.desired),
    })
  ).toThrow();
  original = b.prepare(observed, {
    operation_id: p.command.operation_id,
    publication: 'direct',
    desired: need(p.command.desired),
  });
  expect((await b.command(original, 'submit')).status).toBe('committed');
  expect(config.rpc.mock.calls.map((c) => c[0])).toContain('get_family_expense_snapshot_v2');
  expect(await row()).toBeUndefined();
});
async function uploadWorkspace() {
  const workspace = await createAuthenticatedExpenseWorkspace(
    repo,
    {
      source: () => config.source,
      disposed: () => !active,
      receiptCommands: true,
      expenseBundles: true,
      beforeRetain,
      prepareCurrent,
      prepareReceiptCurrent: (s, g) => prepareCurrent(s, null, g),
    },
    native
  );
  return need(workspace.bundles);
}
function uploadPreflight(open = false) {
  const p = business();
  return {
    format: 'family.expense-bundle-upload-preflight.v1',
    scope: original.command.scope,
    expense_id: p.expense_id,
    publication: p.publication,
    targets: p.targets,
    observation: p.observation,
    authority: { costs: true, files_metadata: true, upload: true },
    admission: { uploads: open, commands: open, native_controls: open },
  };
}
const uploadQuery = () => ({
  expense_id: business().expense_id,
  ...business().targets,
  publication: business().publication,
});
it('refuses closed upload preflight before retaining any file, expense or journal original', async () => {
  const b = await uploadWorkspace();
  config.rpc.mockResolvedValueOnce({ data: uploadPreflight(), error: null });
  await expect(b.preflight(uploadQuery())).rejects.toThrow('not admitted');
  expect(config.rpc).toHaveBeenCalledExactlyOnceWith('get_family_expense_bundle_upload_preflight_v1', {
    p_trip_id: original.command.scope.trip_id,
    p_expense_id: business().expense_id,
    p_currency_code: business().targets.currency_code,
    p_reservation_id: business().targets.reservation_id,
    p_publication: business().publication,
  });
  expect(await offlineDb.mutationQueue.count()).toBe(0);
  expect(await offlineDb.familyFileUploads.count()).toBe(0);
  expect(Object.values(await domains()).every((entries) => entries.length === 0)).toBe(true);
  expect(beforeRetain).not.toHaveBeenCalled();
});
it('returns modeled upload admission without uploading or saving anything', async () => {
  const b = await uploadWorkspace();
  config.rpc.mockResolvedValueOnce({ data: uploadPreflight(true), error: null });
  expect((await b.preflight(uploadQuery())).admission.uploads).toBe(true);
  expect(config.rpc).toHaveBeenCalledOnce();
  expect(await offlineDb.familyFileUploads.count()).toBe(0);
  expect(await offlineDb.mutationQueue.count()).toBe(0);
  expect(beforeRetain).not.toHaveBeenCalled();
});
it.each(['costs', 'files_metadata', 'upload'] as const)('refuses upload with absent %s authority', async (key) => {
  const b = await uploadWorkspace(),
    p = uploadPreflight(true);
  p.authority[key] = false;
  config.rpc.mockResolvedValueOnce({ data: p, error: null });
  await expect(b.preflight(uploadQuery())).rejects.toThrow();
  expect(await offlineDb.familyFileUploads.count()).toBe(0);
  expect(await offlineDb.mutationQueue.count()).toBe(0);
});
it.each(['source', 'session', 'owner', 'trip'] as const)(
  'fences preflight after %s changes during the read',
  async (kind) => {
    const b = await uploadWorkspace();
    config.rpc.mockImplementationOnce(async () => {
      if (kind === 'source') config.source = 'https://other.invalid';
      if (kind === 'session') sid = crypto.randomUUID();
      if (kind === 'owner') active = false;
      if (kind === 'trip') useTripStore.setState({ trip: { id: native + 1 } as never });
      return { data: uploadPreflight(true), error: null };
    });
    await expect(b.preflight(uploadQuery())).rejects.toThrow();
    expect(await offlineDb.familyFileUploads.count()).toBe(0);
    expect(await offlineDb.mutationQueue.count()).toBe(0);
  }
);
it('does not retry a lost upload preflight or turn it into a save', async () => {
  const b = await uploadWorkspace();
  config.rpc.mockRejectedValueOnce(Error('Lost preflight'));
  await expect(b.preflight(uploadQuery())).rejects.toThrow('Lost preflight');
  expect(config.rpc).toHaveBeenCalledOnce();
  expect(await offlineDb.familyFileUploads.count()).toBe(0);
  expect(await offlineDb.mutationQueue.count()).toBe(0);
});
it.each([false, true])('the authenticated selection path requires its own upload admission (open=%s)', async (open) => {
  const b = await uploadWorkspace(),
    p = business();
  config.rpc.mockResolvedValue({ data: uploadPreflight(open), error: null });
  const args = {
    selection_id: crypto.randomUUID(),
    query: { trip_id: original.command.scope.trip_id, ...uploadQuery() },
    desired: need(p.desired),
    files: [new File(['%PDF-test'], 'receipt.pdf', { type: 'application/pdf' })],
  };
  const pending = b.retainedUploads.retain(args);
  if (open) {
    const result = await pending;
    expect(result.row.original.expense_id).toBe(p.expense_id);
    expect(result.files).toHaveLength(1);
    expect((await b.retainedUploads.list())[0]).toEqual(result);
    config.rpc.mockClear();
    call.mockClear();
    await expect(engine().submit()).rejects.toMatchObject({ code: 'expense_upload_pending' });
    expect(config.rpc).not.toHaveBeenCalled();
    expect(call).not.toHaveBeenCalled();
  } else await expect(pending).rejects.toThrow('not admitted');
  expect(await offlineDb.familyExpenseUploads.count()).toBe(open ? 1 : 0);
  expect(await offlineDb.familyFileUploads.count()).toBe(open ? 1 : 0);
  expect(config.rpc.mock.calls.every((c) => c[0] === 'get_family_expense_bundle_upload_preflight_v1')).toBe(true);
  expect(await offlineDb.mutationQueue.count()).toBe(0);
});
it.each([false, true])(
  'the authenticated registration path rechecks current upload admission (open=%s)',
  async (open) => {
    const b = await uploadWorkspace(),
      p = business();
    config.rpc.mockResolvedValue({ data: uploadPreflight(true), error: null });
    const retained = await b.retainedUploads.retain({
      selection_id: crypto.randomUUID(),
      query: { trip_id: original.command.scope.trip_id, ...uploadQuery() },
      desired: need(p.desired),
      files: [new File(['%PDF-test'], 'receipt.pdf', { type: 'application/pdf' })],
    });
    let uploaded = false;
    const fileId = crypto.randomUUID(),
      invoke = vi.fn(async () =>
        uploaded
          ? { data: { result: { ok: true, id: fileId } }, error: null }
          : { data: { error: 'object_missing' }, error: { context: { status: 404 } } }
      );
    const upload = vi.fn(async () => {
      uploaded = true;
      return { error: null };
    });
    Object.assign(config.client, { functions: { invoke }, storage: { from: () => ({ upload }) } });
    config.rpc.mockResolvedValue({ data: uploadPreflight(open), error: null });
    const pending = b.retainedUploads.register(retained.row.id);
    if (open) {
      const result = await pending;
      expect(result.current_files_required).toBe(true);
      expect(result.selection.files[0].result?.fileId).toBe(fileId);
      expect(result.selection.files[0].state).toBe('registered');
      expect(upload).toHaveBeenCalledOnce();
      expect(invoke).toHaveBeenCalledTimes(2);
    } else {
      await expect(pending).rejects.toThrow('not admitted');
      expect(upload).not.toHaveBeenCalled();
      expect(invoke).not.toHaveBeenCalled();
    }
    expect(await offlineDb.familyExpenseUploads.get(retained.row.id)).toEqual(retained.row);
    expect(await offlineDb.mutationQueue.count()).toBe(0);
    expect(config.rpc.mock.calls.every((c) => c[0] === 'get_family_expense_bundle_upload_preflight_v1')).toBe(true);
  }
);
it('preserves a pending bundle withdrawal through the complete-read boundary', async () => {
  const p = need(original.format === 'family.expense-bundle-intent.v1' ? original : null);
  original = parseExpenseBundleOriginal({ ...p, command: { ...p.command, publication: 'propose' } });
  const expected = await retain();
  status = 'proposed';
  await preserveExpenseBundleDecision(
    captureWriteSession(),
    await expenseBundleArchiveSnapshot(captureWriteSession()),
    expected,
    outcome() as never
  );
  call.mockRejectedValueOnce(Error('Lost withdrawal'));
  await expect(engine({ expected }).reconcile(true)).rejects.toThrow();
  await expect(engine({ expected }).reconcile()).rejects.toThrow('still pending');
  expect((await domains())?.expense_bundles[0].state).toBe('pending');
});
it('refuses other pending journal work before an explicit original retry', async () => {
  const expected = await retain();
  const entry = {
    id: crypto.randomUUID(),
    row: { ...expected, id: '' },
    state: 'pending' as const,
    row_sha256: 'f'.repeat(64),
    proof: null,
  };
  entry.row.id = entry.id;
  await offlineDb.syncMeta.put(originalCommandMetadata(undefined, 'expense_commands', [entry]));
  await expect(engine({ expected }).retry()).rejects.toThrow();
  expect(call.mock.calls.some((c) => c[0] === 'save_family_expense_bundle_v1')).toBe(false);
  expect((await row())?.body).toEqual(expected.body);
  expect((await domains())?.expense_commands[0]).toEqual(entry);
});

it('submits the independently retained reviewer decision and publishes its complete receipt graph', async () => {
  reviewing();
  expect((await engine().submit()).status).toBe('committed');
  expect(call.mock.calls.map((c) => c[0])).toEqual([
    'get_family_expense_bundle_review_outcome_v1',
    'get_family_expense_bundle_proposal_v1',
    'review_family_expense_bundle_v1',
  ]);
  expect((await domains())?.expense_bundle_reviews[0].state).toBe('committed');
  expect(publish).toHaveBeenCalledOnce();
});
it('a proposed new expense stays absent from the current published Trip', async () => {
  const p = need(original.format === 'family.expense-bundle-intent.v1' ? original : null);
  original = parseExpenseBundleOriginal({ ...p, command: { ...p.command, publication: 'propose' } });
  expect((await engine().submit()).status).toBe('proposed');
  expect(prepareCurrent.mock.calls[0][0].entries).toEqual([]);
  expect(prepareCurrent.mock.calls[0][0].receipts).toEqual([]);
  expect((await domains())?.expense_bundles[0].state).toBe('proposed');
});
function startup(fx = false) {
  return createPlannerCommandRecovery(repo, original.command.scope.trip_id, {
    source: () => config.source,
    current: () => active,
    expenseCommands: true,
    receiptCommands: true,
    expenseBundles: true,
    expenseFx: fx,
    prepareFinancialFxCurrent: (s, g) => prepareFxCurrent(s, g),
    prepareFinancialReceipt: (s, g) => prepareCurrent(s, null, g),
  });
}
it('ordinary startup discovers the bundle and makes checking a read-only action', async () => {
  const expected = await retain(),
    task = need(await startup().inspect());
  expect(task.domain).toBe('expense');
  expect(recoveryEnglish(task.settlementMessage?.('cancelled'))).toContain('cancelled');
  expect(recoveryEnglish(task.name)).toContain('receipts');
  expect(config.rpc).not.toHaveBeenCalled();
  expect(await need(task.check)()).toBe('unknown');
  expect(call.mock.calls.map((c) => c[0])).toEqual(['get_family_expense_bundle_outcome_v1']);
  expect(await row()).toEqual(expected);
  expect(publish).not.toHaveBeenCalled();
});
it('ordinary startup recovers acceptance through the complete-current publication callback', async () => {
  await retain();
  status = 'committed';
  const task = need(await startup().inspect());
  expect(await need(task.check)()).toBe('committed');
  expect(await row()).toBeUndefined();
  expect(publish).toHaveBeenCalledOnce();
  expect(call.mock.calls.map((c) => c[0])).toEqual(['get_family_expense_bundle_outcome_v1']);
});
it('startup offers inspection rather than dispatch after a successor sign-in', async () => {
  const expected = await retain();
  sid = crypto.randomUUID();
  const task = need(await startup().inspect());
  expect(recoveryEnglish(task.retryLabel)).toContain('Check');
  expect(await need(task.retry)()).toBe('unknown');
  expect(await row()).toEqual(expected);
  expect(call.mock.calls.every((c) => c[0] === 'get_family_expense_bundle_outcome_v1')).toBe(true);
});
it('startup retries the armed cancellation without replacing it with a save', async () => {
  const expected = await retain();
  await preserveExpenseBundleDecision(
    captureWriteSession(),
    await expenseBundleArchiveSnapshot(captureWriteSession()),
    expected,
    null
  );
  const task = need(await startup().inspect());
  expect(task.intent).toBe('cancel-command');
  expect(await need(task.retry)()).toBe('cancelled');
  expect(call.mock.calls.map((c) => [c[0], 'p_cancel' in c[1] && c[1].p_cancel])).toEqual([
    ['get_family_expense_bundle_outcome_v1', true],
  ]);
  expect(await row()).toBeUndefined();
});
it('coalesces one submission and prevents a competing action on the same runtime', async () => {
  let release!: () => void;
  const pause = new Promise<void>((r) => {
    release = r;
  });
  beforeRetain.mockImplementationOnce(async () => pause);
  const c = engine(),
    one = c.submit();
  expect(c.submit()).toBe(one);
  await expect(c.reconcile(true)).rejects.toThrow();
  release();
  expect((await one).status).toBe('committed');
  expect(call.mock.calls.filter((c) => c[0] === 'save_family_expense_bundle_v1')).toHaveLength(1);
});

it('blocks an upload inserted after the last pre-publication check and before the commit lease', async () => {
  const store = await openTripFileUploadStore(repo, original.command.scope.trip_id);
  const upload = await store.prepare(new File(['receipt'], 'receipt.pdf', { type: 'application/pdf' }));
  prepareCurrent.mockImplementationOnce(async (_s, _o, guard: PlannerReadGuard) => {
    const check = guard.check.bind(guard);
    vi.spyOn(guard, 'check').mockImplementationOnce(() =>
      check()
        .then(() => store.retain(crypto.randomUUID(), upload))
        .then(() => undefined)
    );
    return { publish, complete, discard };
  });
  await expect(engine().submit()).rejects.toThrow();
  expect(publish).not.toHaveBeenCalled();
  expect(complete).not.toHaveBeenCalled();
  expect(discard).toHaveBeenCalledOnce();
  expect((await row())?.body).toEqual(original);
  expect((await store.read(upload.id)).state).toBe('retained');
});

it.each([false, true])(
  'the authenticated handoff requires a complete current Files/lifecycle read (current=%s)',
  async (current) => {
    const b = await uploadWorkspace(),
      p = business(),
      s = original.command.scope;
    config.rpc.mockResolvedValue({ data: uploadPreflight(true), error: null });
    const retained = await b.retainedUploads.retain({
      selection_id: crypto.randomUUID(),
      query: { trip_id: s.trip_id, ...uploadQuery() },
      desired: need(p.desired),
      files: [new File(['%PDF-test'], 'receipt.pdf', { type: 'application/pdf' })],
    });
    const upload = retained.files[0],
      id = crypto.randomUUID(),
      files = await openTripFileUploadStore(repo, s.trip_id);
    await files.registered(upload.id, upload.originalKey, { fileId: id, storagePath: upload.original.storagePath });
    const w = structuredClone(fileWire.active);
    w.scope = structuredClone(s);
    w.trip_revision = p.observation.trip_revision;
    for (const key of ['active', 'lifecycle', 'trash'] as const) {
      w[key].scope = structuredClone(s);
      w[key].trip_revision = w.trip_revision;
    }
    const a = w.active.files[0].context,
      l = w.lifecycle.files[0];
    a.scope = structuredClone(s);
    a.file_id = id;
    a.observation.trip_revision = w.trip_revision;
    Object.assign(a.state, {
      id,
      trip_id: s.trip_id,
      storage_path: upload.original.storagePath,
      original_name: upload.original.originalName,
      size_bytes: upload.original.sizeBytes,
      mime_type: upload.original.mimeType,
      uploaded_by: s.person_id,
    });
    l.scope = structuredClone(s);
    l.file_id = id;
    l.observation.trip_revision = w.trip_revision;
    Object.assign(l.state.file, a.state);
    const observed = parseExpenseBundleContext({
      ...context,
      receipt_files: [{ file_id: id, state_sha256: l.observation.state_sha256 }],
    });
    if (!current) l.state.object_registered = false;
    config.rpc.mockReset().mockImplementation(async (name) => {
      if (name === 'get_family_expense_bundle_upload_preflight_v1') return { data: uploadPreflight(true), error: null };
      if (name === 'get_family_trip_files_workspace_v1') return { data: w, error: null };
      if (name === 'get_family_expense_bundle_context_v1') return { data: observed, error: null };
      throw Error('Unexpected financial write');
    });
    const attempt = b.retainedUploads.prepare(retained.row.id);
    if (current) {
      const result = await attempt;
      expect(result.original.command.operation_id).toBe(retained.row.id);
      expect(result.original.command.expense_id).toBe(p.expense_id);
      expect(result.automatic_dispatch).toBe(false);
      expect((await offlineDb.mutationQueue.get(retained.row.id))?.body).toEqual(result.original);
      const readCount = config.rpc.mock.calls.length;
      expect((await b.retainedUploads.prepare(retained.row.id)).original).toEqual(result.original);
      expect(config.rpc).toHaveBeenCalledTimes(readCount);
    } else {
      await expect(attempt).rejects.toThrow();
      expect(await offlineDb.mutationQueue.count()).toBe(0);
    }
    expect(config.rpc.mock.calls.map((c) => c[0])).toEqual([
      'get_family_expense_bundle_upload_preflight_v1',
      'get_family_trip_files_workspace_v1',
      ...(current ? ['get_family_expense_bundle_context_v1'] : []),
    ]);
    expect((await files.read(upload.id)).state).toBe('registered');
    expect(await offlineDb.familyExpenseUploads.get(retained.row.id)).toEqual(retained.row);
    expect(publish).not.toHaveBeenCalled();
  }
);

async function boundReceiptSelection(publication: 'direct' | 'propose' = 'direct', prepared = true) {
  if (original.format !== 'family.expense-bundle-intent.v1') throw Error('Author fixture required');
  original = parseExpenseBundleOriginal({ ...original, command: { ...original.command, publication } });
  const b = await uploadWorkspace(),
    s = original.command.scope,
    selectedId = crypto.randomUUID();
  config.rpc.mockResolvedValue({ data: uploadPreflight(true), error: null });
  const selected = await b.retainedUploads.retain({
    selection_id: selectedId,
    query: { trip_id: s.trip_id, ...uploadQuery() },
    desired: need(business().desired),
    files: [
      new File(['%PDF-one'], 'one.pdf', { type: 'application/pdf' }),
      new File(['%PDF-two'], 'two.pdf', { type: 'application/pdf' }),
    ],
  });
  const files = await openTripFileUploadStore(repo, s.trip_id);
  for (const f of selected.files)
    await files.registered(f.id, f.originalKey, { fileId: crypto.randomUUID(), storagePath: f.original.storagePath });
  const registered = need((await b.retainedUploads.list()).find((v) => v.row.id === selectedId));
  const fileIds = registered.files.map((f) => need(f.result).fileId).sort();
  context = parseExpenseBundleContext({
    ...context,
    receipt_files: fileIds.map((id) => ({ file_id: id, state_sha256: 'b'.repeat(64) })),
  });
  const currentFiles = () => {
    const w = structuredClone(fileWire.active),
      scope = { ...original.command.scope, session_id: sid };
    w.scope = scope;
    w.trip_revision = business().observation.trip_revision;
    for (const key of ['active', 'lifecycle', 'trash'] as const) {
      w[key].scope = scope;
      w[key].trip_revision = w.trip_revision;
    }
    w.trash.files = [];
    w.active.files = registered.files.map((f) => {
      const row = structuredClone(fileWire.active.active.files[0]);
      row.context.scope = scope;
      row.context.file_id = need(f.result).fileId;
      row.context.observation = { trip_revision: w.trip_revision, file_sha256: 'a'.repeat(64) };
      Object.assign(row.context.state, {
        id: row.context.file_id,
        trip_id: s.trip_id,
        storage_path: f.original.storagePath,
        original_name: f.original.originalName,
        mime_type: f.original.mimeType,
        size_bytes: f.original.sizeBytes,
        uploaded_by: s.person_id,
      });
      return row;
    });
    w.lifecycle.files = w.active.files.map((f) => {
      const life = structuredClone(fileWire.active.lifecycle.files[0]);
      life.scope = scope;
      life.file_id = f.context.file_id;
      life.observation = { trip_revision: w.trip_revision, state_sha256: 'b'.repeat(64) };
      Object.assign(life.state.file, f.context.state);
      return life;
    });
    return w;
  };
  config.rpc.mockImplementation(async (name, args) => {
    if (name === 'get_family_expense_bundle_upload_preflight_v1') return { data: uploadPreflight(true), error: null };
    if (name === 'get_family_trip_files_workspace_v1') return { data: currentFiles(), error: null };
    return { data: name === 'get_family_expense_snapshot_v2' ? snapshot() : await call(name, args), error: null };
  });
  if (prepared) original = (await b.retainedUploads.prepare(selectedId)).original;
  prepareCurrent.mockImplementation(async (_snapshot, _outcome, guard: PlannerReadGuard) => {
    guard.confirmExpenseUploadFiles(currentFiles(), snapshot());
    await guard.check();
    return { publish, complete, discard };
  });
  config.rpc.mockClear();
  call.mockClear();
  return { b, selectedId, selected, registered, files, currentFiles };
}
it.each(['direct', 'propose'] as const)(
  'submits the exact prepared %s expense, confirms Files and closes the selection without removing originals',
  async (publication) => {
    const { b, selectedId, selected, registered, files } = await boundReceiptSelection(publication);
    const result = await b.retainedUploads.submit(selectedId);
    expect(result.status).toBe(publication === 'direct' ? 'committed' : 'proposed');
    expect(call.mock.calls.map((c) => c[0])).toEqual([
      'get_family_expense_bundle_outcome_v1',
      'get_family_expense_bundle_context_v1',
      'save_family_expense_bundle_v1',
    ]);
    expect((await domains())?.expense_bundles[0].row.body).toEqual(original);
    expect(await offlineDb.mutationQueue.count()).toBe(0);
    expect(await offlineDb.familyExpenseUploads.get(selectedId)).toEqual(selected.row);
    for (const f of registered.files) {
      const now = await files.read(f.id);
      expect(now.state).toBe('confirmed');
      expect(now.original).toEqual(f.original);
      expect(now.result).toEqual(f.result);
    }
    expect(publish).toHaveBeenCalledOnce();
    expect(complete).toHaveBeenCalledOnce();
    await files.assertSettled();
  }
);
it('inspection of an unknown bound original cannot send the expense', async () => {
  const { b, selectedId } = await boundReceiptSelection();
  expect((await b.retainedUploads.inspect(selectedId)).status).toBe('unknown');
  expect(call.mock.calls.map((c) => c[0])).toEqual(['get_family_expense_bundle_outcome_v1']);
  expect(publish).not.toHaveBeenCalled();
  expect(await offlineDb.mutationQueue.count()).toBe(1);
});
it('keeps accepted expense work pending when complete current Files proof is missing', async () => {
  const { b, selectedId, registered } = await boundReceiptSelection();
  prepareCurrent.mockImplementationOnce(async () => ({ publish, complete, discard }));
  await expect(b.retainedUploads.submit(selectedId)).rejects.toThrow();
  expect(status).toBe('committed');
  expect(await offlineDb.mutationQueue.count()).toBe(1);
  expect(publish).not.toHaveBeenCalled();
  expect(discard).toHaveBeenCalledOnce();
  for (const f of registered.files) expect((await offlineDb.familyFileUploads.get(f.id))?.state).toBe('registered');
  expect((await b.retainedUploads.inspect(selectedId)).status).toBe('committed');
  expect(call.mock.calls.filter((c) => c[0] === 'save_family_expense_bundle_v1')).toHaveLength(1);
});

it('recovers a lost accepted bound-save reply by inspection without sending another expense', async () => {
  const { b, selectedId } = await boundReceiptSelection(),
    base = need(call.getMockImplementation());
  call.mockImplementation(async (name, args) => {
    const result = await base(name, args);
    if (name === 'save_family_expense_bundle_v1') throw Error('Lost save reply');
    return result;
  });
  await expect(b.retainedUploads.submit(selectedId)).rejects.toThrow('Lost save reply');
  expect((await offlineDb.mutationQueue.get(selectedId))?.body).toEqual(original);
  expect((await b.retainedUploads.inspect(selectedId)).status).toBe('committed');
  expect(call.mock.calls.filter((c) => c[0] === 'save_family_expense_bundle_v1')).toHaveLength(1);
});
it('retries an unknown bound original explicitly after a context failure without rebuilding it', async () => {
  const { b, selectedId } = await boundReceiptSelection(),
    base = need(call.getMockImplementation());
  let once = true;
  call.mockImplementation(async (name, args) => {
    if (name === 'get_family_expense_bundle_context_v1' && once) {
      once = false;
      throw Error('Context offline');
    }
    return base(name, args);
  });
  await expect(b.retainedUploads.submit(selectedId)).rejects.toThrow('Context offline');
  expect((await offlineDb.mutationQueue.get(selectedId))?.body).toEqual(original);
  expect((await b.retainedUploads.submit(selectedId)).status).toBe('committed');
  expect(call.mock.calls.filter((c) => c[0] === 'save_family_expense_bundle_v1')).toHaveLength(1);
});
it.each(['read', 'publish'] as const)(
  'preserves a confirmed bound request after a complete Trip %s failure',
  async (kind) => {
    const { b, selectedId, registered } = await boundReceiptSelection();
    if (kind === 'read') prepareCurrent.mockRejectedValueOnce(Error('Current Trip failed'));
    else
      publish.mockImplementationOnce(() => {
        throw Error('Current Trip failed');
      });
    await expect(b.retainedUploads.submit(selectedId)).rejects.toThrow('Current Trip failed');
    expect(await offlineDb.mutationQueue.count()).toBe(1);
    expect((await domains())?.expense_bundles).toEqual([]);
    for (const f of registered.files) expect((await offlineDb.familyFileUploads.get(f.id))?.state).toBe('registered');
    expect((await b.retainedUploads.inspect(selectedId)).status).toBe('committed');
    expect(call.mock.calls.filter((c) => c[0] === 'save_family_expense_bundle_v1')).toHaveLength(1);
  }
);
it.each(['file', 'journal'] as const)(
  'rolls back both file confirmations and financial archival when the %s write fails',
  async (kind) => {
    const { b, selectedId, registered } = await boundReceiptSelection();
    const realFilePut = offlineDb.familyFileUploads.put.bind(offlineDb.familyFileUploads);
    const spy =
      kind === 'file'
        ? vi
            .spyOn(offlineDb.familyFileUploads, 'put')
            .mockImplementationOnce(realFilePut)
            .mockRejectedValueOnce(Error('Closure write failed'))
        : vi.spyOn(offlineDb.syncMeta, 'put').mockRejectedValueOnce(Error('Closure write failed'));
    await expect(b.retainedUploads.submit(selectedId)).rejects.toThrow('Closure write failed');
    expect((await domains())?.expense_bundles).toEqual([]);
    expect(await offlineDb.mutationQueue.count()).toBe(1);
    for (const f of registered.files) expect((await offlineDb.familyFileUploads.get(f.id))?.state).toBe('registered');
    spy.mockRestore();
    expect((await b.retainedUploads.inspect(selectedId)).status).toBe('committed');
    expect(call.mock.calls.filter((c) => c[0] === 'save_family_expense_bundle_v1')).toHaveLength(1);
  }
);
it.each(['missing', 'path', 'mime', 'size', 'uploader', 'scope', 'lifecycle'] as const)(
  'refuses %s current receipt evidence after server acceptance',
  async (kind) => {
    const { b, selectedId, currentFiles, registered } = await boundReceiptSelection();
    prepareCurrent.mockImplementationOnce(async (_s, _o, guard: PlannerReadGuard) => {
      const w = currentFiles(),
        a = w.active.files[0].context,
        l = w.lifecycle.files[0];
      if (kind === 'missing') {
        w.active.files.shift();
        w.lifecycle.files.shift();
      }
      if (kind === 'path') a.state.storage_path += '-different';
      if (kind === 'mime') a.state.mime_type = 'image/png';
      if (kind === 'size') a.state.size_bytes++;
      if (kind === 'uploader') a.state.uploaded_by = crypto.randomUUID();
      if (kind === 'scope') w.scope.session_id = crypto.randomUUID();
      if (kind === 'lifecycle') l.state.object_registered = false;
      guard.confirmExpenseUploadFiles(w, snapshot());
      return { publish, complete, discard };
    });
    await expect(b.retainedUploads.submit(selectedId)).rejects.toThrow();
    expect(publish).not.toHaveBeenCalled();
    expect(await offlineDb.mutationQueue.count()).toBe(1);
    for (const f of registered.files) expect((await offlineDb.familyFileUploads.get(f.id))?.state).toBe('registered');
  }
);
it.each(['dispatch', 'native_controls', 'direct'] as const)(
  'rechecks current %s authority before sending the retained request',
  async (kind) => {
    const { b, selectedId } = await boundReceiptSelection();
    context = parseExpenseBundleContext({
      ...context,
      admission: { ...context.admission, ...(kind === 'direct' ? {} : { [kind]: false }) },
      authority: { ...context.authority, ...(kind === 'direct' ? { direct: false } : {}) },
    });
    await expect(b.retainedUploads.submit(selectedId)).rejects.toThrow();
    expect(call.mock.calls.some((c) => c[0] === 'save_family_expense_bundle_v1')).toBe(false);
    expect((await offlineDb.mutationQueue.get(selectedId))?.body).toEqual(original);
  }
);
it.each(['source', 'session', 'trip', 'owner'] as const)(
  'refuses a financial send after %s drift while rechecking context',
  async (kind) => {
    const { b, selectedId } = await boundReceiptSelection(),
      base = need(call.getMockImplementation());
    call.mockImplementation(async (name, args) => {
      const result = await base(name, args);
      if (name === 'get_family_expense_bundle_context_v1') {
        if (kind === 'source') config.source = 'https://other.invalid';
        if (kind === 'session') sid = crypto.randomUUID();
        if (kind === 'trip') useTripStore.setState({ trip: { id: native + 1 } as never });
        if (kind === 'owner') active = false;
      }
      return result;
    });
    await expect(b.retainedUploads.submit(selectedId)).rejects.toThrow();
    expect(call.mock.calls.some((c) => c[0] === 'save_family_expense_bundle_v1')).toBe(false);
  }
);
it('a successor can inspect and cancel its bound original, but cannot submit it under the new sign-in', async () => {
  const { selectedId, registered, files } = await boundReceiptSelection();
  const oldSession = original.command.scope.session_id;
  sid = crypto.randomUUID();
  const fresh = await uploadWorkspace();
  await expect(fresh.retainedUploads.submit(selectedId)).rejects.toThrow();
  expect((await fresh.retainedUploads.inspect(selectedId)).status).toBe('unknown');
  expect((await fresh.retainedUploads.cancel(selectedId)).status).toBe('cancelled');
  expect(call.mock.calls.every((c) => c[0] === 'get_family_expense_bundle_outcome_v1')).toBe(true);
  expect((await domains())?.expense_bundles[0].row.body).toEqual(original);
  expect(original.command.scope.session_id).toBe(oldSession);
  for (const f of registered.files) expect((await files.read(f.id)).original).toEqual(f.original);
});
it('cold startup recovers an accepted bound expense with Files proof and no redispatch', async () => {
  const { selectedId, selected } = await boundReceiptSelection();
  status = 'committed';
  await deleteCurrentUserDb();
  await reopenForUser(26489);
  sid = crypto.randomUUID();
  useTripStore.setState({ trip: null });
  const task = need(await startup().inspect());
  expect(recoveryEnglish(task.retryLabel)).toContain('Check');
  expect(await task.check()).toBe('committed');
  expect(call.mock.calls.map((c) => c[0])).toEqual(['get_family_expense_bundle_outcome_v1']);
  expect(await offlineDb.mutationQueue.count()).toBe(0);
  expect(await offlineDb.familyExpenseUploads.get(selectedId)).toEqual(selected.row);
  expect(complete).toHaveBeenCalledOnce();
});
it.each(['submit', 'inspect', 'cancel'] as const)(
  'does not prepare an unbound selection during %s recovery',
  async (action) => {
    const { b, selectedId } = await boundReceiptSelection('direct', false);
    await expect(b.retainedUploads[action](selectedId)).rejects.toThrow();
    expect(config.rpc).not.toHaveBeenCalled();
    expect(call).not.toHaveBeenCalled();
    expect(await offlineDb.mutationQueue.count()).toBe(0);
  }
);
it('coalesces duplicate explicit submits and refuses a competing decision while the request is active', async () => {
  const { b, selectedId } = await boundReceiptSelection(),
    one = b.retainedUploads.submit(selectedId);
  expect(b.retainedUploads.submit(selectedId)).toBe(one);
  await expect(b.retainedUploads.cancel(selectedId)).rejects.toThrow();
  expect((await one).status).toBe('committed');
  expect(call.mock.calls.filter((c) => c[0] === 'save_family_expense_bundle_v1')).toHaveLength(1);
});
it('derives closure from the exact journal while retaining the old selection and permitting a later selection', async () => {
  const { b, selectedId, selected, files } = await boundReceiptSelection();
  await b.retainedUploads.submit(selectedId);
  await files.assertSettled();
  const base = need(config.rpc.getMockImplementation());
  config.rpc.mockImplementation(async (name, args) =>
    name === 'get_family_expense_bundle_upload_preflight_v1'
      ? {
          data: { ...uploadPreflight(true), expense_id: args.p_expense_id, publication: args.p_publication },
          error: null,
        }
      : base(name, args)
  );
  const next = await b.retainedUploads.retain({
    selection_id: crypto.randomUUID(),
    query: { ...uploadQuery(), trip_id: original.command.scope.trip_id, expense_id: crypto.randomUUID() },
    desired: need(business().desired),
    files: [new File(['%PDF-next'], 'next.pdf', { type: 'application/pdf' })],
  });
  expect(await offlineDb.familyExpenseUploads.count()).toBe(2);
  expect(await offlineDb.familyExpenseUploads.get(selectedId)).toEqual(selected.row);
  await expect(files.assertSettled()).rejects.toThrow();
  expect(next.files[0].state).toBe('retained');
});
it('a corrupt journal hash cannot turn a retained parent into a completed selection', async () => {
  const { b, selectedId, files } = await boundReceiptSelection();
  await b.retainedUploads.submit(selectedId);
  const meta = need(await offlineDb.syncMeta.get(KEY)),
    domain = need(originalCommandDomains(meta));
  const entry = { ...domain.expense_bundles[0], row_sha256: 'e'.repeat(64) };
  await offlineDb.syncMeta.put(originalCommandMetadata(meta, 'expense_bundles', [entry]));
  await expect(files.assertSettled()).rejects.toThrow();
  expect(await offlineDb.familyExpenseUploads.get(selectedId)).toBeDefined();
});
it('refuses a changed retained descriptor during staging without publishing or confirming it', async () => {
  const { b, selectedId, registered, currentFiles } = await boundReceiptSelection();
  prepareCurrent.mockImplementationOnce(async (_s, _o, guard: PlannerReadGuard) => {
    guard.confirmExpenseUploadFiles(currentFiles(), snapshot());
    const f = registered.files[0];
    await offlineDb.familyFileUploads.update(f.id, { createdAt: f.createdAt + 1 });
    return { publish, complete, discard };
  });
  await expect(b.retainedUploads.submit(selectedId)).rejects.toThrow();
  expect(publish).not.toHaveBeenCalled();
  expect((await offlineDb.mutationQueue.get(selectedId))?.body).toEqual(original);
  expect((await domains())?.expense_bundles).toEqual([]);
});

it('keeps completed selection originals and bytes protected through logout and original-work export', async () => {
  const { b, selectedId, registered, selected } = await boundReceiptSelection();
  await b.retainedUploads.submit(selectedId);
  await expect(clearAll()).rejects.toThrow('retained');
  await deleteCurrentUserDb();
  await reopenForUser(26489);
  const out = await prepareOriginalWorkExport();
  try {
    const envelope = JSON.parse(await out.blob.text()),
      payload = JSON.parse(envelope.payload);
    expect(envelope.format).toBe('family.original-work.v7');
    expect(payload.automatic_replay).toBe(false);
    expect(payload.counts.expense_upload_selections).toBe(1);
    expect(payload.counts.file_upload_originals).toBe(2);
    expect(envelope.payload).toContain(selectedId);
    expect(envelope.payload).toContain(original.command.operation_id);
  } finally {
    out.dispose();
  }
  expect(await offlineDb.familyExpenseUploads.get(selectedId)).toEqual(selected.row);
  for (const f of registered.files) {
    const current = need(await offlineDb.familyFileUploads.get(f.id));
    expect(await current.original.blob.text()).toBe(await f.original.blob.text());
  }
});
it('refuses an additional pending selection inserted just before the publication transaction', async () => {
  const { b, selectedId, selected, currentFiles } = await boundReceiptSelection();
  let extraId = '';
  prepareCurrent.mockImplementationOnce(async (_s, _o, guard: PlannerReadGuard) => {
    guard.confirmExpenseUploadFiles(currentFiles(), snapshot());
    const real = guard.commit.bind(guard);
    vi.spyOn(guard, 'commit').mockImplementationOnce(async (work) => {
      extraId = crypto.randomUUID();
      const expense = crypto.randomUUID();
      await offlineDb.familyExpenseUploads.add({
        ...selected.row,
        id: extraId,
        expenseId: expense,
        original: { ...selected.row.original, selection_id: extraId, expense_id: expense },
      });
      return real(work);
    });
    return { publish, complete, discard };
  });
  await expect(b.retainedUploads.submit(selectedId)).rejects.toThrow();
  expect(publish).not.toHaveBeenCalled();
  expect(await offlineDb.familyExpenseUploads.get(extraId)).toBeDefined();
  expect((await offlineDb.mutationQueue.get(selectedId))?.body).toEqual(original);
});

it.each(['trash', 'absent'] as const)(
  'accounts for a cancelled receipt now %s without deleting its retained bytes',
  async (kind) => {
    const { b, selectedId, registered, currentFiles } = await boundReceiptSelection();
    prepareCurrent.mockImplementationOnce(async (_s, _o, guard: PlannerReadGuard) => {
      const w = currentFiles();
      if (kind === 'trash') {
        const life = w.lifecycle.files.shift();
        w.active.files.shift();
        if (!life) throw Error('Missing lifecycle');
        life.state.phase = 'trashed';
        life.state.file.deleted_at = '2026-12-05T10:00:00.000000Z';
        w.trash.files = [life];
      } else {
        w.lifecycle.files.shift();
        w.active.files.shift();
      }
      guard.confirmExpenseUploadFiles(w, snapshot());
      return { publish, complete, discard };
    });
    expect((await b.retainedUploads.cancel(selectedId)).status).toBe('cancelled');
    for (const f of registered.files) {
      const row = need(await offlineDb.familyFileUploads.get(f.id));
      expect(row.state).toBe('confirmed');
      expect(await row.original.blob.text()).toBe(await f.original.blob.text());
    }
  }
);
it.each(['trash', 'absent'] as const)(
  'refuses a current attached receipt now %s and keeps its accepted request recoverable',
  async (kind) => {
    const { b, selectedId, currentFiles } = await boundReceiptSelection();
    prepareCurrent.mockImplementationOnce(async (_s, _o, guard: PlannerReadGuard) => {
      const w = currentFiles();
      if (kind === 'trash') {
        const life = w.lifecycle.files.shift();
        w.active.files.shift();
        if (!life) throw Error('Missing lifecycle');
        life.state.phase = 'trashed';
        life.state.file.deleted_at = '2026-12-05T10:00:00.000000Z';
        w.trash.files = [life];
      } else {
        w.lifecycle.files.shift();
        w.active.files.shift();
      }
      guard.confirmExpenseUploadFiles(w, snapshot());
      return { publish, complete, discard };
    });
    await expect(b.retainedUploads.submit(selectedId)).rejects.toThrow();
    expect(publish).not.toHaveBeenCalled();
    expect(await offlineDb.mutationQueue.get(selectedId)).toBeDefined();
  }
);
it('requires the complete current financial and Files revisions to agree', async () => {
  const { b, selectedId, currentFiles } = await boundReceiptSelection();
  prepareCurrent.mockImplementationOnce(async (_s, _o, guard: PlannerReadGuard) => {
    const now = structuredClone(snapshot());
    now.trip_revision++;
    guard.confirmExpenseUploadFiles(currentFiles(), now);
    return { publish, complete, discard };
  });
  await expect(b.retainedUploads.submit(selectedId)).rejects.toThrow();
  expect(publish).not.toHaveBeenCalled();
  expect(await offlineDb.mutationQueue.get(selectedId)).toBeDefined();
});
it('cannot treat an unresolved expense proposal as complete if one held receipt disappears', async () => {
  const { b, selectedId, currentFiles } = await boundReceiptSelection('propose');
  prepareCurrent.mockImplementationOnce(async (_s, _o, guard: PlannerReadGuard) => {
    const w = currentFiles();
    w.active.files.shift();
    w.lifecycle.files.shift();
    guard.confirmExpenseUploadFiles(w, snapshot());
    return { publish, complete, discard };
  });
  await expect(b.retainedUploads.submit(selectedId)).rejects.toThrow();
  expect(status).toBe('proposed');
  expect(publish).not.toHaveBeenCalled();
  expect(await offlineDb.mutationQueue.get(selectedId)).toBeDefined();
});

it('settles an older committed request after the current expense was removed and a receipt was independently purged', async () => {
  const { b, selectedId, currentFiles, registered } = await boundReceiptSelection();
  const financial = structuredClone(snapshot());
  financial.trip_revision++;
  financial.collection_revision = '21';
  financial.entries = [];
  financial.receipts = [];
  financial.counts = { expenses: 0, shares: 0, payers: 0, items: 0, item_participants: 0, receipts: 0 };
  const base = need(config.rpc.getMockImplementation());
  config.rpc.mockImplementation(async (name, args) =>
    name === 'get_family_expense_snapshot_v2' ? { data: financial, error: null } : base(name, args)
  );
  prepareCurrent.mockImplementationOnce(async (_s, _o, guard: PlannerReadGuard) => {
    const w = currentFiles();
    w.trip_revision = financial.trip_revision;
    for (const key of ['active', 'lifecycle', 'trash'] as const) w[key].trip_revision = w.trip_revision;
    for (const row of w.active.files) row.context.observation.trip_revision = w.trip_revision;
    for (const row of w.lifecycle.files) row.observation.trip_revision = w.trip_revision;
    w.active.files.shift();
    w.lifecycle.files.shift();
    guard.confirmExpenseUploadFiles(w, financial);
    return { publish, complete, discard };
  });
  expect((await b.retainedUploads.submit(selectedId)).status).toBe('committed');
  expect(complete).toHaveBeenCalledOnce();
  for (const f of registered.files) expect((await offlineDb.familyFileUploads.get(f.id))?.original).toEqual(f.original);
});

it('refuses closure when a valid-looking archived row carries another native Trip identity', async () => {
  const { b, files } = await boundReceiptSelection();
  await b.retainedUploads.submit(original.command.operation_id);
  const meta = need(await offlineDb.syncMeta.get(KEY)),
    domain = need(originalCommandDomains(meta)),
    old = domain.expense_bundles[0];
  const row = { ...old.row, tripId: native + 1 };
  const { packingDependencyHash } = await import('./packingBagDependencyContract');
  await offlineDb.syncMeta.put(
    originalCommandMetadata(meta, 'expense_bundles', [
      { ...old, row, row_sha256: await packingDependencyHash(row, true) },
    ])
  );
  await expect(files.assertSettled()).rejects.toThrow();
});

it('ordinary cold startup discovers an unbound selection locally after a successor sign-in', async () => {
  const { selectedId, registered } = await boundReceiptSelection('direct', false);
  await deleteCurrentUserDb();
  await reopenForUser(26489);
  sid = crypto.randomUUID();
  useTripStore.setState({ trip: null });
  config.auth.mockClear();
  config.rpc.mockClear();
  const session = vi.spyOn(repo, 'session').mockRejectedValue(Error('Local inspection must not authenticate'));
  const draft = need(await need(startup().expenseUploads).inspect());
  expect(draft.receipts).toBe(2);
  expect(draft.registered).toBe(2);
  await draft.check();
  await draft.withdraw();
  expect(await need(startup().expenseUploads).inspect()).toBeNull();
  expect(config.auth).not.toHaveBeenCalled();
  expect(config.rpc).not.toHaveBeenCalled();
  expect(session).not.toHaveBeenCalled();
  expect(await offlineDb.mutationQueue.count()).toBe(0);
  expect(await offlineDb.familyExpenseUploads.get(selectedId)).toBeDefined();
  for (const f of registered.files) expect(await offlineDb.familyFileUploads.get(f.id)).toEqual(f);
});
it('a financial original prepared after local inspection prevents the older draft controller from withdrawing it', async () => {
  const { b, selectedId } = await boundReceiptSelection('direct', false);
  const draft = need(await need(startup().expenseUploads).inspect());
  original = (await b.retainedUploads.prepare(selectedId)).original;
  await expect(draft.withdraw()).rejects.toThrow();
  expect(await need(startup().expenseUploads).inspect()).toBeNull();
  expect(await offlineDb.familyExpenseUploadWithdrawals.count()).toBe(0);
  expect((await offlineDb.mutationQueue.get(selectedId))?.body).toEqual(original);
});
it('refuses registration and financial preparation after local withdrawal without sending any RPC', async () => {
  const { b, selectedId } = await boundReceiptSelection('direct', false);
  await need(await need(startup().expenseUploads).inspect()).withdraw();
  config.rpc.mockClear();
  await expect(b.retainedUploads.register(selectedId)).rejects.toThrow();
  await expect(b.retainedUploads.prepare(selectedId)).rejects.toThrow();
  await expect(b.retainedUploads.submit(selectedId)).rejects.toThrow();
  expect(config.rpc).not.toHaveBeenCalled();
  expect(await offlineDb.mutationQueue.count()).toBe(0);
});

async function coldUploads() {
  const f = await boundReceiptSelection('direct', false);
  // Model the original pre-registration rows. The server assigns the prechosen
  // fixture file IDs only when its finalizer receives the exact stored object.
  await offlineDb.familyFileUploads.bulkPut(f.selected.files);
  const objects = new Map<string, Blob>(),
    registered = new Map<string, string>();
  const hops: Array<{ kind: string; path: string; upsert?: boolean }> = [];
  let cut: ((kind: string, path: string) => Promise<void>) | undefined;
  const invoke = vi.fn(async (name: string, { body }: { body: { path: string } }) => {
    expect(name).toBe('finalize-private-upload');
    hops.push({ kind: 'finalize', path: body.path });
    const file = need(f.registered.files.find((r) => r.original.storagePath === body.path));
    if (!objects.has(body.path)) return { data: { error: 'object_missing' }, error: { context: { status: 404 } } };
    registered.set(body.path, need(file.result).fileId);
    await cut?.('finalize', body.path);
    return { data: { result: { ok: true, id: registered.get(body.path) } }, error: null };
  });
  const upload = vi.fn(async (path: string, blob: Blob, options: { upsert: boolean }) => {
    hops.push({ kind: 'upload', path, upsert: options.upsert });
    expect(options.upsert).toBe(false);
    if (objects.has(path)) return { error: Error('Object already exists') };
    objects.set(path, blob);
    await cut?.('upload', path);
    return { error: null };
  });
  Object.assign(config.client, { functions: { invoke }, storage: { from: () => ({ upload }) } });
  const base = need(config.rpc.getMockImplementation());
  config.rpc.mockImplementation(async (name, args) => {
    if (name === 'get_family_expense_bundle_upload_preflight_v1')
      return { data: { ...uploadPreflight(true), scope: { ...original.command.scope, session_id: sid } }, error: null };
    if (name === 'get_family_expense_bundle_context_v1')
      return { data: { ...context, scope: { ...context.scope, session_id: sid } }, error: null };
    return base(name, args);
  });
  config.rpc.mockClear();
  config.auth.mockClear();
  useTripStore.setState({ trip: null });
  return {
    ...f,
    objects,
    registered,
    hops,
    invoke,
    upload,
    cut: (hook?: typeof cut) => {
      cut = hook;
    },
  };
}
const startupDraft = async () => need(await need(startup().expenseUploads).inspect());
it('continues retained uploads explicitly from cold startup without preparing or sending an expense', async () => {
  const f = await coldUploads(),
    draft = await startupDraft();
  expect(f.hops).toEqual([]);
  expect(config.auth).not.toHaveBeenCalled();
  await need(draft.continueUploads)();
  expect(f.upload).toHaveBeenCalledTimes(2);
  expect(f.invoke).toHaveBeenCalledTimes(4);
  expect((await startupDraft()).registered).toBe(2);
  expect(await offlineDb.mutationQueue.count()).toBe(0);
  expect(await offlineDb.familyExpenseUploads.get(f.selectedId)).toEqual(f.selected.row);
  for (const file of f.selected.files)
    expect(await need(await offlineDb.familyFileUploads.get(file.id)).original.blob.text()).toBe(
      await file.original.blob.text()
    );
  expect(publish).not.toHaveBeenCalled();
});
it.each(['upload', 'finalize'])(
  'recovers a lost %s reply through explicit finalizer-first retry with identical byte paths',
  async (kind) => {
    const f = await coldUploads();
    let lost = false;
    f.cut(async (hop) => {
      if (!lost && hop === kind) {
        lost = true;
        throw Error('Lost reply');
      }
    });
    await expect(need((await startupDraft()).continueUploads)()).rejects.toThrow('Lost reply');
    expect(await offlineDb.mutationQueue.count()).toBe(0);
    f.cut();
    await need((await startupDraft()).continueUploads)();
    expect(f.upload).toHaveBeenCalledTimes(2);
    expect(new Set(f.hops.filter((h) => h.kind === 'upload').map((h) => h.path)).size).toBe(2);
    expect((await startupDraft()).registered).toBe(2);
    expect(await offlineDb.familyExpenseUploads.get(f.selectedId)).toEqual(f.selected.row);
  }
);
it('preserves a partial upload batch and resumes it after a cold successor sign-in', async () => {
  const f = await coldUploads();
  let writes = 0;
  f.cut(async (kind) => {
    if (kind === 'upload' && ++writes === 2) throw Error('Second upload reply lost');
  });
  await expect(need((await startupDraft()).continueUploads)()).rejects.toThrow();
  expect((await startupDraft()).registered).toBe(1);
  await deleteCurrentUserDb();
  await reopenForUser(26489);
  sid = crypto.randomUUID();
  f.cut();
  await need((await startupDraft()).continueUploads)();
  expect(f.upload).toHaveBeenCalledTimes(2);
  expect((await startupDraft()).registered).toBe(2);
  expect(need(await offlineDb.familyExpenseUploads.get(f.selectedId)).original.scope.session_id).toBe(
    f.selected.row.original.scope.session_id
  );
  expect(await offlineDb.mutationQueue.count()).toBe(0);
});
it('prepares exactly one current-session expense from cold successor recovery without sending it', async () => {
  const f = await coldUploads();
  await need((await startupDraft()).continueUploads)();
  sid = crypto.randomUUID();
  await need((await startupDraft()).prepareExpense)();
  const retained = need(await offlineDb.mutationQueue.get(f.selectedId));
  const p = parseExpenseBundleOriginal(retained.body);
  expect(p.command.scope.session_id).toBe(sid);
  expect(p.command.operation_id).toBe(f.selectedId);
  expect(p.command.desired).toEqual(f.selected.row.original.desired);
  expect(await offlineDb.mutationQueue.count()).toBe(1);
  expect(call.mock.calls.some((c) => c[0] === 'save_family_expense_bundle_v1')).toBe(false);
  expect(await need(startup().expenseUploads).inspect()).toBeNull();
  expect(need(await startup().inspect()).domain).toBe('expense');
  expect(publish).not.toHaveBeenCalled();
});
it('does not authenticate or rebuild when another tab already retained the financial original', async () => {
  const { b, selectedId } = await boundReceiptSelection('direct', false),
    draft = await startupDraft();
  original = (await b.retainedUploads.prepare(selectedId)).original;
  config.auth.mockClear();
  config.rpc.mockClear();
  await need(draft.prepareExpense)();
  await need(draft.continueUploads)();
  expect(config.auth).not.toHaveBeenCalled();
  expect(config.rpc).not.toHaveBeenCalled();
  expect(await offlineDb.mutationQueue.count()).toBe(1);
  expect(need(await offlineDb.mutationQueue.get(selectedId)).body).toEqual(original);
});
it('after a lost preparation return, another explicit attempt discovers the retained original without new observations', async () => {
  const { selectedId } = await boundReceiptSelection('direct', false),
    draft = await startupDraft();
  const auth = need(config.auth.getMockImplementation());
  let lost = false;
  config.auth.mockImplementation(async () => {
    if (!lost && (await offlineDb.mutationQueue.get(selectedId))) {
      lost = true;
      throw Error('Lost preparation return');
    }
    return auth();
  });
  await expect(need(draft.prepareExpense)()).rejects.toThrow('Lost preparation return');
  const retained = need(await offlineDb.mutationQueue.get(selectedId));
  config.rpc.mockClear();
  config.auth.mockClear();
  await need(draft.prepareExpense)();
  expect(config.auth).not.toHaveBeenCalled();
  expect(config.rpc).not.toHaveBeenCalled();
  expect(await offlineDb.mutationQueue.get(selectedId)).toEqual(retained);
});
it('does not prepare a financial request when any receipt registration is unresolved', async () => {
  const f = await coldUploads();
  await expect(need((await startupDraft()).prepareExpense)()).rejects.toThrow();
  expect(await offlineDb.mutationQueue.count()).toBe(0);
  expect(f.hops).toEqual([]);
  expect(config.rpc.mock.calls.some((c) => c[0] === 'get_family_expense_bundle_context_v1')).toBe(false);
});
it.each(['uploads', 'commands', 'native_controls', 'costs', 'files_metadata', 'upload'] as const)(
  'refuses revoked %s admission before a Storage request',
  async (key) => {
    const f = await coldUploads(),
      base = need(config.rpc.getMockImplementation());
    config.rpc.mockImplementation(async (name, args) => {
      const response = await base(name, args);
      if (name === 'get_family_expense_bundle_upload_preflight_v1') {
        const p = structuredClone(response.data);
        Object.assign(key in p.authority ? p.authority : p.admission, { [key]: false });
        return { ...response, data: p };
      }
      return response;
    });
    await expect(need((await startupDraft()).continueUploads)()).rejects.toThrow();
    expect(f.hops).toEqual([]);
    expect(await offlineDb.mutationQueue.count()).toBe(0);
    expect(await offlineDb.familyFileUploads.toArray()).toEqual(
      [...f.selected.files].sort((a, b) => a.id.localeCompare(b.id))
    );
  }
);
it.each(['source', 'session', 'client', 'owner', 'offline'] as const)(
  'fences an action when %s changes during fresh Auth capture',
  async (kind) => {
    const f = await coldUploads(),
      draft = await startupDraft(),
      auth = need(config.auth.getMockImplementation());
    config.auth.mockImplementationOnce(async () => {
      const value = await auth();
      if (kind === 'source') config.source = 'https://changed.invalid';
      if (kind === 'session') sid = crypto.randomUUID();
      if (kind === 'client') config.client = { rpc: config.rpc };
      if (kind === 'owner') active = false;
      if (kind === 'offline') setForcedOffline(true);
      return value;
    });
    await expect(need(draft.continueUploads)()).rejects.toThrow();
    expect(f.hops).toEqual([]);
    expect(config.rpc).not.toHaveBeenCalled();
    expect(await offlineDb.mutationQueue.count()).toBe(0);
  }
);
it('refuses fresh Auth with another user even when local draft ownership remains unchanged', async () => {
  const f = await coldUploads();
  config.auth.mockResolvedValue({ user_id: crypto.randomUUID(), session_id: sid });
  await expect(need((await startupDraft()).continueUploads)()).rejects.toThrow();
  expect(f.hops).toEqual([]);
  expect(config.rpc).not.toHaveBeenCalled();
});
it('a read-only recovery controller cannot start upload or expense preparation', async () => {
  const f = await coldUploads(),
    draft = await startupDraft(),
    release = installReadOnlySession();
  try {
    await expect(need(draft.continueUploads)()).rejects.toThrow('read only');
    await expect(need(draft.prepareExpense)()).rejects.toThrow('read only');
  } finally {
    release();
  }
  expect(config.auth).not.toHaveBeenCalled();
  expect(f.hops).toEqual([]);
});
it('offline continuation refuses before Auth while local checking and withdrawal remain available', async () => {
  const f = await coldUploads(),
    draft = await startupDraft();
  setForcedOffline(true);
  await expect(need(draft.continueUploads)()).rejects.toThrow();
  await expect(need(draft.prepareExpense)()).rejects.toThrow();
  await draft.check();
  await draft.withdraw();
  expect(config.auth).not.toHaveBeenCalled();
  expect(f.hops).toEqual([]);
});
it('a withdrawn selection cannot restart uploads or prepare an expense through an older controller', async () => {
  const f = await coldUploads(),
    draft = await startupDraft();
  await draft.withdraw();
  await expect(need(draft.continueUploads)()).rejects.toThrow();
  await expect(need(draft.prepareExpense)()).rejects.toThrow();
  expect(config.auth).not.toHaveBeenCalled();
  expect(f.hops).toEqual([]);
  expect(await offlineDb.mutationQueue.count()).toBe(0);
});
it('coalesces matching mounted continuation actions and refuses overlapping preparation', async () => {
  const f = await coldUploads(),
    draft = await startupDraft();
  const one = need(draft.continueUploads)();
  expect(need(draft.continueUploads)()).toBe(one);
  await expect(need(draft.prepareExpense)()).rejects.toThrow();
  await one;
  expect(f.upload).toHaveBeenCalledTimes(2);
  expect(await offlineDb.mutationQueue.count()).toBe(0);
});
it('after preparation only a later explicit financial action submits and publishes the complete expense', async () => {
  const f = await coldUploads();
  await need((await startupDraft()).continueUploads)();
  await need((await startupDraft()).prepareExpense)();
  original = parseExpenseBundleOriginal(need(await offlineDb.mutationQueue.get(f.selectedId)).body);
  expect(publish).not.toHaveBeenCalled();
  expect(call.mock.calls.some((c) => c[0] === 'save_family_expense_bundle_v1')).toBe(false);
  const task = need(await startup().inspect());
  expect(await task.retry()).toBe('committed');
  expect(publish).toHaveBeenCalledOnce();
  expect(complete).toHaveBeenCalledOnce();
  expect(await offlineDb.mutationQueue.count()).toBe(0);
  expect(await offlineDb.familyExpenseUploads.get(f.selectedId)).toEqual(f.selected.row);
  for (const file of f.selected.files)
    expect(need(await offlineDb.familyFileUploads.get(file.id)).state).toBe('confirmed');
});

it.each(['session', 'visibility'] as const)(
  'stops after an uploaded object when %s changes before the registration checkpoint',
  async (kind) => {
    const f = await coldUploads(),
      draft = await startupDraft();
    f.cut(async (hop) => {
      if (hop === 'upload') {
        if (kind === 'session') sid = crypto.randomUUID();
        else active = false;
      }
    });
    await expect(need(draft.continueUploads)()).rejects.toThrow();
    expect(f.upload).toHaveBeenCalledOnce();
    expect(f.objects.size).toBe(1);
    expect(await offlineDb.mutationQueue.count()).toBe(0);
    expect((await offlineDb.familyFileUploads.toArray()).every((r) => r.state === 'retained')).toBe(true);
  }
);
it('the startup buttons explicitly upload, prepare, then submit through financial recovery', async () => {
  const f = await coldUploads(),
    recovery = startup(),
    retry = vi.fn(async () => {});
  activateFamilyFrontend();
  render(createElement(FamilyPlannerTaskRecovery, { recovery, problem: { current: () => active, retry } }));
  const button = await screen.findByRole('button', { name: 'Continue receipt uploads' });
  expect(f.hops).toEqual([]);
  expect(config.auth).not.toHaveBeenCalled();
  expect(screen.queryByRole('button', { name: 'Prepare expense save' })).not.toBeInTheDocument();
  fireEvent.click(button);
  const prepare = await screen.findByRole('button', { name: 'Prepare expense save' });
  expect(await offlineDb.mutationQueue.count()).toBe(0);
  expect(f.upload).toHaveBeenCalledTimes(2);
  fireEvent.click(prepare);
  const submit = await screen.findByRole('button', { name: 'Retry original request: Expense with receipts' });
  original = parseExpenseBundleOriginal(need(await offlineDb.mutationQueue.get(f.selectedId)).body);
  expect(publish).not.toHaveBeenCalled();
  expect(retry).not.toHaveBeenCalled();
  expect(call.mock.calls.some((c) => c[0] === 'save_family_expense_bundle_v1')).toBe(false);
  fireEvent.click(submit);
  await waitFor(() => expect(retry).toHaveBeenCalledOnce());
  expect(publish).toHaveBeenCalledOnce();
  expect(complete).toHaveBeenCalledOnce();
  expect(await offlineDb.mutationQueue.count()).toBe(0);
  expect(await offlineDb.familyExpenseUploads.get(f.selectedId)).toEqual(f.selected.row);
});
it('the recovery panel retains partial progress after a lost reply and waits for another explicit click', async () => {
  const f = await coldUploads();
  let lost = false;
  f.cut(async (hop) => {
    if (!lost && hop === 'upload') {
      lost = true;
      throw Error('Upload reply lost');
    }
  });
  activateFamilyFrontend();
  render(
    createElement(FamilyPlannerTaskRecovery, {
      recovery: startup(),
      problem: { current: () => active, retry: async () => {} },
    })
  );
  fireEvent.click(await screen.findByRole('button', { name: 'Continue receipt uploads' }));
  await screen.findByText('This recovery action could not be confirmed. Inspect or export the saved original before trying again.');
  expect(screen.queryByText('Upload reply lost')).toBeNull();
  await waitFor(() => expect(screen.getByRole('button', { name: 'Continue receipt uploads' })).toBeEnabled());
  expect(f.upload).toHaveBeenCalledOnce();
  expect(await offlineDb.mutationQueue.count()).toBe(0);
  f.cut();
  fireEvent.click(screen.getByRole('button', { name: 'Continue receipt uploads' }));
  await screen.findByRole('button', { name: 'Prepare expense save' });
  expect(f.upload).toHaveBeenCalledTimes(2);
});
it('offline recovery disables network buttons while preserving local check and cancellation', async () => {
  const f = await coldUploads();
  setForcedOffline(true);
  activateFamilyFrontend();
  render(
    createElement(FamilyPlannerTaskRecovery, {
      recovery: startup(),
      problem: { current: () => active, retry: async () => {} },
    })
  );
  expect(await screen.findByRole('button', { name: 'Continue receipt uploads' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Check retained draft' })).toBeEnabled();
  expect(screen.getByRole('button', { name: 'Cancel draft…' })).toBeEnabled();
  expect(f.hops).toEqual([]);
  expect(config.auth).not.toHaveBeenCalled();
});
it('the read-only panel disables continuation and preparation without authenticating', async () => {
  const f = await coldUploads(),
    release = installReadOnlySession();
  try {
    const recovery = startup();
    activateFamilyFrontend();
    render(
      createElement(FamilyPlannerTaskRecovery, { recovery, problem: { current: () => active, retry: async () => {} } })
    );
    expect(await screen.findByRole('button', { name: 'Continue receipt uploads' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Check retained draft' })).toBeEnabled();
  } finally {
    cleanup();
    release();
  }
  expect(config.auth).not.toHaveBeenCalled();
  expect(f.hops).toEqual([]);
});
it('an open panel redirects to an existing financial original instead of rebuilding it', async () => {
  const { b, selectedId } = await boundReceiptSelection('direct', false),
    recovery = startup();
  activateFamilyFrontend();
  render(
    createElement(FamilyPlannerTaskRecovery, { recovery, problem: { current: () => active, retry: async () => {} } })
  );
  const button = await screen.findByRole('button', { name: 'Prepare expense save' });
  original = (await b.retainedUploads.prepare(selectedId)).original;
  config.rpc.mockClear();
  fireEvent.click(button);
  await screen.findByRole('button', { name: 'Retry original request: Expense with receipts' });
  expect(config.rpc).not.toHaveBeenCalled();
  expect(await offlineDb.mutationQueue.count()).toBe(1);
  expect(need(await offlineDb.mutationQueue.get(selectedId)).body).toEqual(original);
});
it('unmounting the recovery panel during upload stops subsequent requests and preserves the bytes', async () => {
  const f = await coldUploads(),
    recovery = startup(),
    channel = need(recovery.expenseUploads),
    base = channel.inspect;
  let pending: Promise<void> | undefined, entered!: () => void, release!: () => void;
  const waiting = new Promise<void>((r) => {
      entered = r;
    }),
    resume = new Promise<void>((r) => {
      release = r;
    });
  vi.spyOn(channel, 'inspect').mockImplementation(async (...args) => {
    const d = await base(...args);
    if (d) {
      const originalAction = need(d.continueUploads);
      d.continueUploads = () => {
        pending = originalAction();
        return pending;
      };
    }
    return d;
  });
  f.cut(async (hop) => {
    if (hop === 'upload') {
      entered();
      await resume;
    }
  });
  activateFamilyFrontend();
  const view = render(
    createElement(FamilyPlannerTaskRecovery, { recovery, problem: { current: () => active, retry: async () => {} } })
  );
  fireEvent.click(await screen.findByRole('button', { name: 'Continue receipt uploads' }));
  await waiting;
  view.unmount();
  const refused = expect(need(pending)).rejects.toThrow();
  release();
  await refused;
  expect(f.upload).toHaveBeenCalledOnce();
  expect(f.invoke).toHaveBeenCalledOnce();
  expect(await offlineDb.mutationQueue.count()).toBe(0);
  for (const file of f.selected.files)
    expect(need(await offlineDb.familyFileUploads.get(file.id)).original).toEqual(file.original);
  expect(publish).not.toHaveBeenCalled();
});

it('constructs read-only startup recovery without Auth or writers and exports the complete parent and byte originals', async () => {
  const f = await coldUploads(),
    release = installReadOnlySession();
  try {
    const recovery = startup(),
      draft = need(await need(recovery.expenseUploads).inspect());
    expect(draft.canWithdraw).toBe(false);
    expect(await recovery.inspect()).toBeNull();
    await recovery.export();
    expect(downloaded).toHaveBeenCalledOnce();
    const [blob, name] = downloaded.mock.calls[0] as [Blob, string];
    const envelope = JSON.parse(await blob.text()),
      payload = JSON.parse(envelope.payload);
    expect(name).toBe('family-original-work-v7.json');
    expect(payload.automatic_replay).toBe(false);
    expect(payload.counts).toMatchObject({ expense_upload_selections: 1, file_upload_originals: 2 });
    expect(envelope.payload).toContain(f.selectedId);
    await expect(need(draft.continueUploads)()).rejects.toThrow('read only');
    expect(config.auth).not.toHaveBeenCalled();
    expect(config.rpc).not.toHaveBeenCalled();
    expect(f.hops).toEqual([]);
  } finally {
    release();
  }
});
it('retires a read-only recovery export after source ownership changes', async () => {
  await coldUploads();
  const release = installReadOnlySession();
  try {
    const recovery = startup();
    active = false;
    await expect(recovery.export()).rejects.toThrow();
    expect(downloaded).not.toHaveBeenCalled();
  } finally {
    release();
  }
});

it('a read-only startup context cannot silently gain network controls when its lease ends', async () => {
  const f = await coldUploads(),
    release = installReadOnlySession(),
    recovery = startup();
  const draft = need(await need(recovery.expenseUploads).inspect());
  release();
  await expect(need(draft.continueUploads)()).rejects.toThrow();
  await expect(recovery.export()).rejects.toThrow();
  expect(f.hops).toEqual([]);
  expect(config.auth).not.toHaveBeenCalled();
  expect(downloaded).not.toHaveBeenCalled();
});

it.each(['author', 'review'] as const)('old bundle %s startup checks v3 and preserves its original receipt set', async (kind) => {
  vi.stubEnv('VITE_FAMILY_EXPENSE_FX_RECOVERY_QUALIFICATION', 'local-original-v1');
  if (kind === 'review') reviewing();
  status = 'committed';
  const expected = await retain(), before = structuredClone(expected), full = syntheticExpenseFxCurrent(snapshot());
  sid = crypto.randomUUID();
  const task = need(await startup(true).inspect());
  expect(await task.check()).toBe('committed');
  expect(prepareFxCurrent.mock.calls[0][0].entries.map((e: any) => e.fx)).toEqual(full.entries.map(e => e.fx));
  expect(prepareFxCurrent.mock.calls[0][0].receipts).toEqual(full.receipts);
  expect(prepareCurrent).not.toHaveBeenCalled(); expect(readCurrent).not.toHaveBeenCalled();
  expect(config.rpc.mock.calls.some(([n]) => ['get_family_expense_snapshot_v1', 'get_family_expense_snapshot_v2', 'save_family_expense_bundle_v1', 'review_family_expense_bundle_v1'].includes(n))).toBe(false);
  expect(await row()).toBeUndefined();
  const journal = await domains();
  expect((kind === 'review' ? journal!.expense_bundle_reviews : journal!.expense_bundles)[0].row).toEqual(before);
});
it.each(['older-read', 'missing-fact', 'missing-publisher', 'staging-failed'] as const)('retains old expense-plus-receipts work on %s in an FX cohort', async (mode) => {
  vi.stubEnv('VITE_FAMILY_EXPENSE_FX_RECOVERY_QUALIFICATION', 'local-original-v1'); status = 'committed';
  const expected = await retain();
  if (mode === 'older-read') config.fxRead.mockResolvedValue(snapshot());
  if (mode === 'missing-fact') { const bad = structuredClone(syntheticExpenseFxCurrent(snapshot())) as any; delete bad.entries[0].fx; config.fxRead.mockResolvedValue(bad); }
  if (mode === 'staging-failed') prepareFxCurrent.mockRejectedValue(Error('Full v3 staging refused'));
  await expect(engine({ fx: true, observed: false, expected, refresh: mode !== 'missing-publisher' }).reconcile()).rejects.toThrow();
  expect(await row()).toEqual(expected); expect(publish).not.toHaveBeenCalled(); expect(prepareCurrent).not.toHaveBeenCalled();
  expect(readCurrent).not.toHaveBeenCalled();
});

it.each(['complete', 'missing-file-proof', 'changed-projected-fx'] as const)(
  'old bound receipt-upload recovery through v3: %s', async (mode) => {
    vi.stubEnv('VITE_FAMILY_EXPENSE_FX_RECOVERY_QUALIFICATION', 'local-original-v1');
    const { selectedId, registered, files, currentFiles } = await boundReceiptSelection();
    const expected = need(await row()); status = 'committed';
    const full = syntheticExpenseFxCurrent(snapshot()), views = await repo.views();
    prepareFxCurrent.mockImplementation(async (current, guard: PlannerReadGuard) => {
      const projectedFiles = currentFiles().active.files.map(f => {
        const id = views.ids.register('file', f.context.file_id);
        return { id, trip_id: native, filename: f.context.state.original_name, original_name: f.context.state.original_name, mime_type: f.context.state.mime_type, file_size: f.context.state.size_bytes, url: `/api/family/files/${id}/open` };
      });
      const budgetItems = projectExpenseFxExpenses(current, views, projectedFiles);
      if (mode === 'changed-projected-fx') budgetItems[0].family_fx = { ...budgetItems[0].family_fx!, rate: '9.00000000' } as never;
      assertExpenseFxCurrentPublication(current, { familyExpenseSnapshot: current, files: projectedFiles, budgetItems, trip: { id: native, currency: current.trip_currency_code ?? 'USD', family_calendar: { trip_revision: current.trip_revision } } }, views);
      if (mode !== 'missing-file-proof') guard.confirmExpenseUploadFiles(currentFiles(), expenseFxReceipts(current));
      await guard.check(); return { publish, complete, discard };
    });
    const task = need(await startup(true).inspect());
    if (mode !== 'complete') {
      await expect(task.check()).rejects.toThrow();
      expect(await offlineDb.mutationQueue.get(selectedId)).toEqual(expected); expect(publish).not.toHaveBeenCalled();
      for (const f of registered.files) expect((await files.read(f.id)).state).toBe('registered');
      return;
    }
    expect(await task.check()).toBe('committed');
    expect(prepareFxCurrent.mock.calls[0][0]).toEqual(full);
    expect(await offlineDb.mutationQueue.get(selectedId)).toBeUndefined();
    for (const f of registered.files) { const now = await files.read(f.id); expect(now.state).toBe('confirmed'); expect(now.original).toEqual(f.original); }
    expect((await domains())!.expense_bundles[0].row).toEqual(expected);
    await files.assertSettled();
  }
);
