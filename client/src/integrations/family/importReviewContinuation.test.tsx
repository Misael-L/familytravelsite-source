import { createElement } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { importOwner, importTrip } from '../../../tests/helpers/familyImport';
import { importNativeEditorFixture, type ImportNativeEditorFixture } from '../../../tests/helpers/importNativeEditor';
import { cleanup, fireEvent, render, screen } from '../../../tests/helpers/render';
import { installTestLocks } from '../../../tests/helpers/webLocks';
import { currentOfflineDatabase, invalidateOfflineSession, offlineDb, reopenForUser } from '../../db/offlineDb';
import { _resetNetworkMode, setForcedOffline } from '../../sync/networkMode';
import { prepareOriginalWorkExport } from '../../sync/originalWorkExport';
import { openFamilyImportStore } from './bookingImportRetention';
import { importSourceFields } from './bookingImportSourceReview';
import { FamilyImportReviewWorkspace } from './FamilyImportReviewWorkspace';
import { nativeImportConfirmationTargets, type NativeImportChoices } from './importNativeConfirmation';
import type { ImportNativeDraft } from './importNativeDraftContract';
import type { ImportNativeEditingSession, ImportNativeEditorSession } from './importNativeEditorPort';

const boundary = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('./legacy/data/supabase/client', () => ({ getSupabaseBrowserClient: () => boundary }));
vi.mock('@family/backend/supabase/client', () => ({ getSupabaseBrowserClient: () => boundary }));
vi.mock('./legacy/data/supabase/env', () => ({ getSupabaseUrl: () => 'http://127.0.0.1:55331' }));
vi.mock('@family/backend/supabase/stayRpc', async (original) => ({
  ...(await original<typeof import('@family/backend/supabase/stayRpc')>()),
  stayAuthIdentity: () => f.auth(),
}));
let f: ImportNativeEditorFixture;
beforeEach(async () => {
  _resetNetworkMode();
  setForcedOffline(false);
  installTestLocks();
  f = await importNativeEditorFixture();
  boundary.rpc.mockImplementation((name, args) => f.rpc(name, args));
  await f.boot();
});
afterEach(async () => {
  cleanup();
  await f.close();
  vi.restoreAllMocks();
  _resetNetworkMode();
});
const editing = (s: ImportNativeEditorSession): ImportNativeEditingSession => {
  if (s.kind !== 'editor') throw Error('Expected editor');
  return s;
};
const recovering = (s: ImportNativeEditorSession) => {
  if (s.kind !== 'recovery') throw Error('Expected recovery');
  return s;
};
function choices(d: ImportNativeDraft): NativeImportChoices {
  const targets = nativeImportConfirmationTargets(d.payload);
  return {
    details_confirmed: true,
    followups_confirmed: true,
    fields: d.projection.fields.map((f) => {
      const inactive = f.targets.some((p) => {
        const t = targets.find((x) => x.path === p);
        return t && !t.active && t.value !== null && t.value !== '';
      });
      return {
        path: f.path,
        action: f.targets.length && !inactive ? 'verified' : 'source_only',
        targets: inactive ? [] : f.targets,
        note: f.targets.length && !inactive ? '' : 'Source only.',
      };
    }),
    issues: d.projection.issues.map((i) => ({ ...i, note: 'Reviewed source check.' })),
  };
}
async function cancelled(kind: 'ordinary' | 'hotel' | 'transport' = 'ordinary') {
  const { ref } = await f.review(kind),
    s = editing(await f.editor.open({ tripId: importTrip, reference: ref }));
  f.s.failOutcome = true;
  await expect(s.save(s.initial.revision, choices(s.initial))).rejects.toThrow('Outcome unavailable');
  s.close();
  f.s.failOutcome = false;
  const r = recovering(await f.editor.open({ tripId: importTrip, reference: ref }));
  expect((await r.recovery.cancel()).status).toBe('cancelled');
  return { ref, r, store: await openFamilyImportStore(f.repo, importTrip) };
}
async function checkNewSource(job: string, item: string) {
  const store = await openFamilyImportStore(f.repo, importTrip),
    row = required((await store.read(job)).items.find((i) => i.id === item));
  await store.reviewSource(
    job,
    item,
    row.revision,
    importSourceFields(row.original).map((x) => ({ path: x.path, decision: 'use', note: '' })),
    required(row.followups)
  );
  return { jobId: job, itemId: item, revision: row.revision + 1 };
}
it.each(['ordinary', 'hotel', 'transport'] as const)(
  '%s re-review preserves the exact earlier draft and shared documents without a save',
  async (kind) => {
    const { ref, store } = await f.review(kind),
      s = editing(await f.editor.open({ tripId: importTrip, reference: ref })),
      p = structuredClone(s.initial.payload);
    if (p.kind === 'transport' || p.kind === 'transport_proposal') p.document.header.notes = 'Earlier native edits';
    else p.header.notes = 'Earlier native edits';
    await s.keep(s.initial.revision, p);
    const before = await store.read(ref.jobId),
      next = await store.continuation.rereview(ref);
    expect(next.snapshot.items[0]).toEqual(before.items[0]);
    expect(next.snapshot.documents).toEqual(before.documents);
    expect(next.snapshot.job).toMatchObject({
      format: 'family.import-review.v4',
      itemCount: 2,
      draftItemIds: [ref.itemId],
      boundItemIds: [],
    });
    expect(next.snapshot.items[1]).toMatchObject({ revision: 0, decision: 'unreviewed' });
    expect(next.snapshot.items[1].sourceReview).toBeUndefined();
    expect(next.snapshot.items[1].nativeDraft).toBeUndefined();
    await expect(s.keep(s.initial.revision + 1, p)).rejects.toThrow('earlier');
    await expect(s.save(s.initial.revision + 1, choices(s.initial))).rejects.toThrow('earlier');
    await expect(f.editor.open({ tripId: importTrip, reference: ref })).rejects.toThrow('earlier');
    const newRef = await checkNewSource(next.reference.jobId, next.reference.itemId),
      newer = editing(await f.editor.open({ tripId: importTrip, reference: newRef }));
    expect(newer.initial.item_id).toBe(next.reference.itemId);
    expect(
      newer.initial.payload.kind === 'transport' || newer.initial.payload.kind === 'transport_proposal'
        ? newer.initial.payload.document.header.notes
        : newer.initial.payload.header.notes
    ).not.toBe('Earlier native edits');
    expect(await offlineDb.familyImportDocuments.count()).toBe(1);
    expect(await offlineDb.mutationQueue.count()).toBe(0);
    s.close();
    newer.close();
  }
);
it('competing re-reviews create one successor while the original stays unchanged', async () => {
  const { ref, store } = await f.review(),
    before = (await store.read(ref.jobId)).items[0];
  const results = await Promise.allSettled([store.continuation.rereview(ref), store.continuation.rereview(ref)]);
  expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  expect((await store.read(ref.jobId)).items[0]).toEqual(before);
  expect(await offlineDb.familyImportItems.count()).toBe(2);
  await expect(store.reviewSource(ref.jobId, ref.itemId, ref.revision, [], required(before.followups))).rejects.toThrow(
    'earlier'
  );
});
it('a history-index write failure rolls back the child and the job together', async () => {
  const { ref, store } = await f.review(),
    before = await store.read(ref.jobId);
  const fail = vi.spyOn(offlineDb.familyImportJobs, 'update').mockRejectedValueOnce(Error('Storage full'));
  await expect(store.continuation.rereview(ref)).rejects.toThrow('Storage full');
  fail.mockRestore();
  expect(await store.read(ref.jobId)).toEqual(before);
});
it.each(['dangling', 'duplicate', 'backward', 'revision', 'missing', 'downgrade', 'missing nullable field'] as const)(
  'refuses %s history without removing older work',
  async (kind) => {
    const { ref, store } = await f.review(),
      next = await store.continuation.rereview(ref),
      job = structuredClone(next.snapshot.job),
      links = required(job.continuations);
    if (kind === 'dangling') links[0].child_item_id = crypto.randomUUID();
    if (kind === 'duplicate') links.push(links[0]);
    if (kind === 'backward')
      [links[0].child_item_id, links[0].parent_item_id] = [links[0].parent_item_id, links[0].child_item_id];
    if (kind === 'revision') links[0].parent_revision++;
    if (kind === 'missing') job.continuations = [];
    if (kind === 'downgrade') job.format = 'family.import-review.v3';
    if (kind === 'missing nullable field') delete (links[0] as Partial<(typeof links)[0]>).parent_draft_revision;
    await offlineDb.familyImportJobs.put(job);
    await expect(store.read(ref.jobId)).rejects.toThrow();
    expect(await offlineDb.familyImportItems.count()).toBe(2);
  }
);
it.each(['ordinary', 'hotel', 'transport'] as const)(
  '%s cancellation permits a confirmed separate attempt with new identities',
  async (kind) => {
    const { ref, r, store } = await cancelled(kind),
      before = await store.read(ref.jobId),
      oldOriginal = r.original;
    const calls = f.s.calls.length,
      next = await r.startAgain();
    expect(f.s.calls.slice(calls).some((x) => x.includes('outcome'))).toBe(true);
    expect((await store.read(ref.jobId)).items[0]).toEqual(before.items[0]);
    await expect(r.startAgain()).rejects.toThrow('earlier');
    const nextRef = await checkNewSource(next.jobId, next.itemId),
      newer = editing(await f.editor.open({ tripId: importTrip, reference: nextRef }));
    await newer.save(newer.initial.revision, choices(newer.initial));
    const snap = await store.read(ref.jobId),
      fresh = snap.items[1].save as { original: typeof oldOriginal };
    expect(fresh.original.id).not.toBe(oldOriginal.id);
    const reservation = (row: typeof oldOriginal) => {
      const c = (row.body as { command: { reservation_id?: string; document?: { reservation_id: string } } }).command;
      return c.reservation_id ?? c.document?.reservation_id;
    };
    expect(reservation(fresh.original)).not.toBe(reservation(oldOriginal));
    expect(snap.items[0]).toEqual(before.items[0]);
    expect(snap.job.boundItemIds).toHaveLength(2);
    expect(
      (await recovering(await f.editor.open({ tripId: importTrip, reference: ref })).recovery.check()).status
    ).toBe('cancelled');
    newer.close();
    r.close();
  }
);
it.each(['ordinary', 'hotel'] as const)(
  '%s rejected proposals keep their original proof before another attempt',
  async (kind) => {
    f.s.direct = false;
    const { ref, store } = await f.review(kind),
      s = editing(await f.editor.open({ tripId: importTrip, reference: ref }));
    expect((await s.save(s.initial.revision, choices(s.initial))).status).toBe('proposed');
    s.close();
    const r = recovering(await f.editor.open({ tripId: importTrip, reference: ref }));
    f.statuses.set(r.original.id, 'rejected');
    const next = await r.startAgain(),
      snap = await store.read(ref.jobId);
    expect(required(snap.job.continuations)[0].terminal).toEqual({ status: 'rejected', operation_id: r.original.id });
    expect(next.itemId).not.toBe(ref.itemId);
    expect(snap.items[0].save).toBeDefined();
    r.close();
  }
);
it.each(['unknown', 'proposed', 'committed'] as const)('%s outcomes never permit another attempt', async (status) => {
  f.s.direct = status !== 'proposed';
  const { ref, store } = await f.review(),
    s = editing(await f.editor.open({ tripId: importTrip, reference: ref }));
  if (status === 'unknown') f.s.failOutcome = true;
  try {
    await s.save(s.initial.revision, choices(s.initial));
  } catch {
    if (status !== 'unknown') throw Error('Unexpected save failure');
  }
  f.s.failOutcome = false;
  s.close();
  const r = recovering(await f.editor.open({ tripId: importTrip, reference: ref }));
  await expect(r.startAgain()).rejects.toThrow('Only a confirmed');
  await expect(store.continuation.afterOriginal(ref, 'cancelled')).rejects.toThrow();
  expect(await offlineDb.familyImportItems.count()).toBe(1);
  r.close();
});
it('an unavailable fresh outcome cannot reuse an earlier cancellation check', async () => {
  const { ref, r, store } = await cancelled(),
    before = await store.read(ref.jobId);
  f.s.failOutcome = true;
  await expect(r.startAgain()).rejects.toThrow('Outcome unavailable');
  expect(await store.read(ref.jobId)).toEqual(before);
  r.close();
});
it('cold reopen preserves the whole chain and keeps the earlier editor unavailable', async () => {
  const { ref, store } = await f.review(),
    next = await store.continuation.rereview(ref);
  currentOfflineDatabase().close();
  await reopenForUser(importOwner.native_user);
  expect(await (await openFamilyImportStore(f.repo, importTrip)).read(ref.jobId)).toEqual(next.snapshot);
  await expect(f.editor.open({ tripId: importTrip, reference: ref })).rejects.toThrow('earlier');
});
it('ending the private session refuses a continuation without altering earlier work', async () => {
  const { ref, store } = await f.review();
  invalidateOfflineSession();
  await expect(store.continuation.rereview(ref)).rejects.toThrow();
  expect(await offlineDb.familyImportItems.count()).toBe(1);
});
it('renders explicit re-review, unchecked new choices and preserved earlier native notes', async () => {
  const { ref } = await f.review(),
    s = editing(await f.editor.open({ tripId: importTrip, reference: ref })),
    p = structuredClone(s.initial.payload);
  if (p.kind !== 'ordinary') throw Error('Expected ordinary');
  p.header.notes = 'Earlier family discussion';
  await s.keep(s.initial.revision, p);
  s.close();
  render(createElement(FamilyImportReviewWorkspace, { source: f.source, editor: f.editor, tripId: importTrip }));
  fireEvent.click(await screen.findByRole('button', { name: /Open import ·/ }));
  fireEvent.click(await screen.findByRole('button', { name: /Imported source booking/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Review source again…' }));
  expect(screen.getByRole('button', { name: 'Create separate review entry' })).toBeDisabled();
  fireEvent.click(
    screen.getByRole('checkbox', {
      name: 'I want a separate review entry and understand earlier work stays read only.',
    })
  );
  fireEvent.click(screen.getByRole('button', { name: 'Create separate review entry' }));
  await screen.findByText('Earlier work kept. Check every source choice in this separate entry.');
  expect(screen.getByLabelText('Decision · Title')).toHaveValue('');
  expect(screen.getByLabelText('Decision · Title')).toBeEnabled();
  expect(screen.getByRole('button', { name: 'Open native booking details' })).toBeDisabled();
  fireEvent.click(screen.getByText('Earlier kept work · entry 1'));
  expect(screen.getByText('Earlier family discussion')).toBeVisible();
});

function required<T>(v: T | null | undefined): T {
  if (v == null) throw Error('Missing fixture value');
  return v;
}
it('a failed child insert leaves no successor or changed job index', async () => {
  const { ref, store } = await f.review(),
    before = await store.read(ref.jobId);
  const fail = vi.spyOn(offlineDb.familyImportItems, 'add').mockRejectedValueOnce(Error('Storage full'));
  await expect(store.continuation.rereview(ref)).rejects.toThrow('Storage full');
  fail.mockRestore();
  expect(await store.read(ref.jobId)).toEqual(before);
});
it('removing the history index and downgrading the job still refuses the child marker', async () => {
  const { ref, store } = await f.review(),
    first = editing(await f.editor.open({ tripId: importTrip, reference: ref }));
  first.close();
  const next = await store.continuation.rereview(ref),
    job = structuredClone(next.snapshot.job);
  job.format = 'family.import-review.v3';
  delete job.continuations;
  await offlineDb.familyImportJobs.put(job);
  await expect(store.read(ref.jobId)).rejects.toThrow('history');
  expect(await offlineDb.familyImportItems.count()).toBe(2);
});
it('a cancellation proof changed to an unconfirmed result cannot open another attempt', async () => {
  const { ref, store, r } = await cancelled(),
    meta = await offlineDb.syncMeta.get(-4);
  const archive = (
    meta as unknown as { familyBookingCreationArchive: { booking_units: Array<{ proof: { status: string } }> } }
  ).familyBookingCreationArchive;
  archive.booking_units[0].proof.status = 'unknown';
  await offlineDb.syncMeta.put(required(meta));
  await expect(store.continuation.afterOriginal(ref, 'cancelled')).rejects.toThrow();
  expect(await offlineDb.familyImportItems.count()).toBe(1);
  r.close();
});
it('ending the private session while the fresh outcome is returning prevents a successor', async () => {
  const { r } = await cancelled();
  f.s.beforeReply = async (name) => {
    if (name.includes('outcome')) invalidateOfflineSession();
  };
  await expect(r.startAgain()).rejects.toThrow();
  expect(await offlineDb.familyImportItems.count()).toBe(1);
  r.close();
});
it('a later sign-in checks the cancelled original and saves only the fresh attempt', async () => {
  const { ref, r, store } = await cancelled();
  r.close();
  f.s.sid = crypto.randomUUID();
  const current = recovering(await f.editor.open({ tripId: importTrip, reference: ref })),
    next = await current.startAgain(),
    newRef = await checkNewSource(next.jobId, next.itemId),
    editor = editing(await f.editor.open({ tripId: importTrip, reference: newRef }));
  await editor.save(editor.initial.revision, choices(editor.initial));
  const row = (await store.read(ref.jobId)).items[1].save as {
    original: { body: { command: { scope: { session_id: string } } } };
  };
  expect(row.original.body.command.scope.session_id).toBe(f.s.sid);
  expect(f.s.calls.filter((n) => n.startsWith('save_family_'))).toHaveLength(1);
  editor.close();
  current.close();
});
it('lossless export retains both history entries and the original document without replay', async () => {
  const { ref, store } = await f.review();
  await store.continuation.rereview(ref);
  const output = await prepareOriginalWorkExport();
  try {
    const e = JSON.parse(await output.blob.text()),
      payload = JSON.parse(e.payload);
    expect(payload.automatic_replay).toBe(false);
    expect(e.payload).toContain('family.import-review.v4');
    expect(e.payload).toContain('previousItemId');
    expect(e.payload).toContain('continuations');
  } finally {
    output.dispose();
  }
});
it.each(['ordinary', 'hotel'] as const)(
  'renders %s proposal withdrawal and requires explicit confirmation before another source entry',
  async (kind) => {
    f.s.direct = false;
    const { ref } = await f.review(kind),
      editor = editing(await f.editor.open({ tripId: importTrip, reference: ref }));
    await editor.save(editor.initial.revision, choices(editor.initial));
    editor.close();
    render(createElement(FamilyImportReviewWorkspace, { source: f.source, editor: f.editor, tripId: importTrip }));
    fireEvent.click(await screen.findByRole('button', { name: /Open import ·/ }));
    fireEvent.click(await screen.findByRole('button', { name: /Imported source booking/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Check original save' }));
    await screen.findByText('Original save retained.');
    fireEvent.click(await screen.findByRole('button', { name: 'Check original save' }));
    await screen.findByText('The booking is awaiting Family review.');
    expect(screen.queryByRole('button', { name: 'Start another attempt…' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Withdraw booking proposal' }));
    await screen.findByText('The unconfirmed save is cancelled; its original work is kept.');
    fireEvent.click(screen.getByRole('button', { name: 'Start another attempt…' }));
    expect(screen.getByRole('button', { name: 'Create separate review entry' })).toBeDisabled();
    fireEvent.click(
      screen.getByRole('checkbox', {
        name: 'I want a separate review entry and understand earlier work stays read only.',
      })
    );
    fireEvent.click(screen.getByRole('button', { name: 'Create separate review entry' }));
    expect(await screen.findByLabelText('Decision · Title')).toHaveValue('');
    expect(screen.getByRole('button', { name: 'Open native booking details' })).toBeDisabled();
  }
);
