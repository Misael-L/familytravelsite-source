import { parseExpenseFxAck, type ExpenseFxOriginal } from '@family/backend/lib/costs/expenseFxCommand';
import { parseExpenseFxSnapshot } from '@family/backend/lib/costs/expenseFxSnapshot';
import 'fake-indexeddb/auto';
import { createElement } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import wire from '../../../../family-backend/tests/expenseFxSessionSqlFixture.json';
import { familyExpenseFxUploadFixture } from '../../../tests/helpers/familyExpenseFxUploads';
import { importTrip } from '../../../tests/helpers/familyImport';
import { cleanup, fireEvent, render, screen, waitFor } from '../../../tests/helpers/render';
import { deleteCurrentUserDb, invalidateOfflineSession, offlineDb, reopenForUser } from '../../db/offlineDb';
import { ORIGINAL_COMMAND_ARCHIVE_KEY as KEY, originalCommandDomains } from '../../db/originalCommandArchive';
import { installReadOnlySession } from '../../db/readOnlySession';
import { _resetNetworkMode, setForcedOffline } from '../../sync/networkMode';
import { createAuthenticatedExpenseFxWorkspace } from './authenticatedExpenseFxWorkspace';
import { expenseFxReceipts } from './expenseFxPublication';
import { type ExpenseUploadBinding } from './expenseUploadSelectionContract';
import { expenseUploadSelectionState } from './expenseUploadSelectionState';
import { FamilyFxExpenseForm } from './FamilyFxExpenseForm';
import { FamilyPlannerControllerContext, type FamilyPlannerController } from './plannerControllerContext';
import { createPlannerExpenseWorkspacePort } from './plannerExpenseWorkspacePort';
import { afterPlannerSave } from './plannerRealtimeHold';
import type { PlannerReadGuard } from './plannerReadGuard';
import { activateFamilyFrontend } from './runtime';
const sdk = vi.hoisted(() => ({ source: 'http://127.0.0.1:58071', native: false, client: {} as any, auth: vi.fn() }));
vi.mock('@family/backend/supabase/client', () => ({ getSupabaseBrowserClient: () => sdk.client }));
vi.mock('@family/backend/supabase/env', () => ({ getSupabaseUrl: () => sdk.source }));
vi.mock('./legacy/data/supabase/env', () => ({ getSupabaseUrl: () => sdk.source }));
vi.mock('../../native/platform', () => ({ isNativeApp: () => sdk.native }));
vi.mock('@family/backend/supabase/stayRpc', async (imported) => ({
  ...(await imported<object>()),
  stayAuthIdentity: () => sdk.auth(),
}));
let h: Awaited<ReturnType<typeof familyExpenseFxUploadFixture>>;
const publish = vi.fn(),
  complete = vi.fn(),
  discard = vi.fn(),
  prepareCurrent = vi.fn();
const raw = () =>
  createAuthenticatedExpenseFxWorkspace(h.repo, h.native, {
    source: () => sdk.source,
    disposed: () => !h.live,
    prepareCurrent,
  });
const domains = async () => originalCommandDomains(await offlineDb.syncMeta.get(KEY));
/** Real local protocol and authenticated adapters, with controlled SQL-shaped
 * financial/Files replies. Does not claim live SQL, browser or complete App acceptance. */
async function selected(publication: 'direct' | 'propose' = 'direct', prepared = true, empty = false) {
  const w = await raw(),
    args = h.input();
  args.query.publication = publication;
  let bound: ExpenseUploadBinding,
    id = '',
    original: ExpenseFxOriginal | null = null;
  if (!empty) {
    const retained = await w.retainedUploads.retain(args);
    id = retained.row.id;
    await w.retainedUploads.register(id);
    bound = await w.retainedUploads.read(id);
    original = prepared ? (await w.retainedUploads.prepare(id)).original : null;
  }
  const files = h.filesWorkspace.getMockImplementation()!;
  let initial = empty ? undefined : await files();
  const captureRequest = async (command: ExpenseFxOriginal['command']) => {
    if (!id) {
      id = command.operation_id;
      const row = (await offlineDb.familyExpenseUploads.get(id))!;
      const selected = await Promise.all(
        row.original.uploads.map(async (f) => (await offlineDb.familyFileUploads.get(f.id))!)
      );
      bound = { row, files: selected };
    }
    initial ??= await files();
  };
  let status: 'unknown' | 'committed' | 'proposed' | 'cancelled' | 'rejected' = 'unknown',
    lose = false;
  const sends: unknown[] = [];
  let request = original?.command;
  const proposal = crypto.randomUUID();
  const ack = () => {
    if (!request) throw Error('Missing request');
    const a: any = structuredClone(wire.records.direct_save_ack);
    Object.assign(a, {
      operation_id: id,
      expense_id: bound.row.expenseId,
      trip_id: importTrip,
      publication,
      status,
      proposal_id: publication === 'propose' ? proposal : null,
    });
    if (status === 'committed') {
      Object.assign(a, { receipts_changed: true, trip_revision_after: initial!.trip_revision + 1 });
      Object.assign(a.state_after.expense, {
        id: bound.row.expenseId,
        trip_id: importTrip,
        created_by_person_id: h.scope.person_id,
      });
      Object.assign(a.state_after.fx, {
        expense_id: bound.row.expenseId,
        trip_id: importTrip,
        recorded_by_person_id: h.scope.person_id,
      });
      a.state_after.receipts = bound.files
        .map((f) => ({
          expense_id: bound.row.expenseId,
          file_id: f.result!.fileId,
          attached_at: '2026-12-05T00:00:00.000000Z',
        }))
        .sort((a, b) => a.file_id.localeCompare(b.file_id));
    } else
      Object.assign(a, {
        changed: false,
        money_changed: false,
        fx_changed: false,
        receipts_changed: false,
        state_after: null,
        trip_revision_after: null,
        collection_revision_after: null,
      });
    return parseExpenseFxAck(a, request);
  };
  const snapshot = () => {
    const s: any = structuredClone(wire.records.direct_save_snapshot);
    s.scope = structuredClone(h.scope);
    s.trip_revision = initial!.trip_revision + (status === 'committed' ? 1 : 0);
    const a = status === 'committed' ? ack() : null;
    s.entries = a
      ? [{ created_at: '2026-12-05T00:00:00.000000Z', state: a.state_after!.expense, fx: a.state_after!.fx }]
      : [];
    s.receipts = a ? a.state_after!.receipts : [];
    s.counts = {
      expenses: s.entries.length,
      fx_facts: s.entries.length,
      payers: a ? a.state_after!.expense.payers.length : 0,
      shares: a ? a.state_after!.expense.shares.length : 0,
      items: 0,
      item_participants: 0,
      receipts: s.receipts.length,
    };
    return parseExpenseFxSnapshot(s);
  };
  const currentFiles = async () => {
    if (!initial) return files();
    const f = await files(),
      revision = snapshot().trip_revision;
    f.trip_revision = revision;
    for (const k of ['active', 'lifecycle', 'trash'] as const) f[k].trip_revision = revision;
    for (const e of f.active.files) e.context.observation.trip_revision = revision;
    for (const e of f.lifecycle.files) e.observation.trip_revision = revision;
    return f;
  };
  const base = h.rpc.getMockImplementation()!;
  h.rpc.mockImplementation(async (name, args) => {
    if (name === 'get_family_expense_fx_outcome_v1') {
      await captureRequest(args.p_command);
      request ??= args.p_command;
      if (args.p_cancel && status === 'unknown') status = 'cancelled';
      return {
        data: {
          format: 'family.expense-fx-outcome.v1',
          operation_id: id,
          expense_id: bound.row.expenseId,
          current_scope: structuredClone(h.scope),
          status,
          acknowledgement: status === 'unknown' || (status === 'cancelled' && publication === 'direct') ? null : ack(),
        },
        error: null,
      };
    }
    if (name === 'save_family_expense_fx_command_v1') {
      expect((await offlineDb.mutationQueue.get(id))?.body).toEqual({
        format: 'family.expense-fx-intent.v1',
        source_url: sdk.source,
        command: args.p_command,
      });
      request = args.p_command;
      sends.push(structuredClone(args.p_command));
      status = publication === 'direct' ? 'committed' : 'proposed';
      if (lose) {
        lose = false;
        throw Error('Lost financial save reply');
      }
      return { data: ack(), error: null };
    }
    if (name === 'get_family_expense_snapshot_v3') return { data: snapshot(), error: null };
    if (name === 'get_family_trip_files_workspace_v1') return { data: await currentFiles(), error: null };
    return base(name, args);
  });
  prepareCurrent.mockImplementation(async (current, _outcome, guard: PlannerReadGuard) => {
    expect(current.format).toBe('family.expense-snapshot.v3');
    guard.confirmExpenseUploadFiles(await currentFiles(), expenseFxReceipts(current));
    await guard.check();
    return { publish, complete, discard };
  });
  h.rpc.mockClear();
  return {
    w,
    get id() {
      return id;
    },
    get bound() {
      return bound;
    },
    original: original as ExpenseFxOriginal,
    sends,
    snapshot,
    currentFiles,
    setStatus: (v: typeof status) => {
      status = v;
    },
    loseReply: () => {
      lose = true;
    },
  };
}
beforeEach(async () => {
  for (const [key, v] of Object.entries({
    VITE_FAMILY_EXPENSE_READ_QUALIFICATION: 'local-v5',
    VITE_FAMILY_EXPENSE_COMMAND_QUALIFICATION: 'local-original-v1',
    VITE_FAMILY_EXPENSE_FX_RECOVERY_QUALIFICATION: 'local-original-v1',
    VITE_FAMILY_EXPENSE_BUNDLE_RECOVERY_QUALIFICATION: 'local-original-v1',
  }))
    vi.stubEnv(key, v);
  sdk.source = 'http://127.0.0.1:58071';
  sdk.native = false;
  _resetNetworkMode();
  h = await familyExpenseFxUploadFixture();
  sdk.client = h.client;
  sdk.auth.mockReset().mockImplementation(async () => ({ user_id: h.scope.user_id, session_id: h.scope.session_id }));
  publish.mockReset();
  complete.mockReset();
  discard.mockReset().mockResolvedValue(undefined);
  prepareCurrent.mockReset();
});
afterEach(async () => {
  cleanup();
  await h.close();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  _resetNetworkMode();
});
it.each(['direct', 'propose'] as const)(
  'saves the exact %s original and atomically confirms receipts after current v3/Files publication',
  async (kind) => {
    const c = await selected(kind),
      r = await c.w.retainedUploads.submit(c.id);
    expect(r.status).toBe(kind === 'direct' ? 'committed' : 'proposed');
    expect(c.sends).toEqual([c.original.command]);
    expect(await offlineDb.mutationQueue.count()).toBe(0);
    expect((await domains())?.expense_fx_commands[0].row.body).toEqual(c.original);
    expect(await offlineDb.familyExpenseUploads.get(c.id)).toEqual(c.bound.row);
    for (const f of c.bound.files) {
      const now = await offlineDb.familyFileUploads.get(f.id);
      expect(now).toEqual({ ...f, state: 'confirmed' });
    }
    expect((await expenseUploadSelectionState(offlineDb, importTrip, h.native)).pending).toEqual([]);
    expect(publish).toHaveBeenCalledOnce();
    expect(complete).toHaveBeenCalledOnce();
    expect(discard).not.toHaveBeenCalled();
  }
);
it('unknown inspection never dispatches or settles the selection', async () => {
  const c = await selected();
  expect((await c.w.retainedUploads.inspect(c.id)).status).toBe('unknown');
  expect(c.sends).toEqual([]);
  expect(await offlineDb.mutationQueue.count()).toBe(1);
  expect(publish).not.toHaveBeenCalled();
});
it('submission requires an existing financial original and never builds one from a receipt draft', async () => {
  const c = await selected('direct', false);
  h.fxContext.mockClear();
  await expect(c.w.retainedUploads.submit(c.id)).rejects.toThrow();
  expect(h.fxContext).not.toHaveBeenCalled();
  expect(c.sends).toEqual([]);
  expect(await offlineDb.mutationQueue.count()).toBe(0);
});
it('a lost server reply is recovered by outcome inspection without another send', async () => {
  const c = await selected();
  c.loseReply();
  await expect(c.w.retainedUploads.submit(c.id)).rejects.toThrow('Lost financial save reply');
  expect((await offlineDb.mutationQueue.get(c.id))?.body).toEqual(c.original);
  expect((await offlineDb.familyFileUploads.toArray()).every((f) => f.state === 'registered')).toBe(true);
  const reopened = await raw();
  expect((await reopened.retainedUploads.inspect(c.id)).status).toBe('committed');
  expect(c.sends).toEqual([c.original.command]);
  expect(await offlineDb.mutationQueue.count()).toBe(0);
});
it('a cold successor can inspect committed work but cannot send an unknown predecessor', async () => {
  const c = await selected();
  await deleteCurrentUserDb();
  await reopenForUser(h.owner.native_user);
  h.setScope({ ...h.scope, session_id: crypto.randomUUID() });
  const reopened = await raw();
  await expect(reopened.retainedUploads.submit(c.id)).rejects.toThrow();
  expect(c.sends).toEqual([]);
  c.setStatus('committed');
  expect((await reopened.retainedUploads.inspect(c.id)).status).toBe('committed');
  expect((await domains())!.expense_fx_commands[0].row.body).toEqual(c.original);
});
it('duplicate submissions coalesce and conflicting actions are refused', async () => {
  const c = await selected(),
    p = c.w.retainedUploads.submit(c.id);
  expect(c.w.retainedUploads.submit(c.id)).toBe(p);
  await expect(c.w.retainedUploads.cancel(c.id)).rejects.toThrow();
  await p;
  expect(c.sends).toHaveLength(1);
});
it('competing workspace instances send once and reuse the archived original', async () => {
  const c = await selected(),
    other = await raw();
  await Promise.all([c.w.retainedUploads.submit(c.id), other.retainedUploads.submit(c.id)]);
  expect(c.sends).toEqual([c.original.command]);
});
it('missing Files confirmation cannot publish or confirm the selected receipts', async () => {
  const c = await selected();
  prepareCurrent.mockImplementation(async () => ({ publish, complete, discard }));
  await expect(c.w.retainedUploads.submit(c.id)).rejects.toThrow();
  expect(c.sends).toHaveLength(1);
  expect(publish).not.toHaveBeenCalled();
  expect(discard).toHaveBeenCalledOnce();
  expect(await offlineDb.mutationQueue.count()).toBe(1);
  expect((await offlineDb.familyFileUploads.toArray()).every((f) => f.state === 'registered')).toBe(true);
});
it('a publication failure preserves originals and inspection completes without resending', async () => {
  const c = await selected();
  publish.mockImplementationOnce(() => {
    throw Error('Publication failed');
  });
  await expect(c.w.retainedUploads.submit(c.id)).rejects.toThrow('Publication failed');
  expect((await expenseUploadSelectionState(offlineDb, importTrip, h.native)).pending).toHaveLength(1);
  expect(discard).toHaveBeenCalledOnce();
  expect((await c.w.retainedUploads.inspect(c.id)).status).toBe('committed');
  expect(c.sends).toHaveLength(1);
});
it('a failed closure transaction rolls back both file confirmation and financial archival', async () => {
  const c = await selected();
  vi.spyOn(offlineDb.syncMeta, 'put').mockRejectedValueOnce(Error('Archive disk failure'));
  await expect(c.w.retainedUploads.submit(c.id)).rejects.toThrow('Archive disk failure');
  expect((await domains())!.expense_fx_commands).toEqual([]);
  expect(await offlineDb.mutationQueue.count()).toBe(1);
  expect((await offlineDb.familyFileUploads.toArray()).every((f) => f.state === 'registered')).toBe(true);
  expect((await c.w.retainedUploads.inspect(c.id)).status).toBe('committed');
  expect(c.sends).toHaveLength(1);
});
it.each(['unregistered', 'purging', 'wrong path', 'stale revision', 'missing file'] as const)(
  'refuses %s Files evidence after a committed save',
  async (kind) => {
    const c = await selected();
    prepareCurrent.mockImplementation(async (current, _outcome, guard: PlannerReadGuard) => {
      const f = await c.currentFiles();
      if (kind === 'unregistered') f.lifecycle.files[0].state.object_registered = false;
      if (kind === 'purging') f.lifecycle.files[0].state.purge_started = true;
      if (kind === 'wrong path') f.active.files[0].context.state.storage_path = 'wrong/path';
      if (kind === 'stale revision') f.trip_revision--;
      if (kind === 'missing file') f.active.files.shift();
      guard.confirmExpenseUploadFiles(f, expenseFxReceipts(current));
      return { publish, complete, discard };
    });
    await expect(c.w.retainedUploads.submit(c.id)).rejects.toThrow();
    expect(publish).not.toHaveBeenCalled();
    expect(await offlineDb.mutationQueue.count()).toBe(1);
  }
);
it.each(['source', 'owner', 'database', 'native', 'qualification'] as const)(
  'stops %s drift during publication without closing receipts',
  async (kind) => {
    const c = await selected();
    prepareCurrent.mockImplementation(async () => {
      if (kind === 'source') sdk.source = 'https://other.invalid';
      if (kind === 'owner') h.end();
      if (kind === 'database') invalidateOfflineSession();
      if (kind === 'native') sdk.native = true;
      if (kind === 'qualification') vi.stubEnv('VITE_FAMILY_EXPENSE_FX_RECOVERY_QUALIFICATION', '');
      return { publish, complete, discard };
    });
    await expect(c.w.retainedUploads.submit(c.id)).rejects.toThrow();
    expect(publish).not.toHaveBeenCalled();
    expect(await offlineDb.mutationQueue.count()).toBe(1);
  }
);
it('offline and read-only attempts cannot send or confirm registered receipts', async () => {
  const c = await selected();
  setForcedOffline(true);
  await expect(c.w.retainedUploads.submit(c.id)).rejects.toThrow();
  _resetNetworkMode();
  const release = installReadOnlySession();
  try {
    await expect(c.w.retainedUploads.submit(c.id)).rejects.toThrow();
  } finally {
    release();
  }
  expect(c.sends).toEqual([]);
  expect(await offlineDb.mutationQueue.count()).toBe(1);
});
it('cancellation of an unknown predecessor completes without a financial save after cold reopening', async () => {
  const c = await selected();
  await deleteCurrentUserDb();
  await reopenForUser(h.owner.native_user);
  h.setScope({ ...h.scope, session_id: crypto.randomUUID() });
  const fresh = await raw();
  expect((await fresh.retainedUploads.cancel(c.id)).status).toBe('cancelled');
  expect(c.sends).toEqual([]);
  expect((await domains())!.expense_fx_commands[0].row.body).toEqual(c.original);
  expect((await expenseUploadSelectionState(offlineDb, importTrip, h.native)).pending).toEqual([]);
  expect((await offlineDb.familyFileUploads.toArray()).every((f) => f.state === 'confirmed')).toBe(true);
});
it.each(['committed', 'proposed', 'rejected', 'cancelled'] as const)(
  'inspection recovers a historical %s proposal result without sending',
  async (status) => {
    const c = await selected('propose');
    c.setStatus(status);
    expect((await c.w.retainedUploads.inspect(c.id)).status).toBe(status);
    expect(c.sends).toEqual([]);
    expect((await domains())!.expense_fx_commands[0].state).toBe(status);
    expect((await expenseUploadSelectionState(offlineDb, importTrip, h.native)).pending).toEqual([]);
  }
);
it('a pending proposal cancellation keeps receipts pending until a later terminal outcome', async () => {
  const c = await selected('propose');
  await c.w.retainedUploads.submit(c.id);
  await expect(c.w.retainedUploads.cancel(c.id)).rejects.toMatchObject({ code: 'expense_fx_cancellation_pending' });
  expect((await domains())!.expense_fx_commands[0].state).toBe('pending');
  expect((await expenseUploadSelectionState(offlineDb, importTrip, h.native)).pending).toHaveLength(1);
  c.setStatus('cancelled');
  expect((await c.w.retainedUploads.inspect(c.id)).status).toBe('cancelled');
  expect(c.sends).toHaveLength(1);
  expect((await expenseUploadSelectionState(offlineDb, importTrip, h.native)).pending).toEqual([]);
});
it.each(['commands', 'authority', 'desired', 'rate'] as const)(
  'changed %s before financial dispatch cannot replace the retained original',
  async (kind) => {
    const c = await selected(),
      base = h.fxContext.getMockImplementation()!;
    h.fxContext.mockImplementation(async (q) => {
      const a = await base(q);
      if (kind === 'commands') a.admission.commands = false;
      if (kind === 'authority') a.payload.money.authority.direct = false;
      if (kind === 'desired') a.payload.desired.name = 'Changed';
      if (kind === 'rate' && a.payload.selection.mode === 'replace') a.payload.selection.rate = '9';
      return a;
    });
    await expect(c.w.retainedUploads.submit(c.id)).rejects.toThrow();
    expect(c.sends).toEqual([]);
    expect((await offlineDb.mutationQueue.get(c.id))?.body).toEqual(c.original);
    expect((await offlineDb.familyFileUploads.toArray()).every((f) => f.state === 'registered')).toBe(true);
  }
);
it('another pending financial original blocks dispatch without deleting either request', async () => {
  const c = await selected(),
    row = (await offlineDb.mutationQueue.get(c.id))!,
    other = structuredClone(row);
  other.id = crypto.randomUUID();
  (other.body as ExpenseFxOriginal).command.operation_id = other.id;
  await offlineDb.mutationQueue.put(other);
  await expect(c.w.retainedUploads.submit(c.id)).rejects.toThrow();
  expect(c.sends).toEqual([]);
  expect(await offlineDb.mutationQueue.count()).toBe(2);
});
it('a pending import blocks dispatch and preserves every original', async () => {
  const c = await selected();
  await offlineDb.importFiles.put({
    jobId: 'pending-import',
    fileName: 'original',
    blob: new Blob(['import']),
    createdAt: 1,
  });
  await expect(c.w.retainedUploads.submit(c.id)).rejects.toThrow();
  expect(c.sends).toEqual([]);
  expect(await offlineDb.mutationQueue.count()).toBe(1);
});
it.each(['parent', 'descriptor', 'bytes'] as const)(
  'late %s mutation cannot close the financial original or confirm uploads',
  async (kind) => {
    const c = await selected(),
      base = prepareCurrent.getMockImplementation()!;
    prepareCurrent.mockImplementation(async (...args) => {
      const p = await base(...args);
      if (kind === 'parent') {
        const row = (await offlineDb.familyExpenseUploads.get(c.id))!;
        row.original.desired.name = 'Changed';
        await offlineDb.familyExpenseUploads.put(row);
      } else {
        const file = (await offlineDb.familyFileUploads.get(c.bound.files[0].id))!;
        if (kind === 'descriptor') file.result!.storagePath = 'wrong/path';
        else file.original = { ...file.original, blob: new Blob(['%PDF-bad'], { type: file.original.mimeType }) };
        await offlineDb.familyFileUploads.put(file);
      }
      return p;
    });
    await expect(c.w.retainedUploads.submit(c.id)).rejects.toThrow();
    expect(c.sends).toHaveLength(1);
    expect(await offlineDb.mutationQueue.count()).toBe(1);
    expect((await offlineDb.familyFileUploads.toArray()).every((f) => f.state === 'registered')).toBe(true);
    expect(discard).toHaveBeenCalledOnce();
  }
);
it('a terminal FX proof alone cannot settle a parent with an unconfirmed receipt', async () => {
  const c = await selected();
  await c.w.retainedUploads.submit(c.id);
  const f = (await offlineDb.familyFileUploads.get(c.bound.files[0].id))!;
  await offlineDb.familyFileUploads.put({ ...f, state: 'registered' });
  expect((await expenseUploadSelectionState(offlineDb, importTrip, h.native)).pending).toHaveLength(1);
  expect((await c.w.retainedUploads.inspect(c.id)).status).toBe('committed');
  expect(c.sends).toHaveLength(1);
  expect((await expenseUploadSelectionState(offlineDb, importTrip, h.native)).pending).toEqual([]);
});
it('a corrupt financial journal digest cannot settle or rebuild an FX selection', async () => {
  const c = await selected();
  await c.w.retainedUploads.submit(c.id);
  const meta = (await offlineDb.syncMeta.get(KEY))!;
  const domain = (meta as any).familyBookingCreationArchive.expense_fx_commands;
  expect(domain).toHaveLength(1);
  domain[0].row_sha256 = 'f'.repeat(64);
  await offlineDb.syncMeta.put(meta);
  await expect(expenseUploadSelectionState(offlineDb, importTrip, h.native)).rejects.toThrow();
  await expect(c.w.retainedUploads.inspect(c.id)).rejects.toThrow();
  expect(c.sends).toHaveLength(1);
});

it.each(['direct', 'propose'] as const)(
  'the actual selected planner form retains and completes a %s FX receipt save',
  async (publication) => {
    activateFamilyFrontend();
    let invalidated = false;
    const echo = vi.fn(() => {
      invalidated = true;
    });
    const c = await selected(publication, true, true),
      beforeRetain = vi.fn(async () => {
        if (invalidated) throw Error('Receipt echo invalidated the original planner publication');
      }),
      hold = vi.fn();
    h.setCut(async (hop) => {
      if (hop === 'finalize') afterPlannerSave(importTrip, echo);
    });
    const opening = { trip: importTrip, layer: 'published', ids: h.repo.knownViews()!.ids };
    const boundary = { get: () => opening, getProblem: () => null };
    const reads = {
      beginExpenseCommand: () => ({
        beforeRetain,
        hold,
        prepareCurrent: (current: unknown, guard: PlannerReadGuard) => prepareCurrent(current, null, guard),
      }),
    };
    vi.stubEnv('VITE_FAMILY_RECEIPT_RECOVERY_QUALIFICATION', 'local-original-v1');
    const port = createPlannerExpenseWorkspacePort(h.repo, {
      qualified: true,
      receiptCommands: true,
      expenseBundles: true,
      expenseFx: true,
      source: () => sdk.source,
      disposed: () => !h.live,
      boundary: () => boundary as never,
      reads: () => reads as never,
    });
    const a = h.input(),
      saved = vi.fn();
    const controller = {
      owner: { repository: h.repo, expenseWorkspace: port },
      publication: opening,
    } as unknown as FamilyPlannerController;
    const people = [...new Set([...a.desired.payers, ...a.desired.shares].map((p) => p.person_id))].map((id) => ({
      id,
      name: 'Family member',
    }));
    render(
      createElement(
        FamilyPlannerControllerContext.Provider,
        { value: controller },
        createElement(FamilyFxExpenseForm, {
          tripId: h.native,
          expenseId: a.query.expense_id,
          initial: a.desired,
          initialFiles: a.files,
          publication,
          people,
          currencies: [
            { code: 'EUR', minorUnit: 2 },
            { code: 'USD', minorUnit: 2 },
          ],
          targetCurrency: { code: 'USD', minorUnit: 2 },
          onSaved: saved,
          onClose: vi.fn(),
        })
      )
    );
    const button = screen.getByRole('button', { name: publication === 'direct' ? 'Save expense' : 'Propose expense' });
    expect(button).toBeEnabled();
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(() =>
      expect(saved).toHaveBeenCalledExactlyOnceWith(publication === 'direct' ? 'committed' : 'proposed')
    );
    expect(c.sends).toHaveLength(1);
    expect(hold).not.toHaveBeenCalled();
    expect(beforeRetain).toHaveBeenCalledTimes(2);
    const row = (await domains())!.expense_fx_commands[0];
    expect(row.id).toBe(c.id);
    expect((row.row.body as ExpenseFxOriginal).command.context.selection).toEqual(a.fx_selection);
    expect(await offlineDb.mutationQueue.count()).toBe(0);
    expect((await offlineDb.familyFileUploads.toArray()).every((f) => f.state === 'confirmed')).toBe(true);
    expect(complete).toHaveBeenCalledOnce();
    await waitFor(() => expect(echo).toHaveBeenCalledOnce());
    cleanup();
    port.reset();
  }
);
