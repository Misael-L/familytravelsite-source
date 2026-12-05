import { createElement } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { importTrip } from '../../../tests/helpers/familyImport';
import { importNativeEditorFixture, type ImportNativeEditorFixture } from '../../../tests/helpers/importNativeEditor';
import { cleanup, fireEvent, render, screen } from '../../../tests/helpers/render';
import { installTestLocks } from '../../../tests/helpers/webLocks';
import { offlineDb } from '../../db/offlineDb';
import { useTripStore } from '../../store/tripStore';
import { _resetNetworkMode } from '../../sync/networkMode';
import { captureWriteSession } from '../../sync/writeSession';
import { bookingUnitArchiveSnapshot, parseBookingUnitRow } from './bookingUnitQueue';
import { FamilyImportNativeEditor } from './FamilyImportNativeEditor';
import { nativeImportCommandParts } from './importNativeCommand';
import { makeNativeImportConfirmation, type NativeImportChoices } from './importNativeConfirmation';
import { nativeDraftRecord, type ImportNativeDraft } from './importNativeDraftContract';
import { createImportNativeEditorPort } from './importNativeEditorPort';
import { checkedNativeImportBinding, createNativeImportWriter } from './importNativeSaveBinding';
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
  installTestLocks();
  f = await importNativeEditorFixture({ transportProposals: true });
  boundary.rpc.mockImplementation((name, args) => f.rpc(name, args));
  await f.boot();
});
afterEach(async () => {
  cleanup();
  await f.close();
  vi.restoreAllMocks();
  _resetNetworkMode();
});
function choices(d: ImportNativeDraft): NativeImportChoices {
  return {
    details_confirmed: true,
    followups_confirmed: true,
    fields: d.projection.fields.map((x) => ({
      path: x.path,
      action: x.targets.length ? 'verified' : 'source_only',
      targets: x.targets,
      note: x.targets.length ? '' : 'Retained source only.',
    })),
    issues: d.projection.issues.map((q) => ({ ...q, note: 'Reviewed explicitly.' })),
  };
}
const editor = (s: Awaited<ReturnType<typeof f.editor.open>>) => {
  if (s.kind !== 'editor') throw new Error('Expected editor');
  return s;
};
async function opening() {
  const r = await f.review('transport_proposal');
  const s = editor(await f.editor.open({ tripId: importTrip, reference: r.ref }));
  return { ...r, s };
}
it.each(['direct', 'propose'] as const)(
  'retains complete %s import with explicit people and publication before dispatch',
  async (publication) => {
    const { store, ref, s } = await opening();
    expect(s.initial.format).toBe('family.import-native-draft.v2');
    const p = structuredClone(s.initial.payload);
    if (p.kind !== 'transport_proposal') throw new Error('Wrong domain');
    p.publication = publication;
    p.travelers = [s.people[0].person_id];
    const kept = await s.keep(s.initial.revision, p);
    const result = await s.save(kept.revision, choices(kept));
    expect(result.status).toBe(publication === 'direct' ? 'committed' : 'proposed');
    const snap = await store.read(ref.jobId),
      item = snap.items.find((i) => i.id === ref.itemId),
      binding = await checkedNativeImportBinding(f.repo, snap, item, f.native);
    expect(binding.format).toBe('family.import-native-save.v2');
    expect(binding.original.schemaVersion).toBe(21);
    const original = parseBookingUnitRow(binding.original);
    expect(original).toHaveProperty('command.publication', publication);
    expect(original).toHaveProperty('command.travelers', p.travelers);
    expect(f.s.calls.filter((n) => n === 'save_family_booking_unit_v7')).toHaveLength(1);
    expect(useTripStore.getState().reservations).toHaveLength(publication === 'direct' ? 1 : 0);
  }
);
it('keeps a draft identity across close, re-open and explicit revalidation without allocating another booking', async () => {
  const { ref, s } = await opening(),
    p = structuredClone(s.initial.payload);
  if (p.kind !== 'transport_proposal') throw new Error('Wrong domain');
  p.document.header.notes = 'Kept transport planning notes';
  const kept = await s.keep(s.initial.revision, p);
  s.close();
  const again = editor(await f.editor.open({ tripId: importTrip, reference: ref }));
  expect(again.initial.payload).toEqual(kept.payload);
  expect(again.context.context.reservation_id).toBe(p.document.reservation_id);
  expect(again.contextMatches).toBe(true);
  expect(f.originals.size).toBe(0);
});
it('checks a lost reply through its exact cold binding without resubmission', async () => {
  const { store, ref, s } = await opening();
  f.s.loseSave = true;
  await expect(s.save(s.initial.revision, choices(s.initial))).rejects.toThrow();
  const before = await store.read(ref.jobId);
  s.close();
  const recovery = await f.editor.open({ tripId: importTrip, reference: ref });
  if (recovery.kind !== 'recovery') throw new Error('Expected recovery');
  expect((await recovery.recovery.retry()).status).toBe('committed');
  expect((await store.read(ref.jobId)).items[0].save).toEqual(before.items[0].save);
  expect(f.originals.size).toBe(1);
  expect(f.s.calls.filter((n) => n === 'save_family_booking_unit_v7')).toHaveLength(1);
});
it('withdraws a proposed import then continues explicitly without editing the parent original', async () => {
  f.s.direct = false;
  const { store, ref, s } = await opening();
  await s.save(s.initial.revision, choices(s.initial));
  const before = (await store.read(ref.jobId)).items[0];
  s.close();
  const r = await f.editor.open({ tripId: importTrip, reference: ref });
  if (r.kind !== 'recovery') throw new Error('Expected recovery');
  expect((await r.recovery.cancel()).status).toBe('cancelled');
  const next = await r.startAgain();
  expect(next.itemId).not.toBe(ref.itemId);
  expect((await store.read(ref.jobId)).items.find((i) => i.id === ref.itemId)).toEqual(before);
  expect((await bookingUnitArchiveSnapshot(captureWriteSession())).entries[0].proof).toHaveProperty(
    'status',
    'cancelled'
  );
});
it('refuses an unconfirmed payload, changed draft and unsupported companions before dispatch', async () => {
  const { store, ref, s } = await opening();
  const bad = choices(s.initial);
  bad.fields = [];
  await expect(s.save(s.initial.revision, bad)).rejects.toThrow();
  expect(await offlineDb.mutationQueue.count()).toBe(0);
  expect(f.originals.size).toBe(0);
  const p = structuredClone(s.initial.payload);
  if (p.kind !== 'transport_proposal') throw new Error('Wrong domain');
  p.travelers = [crypto.randomUUID()];
  await expect(s.keep(s.initial.revision, p)).rejects.toThrow(/traveler/);
  await offlineDb.familyImportItems.update(ref.itemId, {
    followups: { attachDocumentIds: [], createStay: false, createExpense: true },
  });
  await expect(s.save(s.initial.revision, choices(s.initial))).rejects.toThrow(/follow-up/);
  expect(f.originals.size).toBe(0);
  expect((await store.read(ref.jobId)).items[0].save).toBeUndefined();
});
it('shows explicit publication and named people in the shared import editor', async () => {
  const { ref } = await f.review('transport_proposal');
  render(
    createElement(FamilyImportNativeEditor, { port: f.editor, tripId: importTrip, reference: ref, onClose: vi.fn() })
  );
  await screen.findByLabelText('Transport title');
  expect(screen.getByRole('radio', { name: 'Save directly' })).toBeChecked();
  fireEvent.click(screen.getByRole('radio', { name: 'Propose for Family review' }));
  fireEvent.click(screen.getByRole('checkbox', { name: 'Trip owner' }));
  fireEvent.click(screen.getByRole('button', { name: 'Keep booking details' }));
  await screen.findByText('Booking details kept. Confirm each source field before saving.');
  expect(screen.getByRole('radio', { name: 'Propose for Family review' })).toBeChecked();
  expect(screen.getByRole('checkbox', { name: 'Trip owner' })).toBeChecked();
  expect(f.originals.size).toBe(0);
});

it('requires explicit unbound draft revalidation on another sign-in and preserves its booking identity', async () => {
  const { ref, s } = await opening(),
    before = structuredClone(s.initial.payload);
  s.close();
  f.s.sid = crypto.randomUUID();
  const again = editor(await f.editor.open({ tripId: importTrip, reference: ref }));
  expect(again.contextMatches).toBe(false);
  await expect(again.save(again.initial.revision, choices(again.initial))).rejects.toThrow(/Revalidate/);
  const kept = await again.revalidate(again.initial.revision, before, []);
  expect(kept.payload).toEqual(before);
  expect((await again.save(kept.revision, choices(kept))).status).toBe('committed');
  expect([...f.originals.values()][0]).toHaveProperty('command.scope.session_id', f.s.sid);
});
it('refuses display, confirmation and bound-original tampering without replacing the parent', async () => {
  const { store, ref, s } = await opening();
  await s.save(s.initial.revision, choices(s.initial));
  const snap = await store.read(ref.jobId),
    item = snap.items[0],
    before = structuredClone(item.save);
  const changed = structuredClone(item) as typeof item & {
    save: { original: { body: { command: { publication: string } } } };
  };
  changed.save.original.body.command.publication = 'propose';
  await expect(checkedNativeImportBinding(f.repo, snap, changed, f.native)).rejects.toThrow();
  expect((await store.read(ref.jobId)).items[0].save).toEqual(before);
});

it('refuses a changed draft atomically after preparing confirmation but before retaining an original', async () => {
  const { store, ref, s } = await opening(),
    draft = s.initial,
    context = s.context,
    ticket = await makeNativeImportConfirmation(draft, choices(draft)),
    ids = (await f.repo.views()).ids,
    parts = nativeImportCommandParts(context, draft.payload, ids);
  const retain = await createNativeImportWriter(f.repo, importTrip, ref, { confirmation: () => ticket }).prepare(
    context.context,
    parts
  );
  if (context.kind !== 'transport_proposal' || draft.payload.kind !== 'transport_proposal')
    throw new Error('Wrong domain');
  const original = {
    format: 'family.booking-unit-intent.v7',
    source_url: f.s.source,
    command: {
      format: 'family.booking-unit.v7',
      operation_id: crypto.randomUUID(),
      action: 'create',
      reservation_id: draft.payload.document.reservation_id,
      scope: context.context.scope,
      observation: context.context.observation,
      ...(parts as object),
    },
  };
  const next = structuredClone(draft.payload);
  next.document.header.notes = 'Edited after confirmation';
  await s.keep(draft.revision, next);
  await expect(retain(captureWriteSession(), original, f.native)).rejects.toThrow(/changed after confirmation/);
  expect(await offlineDb.mutationQueue.count()).toBe(0);
  expect((await store.read(ref.jobId)).items[0].save).toBeUndefined();
});
it('keeps complete transport native admission closed by default', async () => {
  const { ref } = await f.review('transport_proposal'),
    candidate = createImportNativeEditorPort(f.repo, {
      qualified: true,
      transportProposals: true,
      source: () => f.s.source,
      disposed: () => false,
      auth: f.auth,
      refresh: async (trip) => {
        await f.cohort.refreshPlanner(trip);
      },
    });
  await expect(candidate.open({ tripId: importTrip, reference: ref })).rejects.toThrow(/not admitted/);
  candidate.reset();
  expect(f.originals.size).toBe(0);
});
it('reopens a kept v1 transport draft without converting it to the complete protocol', async () => {
  const { ref } = await f.review('transport'),
    legacy = createImportNativeEditorPort(f.repo, {
      qualified: true,
      source: () => f.s.source,
      disposed: () => false,
      auth: f.auth,
      refresh: async (trip) => {
        await f.cohort.refreshPlanner(trip);
      },
    }),
    before = editor(await legacy.open({ tripId: importTrip, reference: ref }));
  const original = structuredClone(before.initial);
  before.close();
  const after = editor(await f.editor.open({ tripId: importTrip, reference: ref }));
  expect(after.initial).toEqual(original);
  expect(after.initial.format).toBe('family.import-native-draft.v1');
  expect(after.initial.payload.kind).toBe('transport');
  legacy.reset();
  expect(f.originals.size).toBe(0);
});
it('binds the new draft representation to its version and never accepts it as v1', async () => {
  const { s } = await opening();
  expect(nativeDraftRecord.safeParse({ ...s.initial, format: 'family.import-native-draft.v1' }).success).toBe(false);
});
