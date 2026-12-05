import { StrictMode, createElement } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { importOwner, importTrip } from '../../../tests/helpers/familyImport';
import { importNativeEditorFixture, type ImportNativeEditorFixture } from '../../../tests/helpers/importNativeEditor';
import { cleanup, fireEvent, render, screen, within } from '../../../tests/helpers/render';
import { installTestLocks } from '../../../tests/helpers/webLocks';
import { currentOfflineDatabase, invalidateOfflineSession, offlineDb, reopenForUser } from '../../db/offlineDb';
import { useTripStore } from '../../store/tripStore';
import { _resetNetworkMode, setForcedOffline } from '../../sync/networkMode';
import { openFamilyImportStore } from './bookingImportRetention';
import { importSourceFields } from './bookingImportSourceReview';
import { FamilyImportNativeEditor } from './FamilyImportNativeEditor';
import { FamilyImportReviewWorkspace } from './FamilyImportReviewWorkspace';
import type { NativeImportChoices } from './importNativeConfirmation';
import { nativeImportConfirmationTargets } from './importNativeConfirmation';
import type { ImportNativeDraft } from './importNativeDraftContract';
import type { ImportNativeEditingSession } from './importNativeEditorPort';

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
function choices(d: ImportNativeDraft): NativeImportChoices {
  const targets = nativeImportConfirmationTargets(d.payload);
  return {
    details_confirmed: true,
    followups_confirmed: true,
    fields: d.projection.fields.map((field) => {
      const inactive = field.targets.some((path) => {
        const t = targets.find((t) => t.path === path);
        return t && !t.active && t.value !== null && t.value !== '';
      });
      return {
        path: field.path,
        action: field.targets.length && !inactive ? 'verified' : 'source_only',
        targets: inactive ? [] : field.targets,
        note: field.targets.length && !inactive ? '' : 'Keep only in the retained source.',
      };
    }),
    issues: d.projection.issues.map((i) => ({ ...i, note: 'Explicitly reviewed this source issue.' })),
  };
}
function editing(s: Awaited<ReturnType<typeof f.editor.open>>): ImportNativeEditingSession {
  if (s.kind !== 'editor') throw Error('Expected editing session');
  return s;
}
const saves = () => f.s.calls.filter((n) => n.startsWith('save_family_'));
it.each(['ordinary', 'hotel', 'transport'] as const)(
  'opens %s from a real v8 read, saves through its native writer and publishes a coherent Trip refresh',
  async (kind) => {
    const { ref } = await f.review(kind),
      s = editing(await f.editor.open({ tripId: importTrip, reference: ref }));
    expect(s.contextMatches).toBe(true);
    expect(s.people[0].display_name).toBe('Trip owner');
    const r = await s.save(s.initial.revision, choices(s.initial)).catch((e) => {
      throw f.s.refreshErrors[0] ?? e;
    });
    expect(r.status).toBe('committed');
    expect(saves()).toHaveLength(1);
    expect(useTripStore.getState().reservations).toHaveLength(1);
    expect(await offlineDb.mutationQueue.count()).toBe(0);
    s.close();
  }
);
it('renders shared details and retains incomplete edits across closing and cold reopen', async () => {
  const { ref } = await f.review();
  const close = vi.fn();
  const view = render(
    createElement(FamilyImportNativeEditor, { port: f.editor, tripId: importTrip, reference: ref, onClose: close })
  );
  await screen.findByLabelText('Booking title');
  fireEvent.change(screen.getByLabelText('Booking title'), { target: { value: 'Discussed booking' } });
  fireEvent.change(screen.getByLabelText('Booking notes'), { target: { value: 'Partial planning notes' } });
  fireEvent.click(screen.getByRole('button', { name: 'Keep booking details' }));
  await screen.findByText('Booking details kept. Confirm each source field before saving.');
  view.unmount();
  currentOfflineDatabase().close();
  await reopenForUser(importOwner.native_user);
  render(
    createElement(FamilyImportNativeEditor, { port: f.editor, tripId: importTrip, reference: ref, onClose: close })
  );
  expect(await screen.findByLabelText('Booking title')).toHaveValue('Discussed booking');
  expect(screen.getByLabelText('Booking notes')).toHaveValue('Partial planning notes');
  expect((await (await openFamilyImportStore(f.repo, importTrip)).read(ref.jobId)).items[0].save).toBeUndefined();
  expect(saves()).toHaveLength(0);
});
it('source screen opens the actual native editor and returning reloads the retained review', async () => {
  await f.review();
  render(createElement(FamilyImportReviewWorkspace, { source: f.source, editor: f.editor, tripId: importTrip }));
  fireEvent.click(await screen.findByRole('button', { name: /Open import ·/ }));
  fireEvent.click(await screen.findByRole('button', { name: /Imported source booking/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Open native booking details' }));
  await screen.findByLabelText('Booking title');
  fireEvent.click(screen.getByRole('button', { name: 'Back to source review' }));
  fireEvent.click(await screen.findByRole('button', { name: /Open import ·/ }));
  fireEvent.click(await screen.findByRole('button', { name: /Imported source booking/ }));
  expect(screen.getByRole('button', { name: 'Resume native booking details' })).toBeEnabled();
});
it('StrictMode closes superseded openings without discarding the retained draft', async () => {
  const { ref, store } = await f.review();
  const v = render(
    createElement(
      StrictMode,
      null,
      createElement(FamilyImportNativeEditor, { port: f.editor, tripId: importTrip, reference: ref, onClose: vi.fn() })
    )
  );
  await screen.findByLabelText('Booking title');
  v.unmount();
  expect((await store.read(ref.jobId)).items[0].nativeDraft).toBeDefined();
  expect(saves()).toHaveLength(0);
});
async function renderEditor(kind: Parameters<typeof f.review>[0] = 'ordinary', strict = false) {
  const r = await f.review(kind),
    node = createElement(FamilyImportNativeEditor, {
      port: f.editor,
      tripId: importTrip,
      reference: r.ref,
      onClose: vi.fn(),
    });
  render(strict ? createElement(StrictMode, null, node) : node);
  await screen.findByLabelText(kind === 'transport' ? 'Transport title' : 'Booking title');
  return r;
}
async function confirmRendered(r: Awaited<ReturnType<typeof f.review>>) {
  const item = (await r.store.read(r.ref.jobId)).items[0],
    draft = item.nativeDraft as ImportNativeDraft,
    selected = choices(draft),
    fields = importSourceFields(item.original);
  for (const c of selected.fields) {
    const f = fields.find((f) => f.path === c.path);
    if (!f) throw Error('Missing source field');
    const el = screen.getByLabelText('Final decision · ' + f.label);
    expect(el).toBeEnabled();
    fireEvent.change(el, { target: { value: c.action } });
    if (c.action !== 'verified')
      fireEvent.change(screen.getByLabelText('Final review note · ' + f.label), { target: { value: c.note } });
  }
  for (const [i, issue] of selected.issues.entries())
    fireEvent.change(screen.getByLabelText(`Resolution note · source check ${i + 1}`), {
      target: { value: issue.note },
    });
  fireEvent.click(
    screen.getByRole('checkbox', { name: 'I checked all kept booking details, dates, travelers and source decisions.' })
  );
  fireEvent.click(screen.getByRole('checkbox', { name: 'I checked the requested follow-ups and the complete save.' }));
  return draft;
}
it.each(['ordinary', 'hotel', 'transport'] as const)(
  'the rendered %s confirmation saves once and opens original recovery',
  async (kind) => {
    const r = await renderEditor(kind);
    fireEvent.click(screen.getByRole('button', { name: 'Keep booking details' }));
    await screen.findByText('Booking details kept. Confirm each source field before saving.');
    await confirmRendered(r);
    fireEvent.click(screen.getByRole('button', { name: 'Confirm and save complete booking' }));
    await screen.findByText('Booking saved; the Trip was refreshed.');
    expect(await screen.findByRole('button', { name: 'Check original save' })).toBeEnabled();
    expect(saves()).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Check original save' }));
    await screen.findByText('The booking is saved and the Trip is refreshed.');
    expect(saves()).toHaveLength(1);
  }
);
it('rendered source confirmation is cleared when further native fields change', async () => {
  const r = await renderEditor();
  await confirmRendered(r);
  expect(screen.getByRole('button', { name: 'Confirm and save complete booking' })).toBeEnabled();
  fireEvent.change(screen.getByLabelText('Booking notes'), { target: { value: 'Another choice' } });
  expect(screen.getByRole('button', { name: 'Confirm and save complete booking' })).toBeDisabled();
  expect(
    screen.getByRole('checkbox', { name: 'I checked all kept booking details, dates, travelers and source decisions.' })
  ).not.toBeChecked();
  expect(screen.getByText('There are edits to keep before confirmation.')).toBeVisible();
  expect(saves()).toHaveLength(0);
});
it('the StrictMode editor can keep changes after React remounts effects', async () => {
  const r = await renderEditor('ordinary', true);
  fireEvent.change(screen.getByLabelText('Booking notes'), { target: { value: 'StrictMode kept notes' } });
  fireEvent.click(screen.getByRole('button', { name: 'Keep booking details' }));
  await screen.findByText('Booking details kept. Confirm each source field before saving.');
  const item = (await r.store.read(r.ref.jobId)).items[0];
  expect((item.nativeDraft as ImportNativeDraft).revision).toBe(2);
  expect(saves()).toHaveLength(0);
});
it('keeps source corrections as notes and requires a concrete confirmed native replacement', async () => {
  const r = await renderEditor();
  fireEvent.change(screen.getByLabelText('Booking title'), { target: { value: 'Chosen new title' } });
  fireEvent.click(screen.getByRole('button', { name: 'Keep booking details' }));
  await screen.findByText('Booking details kept. Confirm each source field before saving.');
  await confirmRendered(r);
  const source = importSourceFields((await r.store.read(r.ref.jobId)).items[0].original).find(
    (f) => f.path === '["title"]'
  );
  if (!source) throw Error('Expected title');
  fireEvent.change(screen.getByLabelText('Final decision · ' + source.label), { target: { value: 'corrected' } });
  fireEvent.change(screen.getByLabelText('Final review note · ' + source.label), {
    target: { value: 'Family chose this title.' },
  });
  const group = screen.getByRole('group', { name: 'Booking fields chosen for ' + source.label });
  fireEvent.click(within(group).getByRole('checkbox', { name: 'Title: Chosen new title' }));
  fireEvent.click(
    screen.getByRole('checkbox', { name: 'I checked all kept booking details, dates, travelers and source decisions.' })
  );
  fireEvent.click(screen.getByRole('checkbox', { name: 'I checked the requested follow-ups and the complete save.' }));
  fireEvent.click(screen.getByRole('button', { name: 'Confirm and save complete booking' }));
  await screen.findByText('Booking saved; the Trip was refreshed.');
  expect(useTripStore.getState().reservations[0].title).toBe('Chosen new title');
});
it('a pending route replacement blocks keeping and final saving until explicitly resolved', async () => {
  await renderEditor('transport');
  fireEvent.click(screen.getByRole('button', { name: 'Add stop after 1' }));
  expect(screen.getByRole('group', { name: 'Confirm route change' })).toBeVisible();
  expect(screen.getByRole('button', { name: 'Keep booking details' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Confirm and save complete booking' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Keep current route' }));
  expect(screen.getByRole('button', { name: 'Keep booking details' })).toBeEnabled();
  expect(saves()).toHaveLength(0);
});
it.each(['ordinary', 'hotel', 'transport'] as const)(
  '%s lost reply reopens the original without a fresh creation context or duplicate save',
  async (kind) => {
    const { ref } = await f.review(kind),
      s = editing(await f.editor.open({ tripId: importTrip, reference: ref }));
    f.s.loseSave = true;
    await expect(s.save(s.initial.revision, choices(s.initial))).rejects.toThrow('lost');
    s.close();
    const count = f.s.calls.filter((n) => n.includes('_context')).length;
    const restored = await f.editor.open({ tripId: importTrip, reference: ref });
    if (restored.kind !== 'recovery') throw Error('Expected recovery');
    expect((await restored.recovery.check()).status).toBe('committed');
    expect(f.s.calls.filter((n) => n.includes('_context'))).toHaveLength(count);
    expect(saves()).toHaveLength(1);
    restored.close();
  }
);
it('a skipped or partial Trip refresh cannot be reported as complete success', async () => {
  const { ref } = await f.review(),
    s = editing(await f.editor.open({ tripId: importTrip, reference: ref }));
  f.s.skipRefresh = true;
  await expect(s.save(s.initial.revision, choices(s.initial))).rejects.toThrow('decision is confirmed');
  expect(await s.hasOriginal()).toBe(true);
  s.close();
  f.s.skipRefresh = false;
  const r = await f.editor.open({ tripId: importTrip, reference: ref });
  if (r.kind !== 'recovery') throw Error('Expected recovery');
  expect((await r.recovery.check()).status).toBe('committed');
  expect(saves()).toHaveLength(1);
  r.close();
});
it('an unavailable full read preserves the confirmed original and recovers its refresh', async () => {
  const { ref } = await f.review(),
    s = editing(await f.editor.open({ tripId: importTrip, reference: ref }));
  f.s.failRead = true;
  await expect(s.save(s.initial.revision, choices(s.initial))).rejects.toThrow('decision is confirmed');
  s.close();
  f.s.failRead = false;
  const r = await f.editor.open({ tripId: importTrip, reference: ref });
  if (r.kind !== 'recovery') throw Error('Expected recovery');
  expect((await r.recovery.check()).status).toBe('committed');
  expect(saves()).toHaveLength(1);
  r.close();
});
it('changed Trip observations between the full read and form opening refuse before allocating a draft', async () => {
  const { ref, store } = await f.review();
  f.s.beforeReply = async (name) => {
    if (name === 'get_family_complete_planner_view_v8') f.packet.complete.revision++;
  };
  await expect(f.editor.open({ tripId: importTrip, reference: ref })).rejects.toThrow('Trip changed');
  expect((await store.read(ref.jobId)).items[0].nativeDraft).toBeUndefined();
  expect(saves()).toHaveLength(0);
});
it('an active roster mismatch refuses unlabeled or stale traveler controls', async () => {
  const { ref } = await f.review();
  f.packet.complete.booking_roster.push({
    person_id: crypto.randomUUID(),
    display_name: 'New traveler',
    active: true,
    is_guest: true,
  });
  await expect(f.editor.open({ tripId: importTrip, reference: ref })).rejects.toThrow('Trip changed');
  expect(saves()).toHaveLength(0);
});
it('a previous sign-in draft stays retained until current choices are explicitly revalidated', async () => {
  const { ref } = await f.review(),
    first = editing(await f.editor.open({ tripId: importTrip, reference: ref })),
    before = first.initial;
  first.close();
  f.s.sid = crypto.randomUUID();
  const fresh = editing(await f.editor.open({ tripId: importTrip, reference: ref }));
  expect(fresh.contextMatches).toBe(false);
  expect(fresh.initial).toEqual(before);
  await expect(fresh.keep(before.revision, before.payload)).rejects.toThrow('explicitly revalidate');
  const d = await fresh.revalidate(before.revision, before.payload, []);
  expect(d.payload).toEqual(before.payload);
  expect(d.revision).toBe(2);
  fresh.close();
});
it('rendered current-choice confirmation is explicit and clears final source approval', async () => {
  const { ref } = await f.review(),
    s = editing(await f.editor.open({ tripId: importTrip, reference: ref }));
  s.close();
  f.s.sid = crypto.randomUUID();
  render(
    createElement(FamilyImportNativeEditor, { port: f.editor, tripId: importTrip, reference: ref, onClose: vi.fn() })
  );
  await screen.findByRole('group', { name: 'Review changed Trip choices' });
  expect(screen.getByRole('button', { name: 'Keep details with current Trip choices' })).toBeDisabled();
  fireEvent.click(
    screen.getByRole('checkbox', { name: 'I reviewed these details against the current Trip and sign-in.' })
  );
  fireEvent.click(screen.getByRole('button', { name: 'Keep details with current Trip choices' }));
  await screen.findByText('Booking details kept. Confirm each source field before saving.');
  expect(screen.queryByRole('group', { name: 'Review changed Trip choices' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Confirm and save complete booking' })).toBeDisabled();
});
it('a retained traveler removed from the Trip remains visible to clear before revalidation', async () => {
  const { ref } = await f.review(),
    first = editing(await f.editor.open({ tripId: importTrip, reference: ref })),
    payload = structuredClone(first.initial.payload);
  if (payload.kind === 'transport') throw Error('Expected ordinary draft');
  payload.travelers = [importOwner.person_id];
  await first.keep(first.initial.revision, payload);
  first.close();
  f.packet.complete.booking_roster[0].active = false;
  f.s.contextRoster = [];
  render(
    createElement(FamilyImportNativeEditor, { port: f.editor, tripId: importTrip, reference: ref, onClose: vi.fn() })
  );
  const oldTraveler = await screen.findByRole('checkbox', { name: /Traveler no longer available/ });
  expect(oldTraveler).toBeChecked();
  fireEvent.click(oldTraveler);
  fireEvent.click(
    screen.getByRole('checkbox', { name: 'I reviewed these details against the current Trip and sign-in.' })
  );
  fireEvent.click(screen.getByRole('button', { name: 'Keep details with current Trip choices' }));
  await screen.findByText('Booking details kept. Confirm each source field before saving.');
  expect(screen.queryByRole('checkbox', { name: /Traveler no longer available/ })).not.toBeInTheDocument();
  expect(saves()).toHaveLength(0);
});
it.each(['reset', 'source', 'Trip', 'offline', 'private session'] as const)(
  'editor actions end on a %s change without discarding a kept draft',
  async (change) => {
    const { ref } = await f.review(),
      s = editing(await f.editor.open({ tripId: importTrip, reference: ref }));
    if (change === 'reset') f.editor.reset();
    if (change === 'source') f.s.source = 'http://localhost:55331';
    if (change === 'Trip') useTripStore.setState({ trip: { id: f.native + 1 } as never });
    if (change === 'offline') setForcedOffline(true);
    if (change === 'private session') invalidateOfflineSession();
    await expect(s.keep(s.initial.revision, s.initial.payload)).rejects.toThrow();
    expect(await offlineDb.familyImportItems.count()).toBe(1);
    expect(saves()).toHaveLength(0);
    s.close();
  }
);
it('newer native edits cannot be overwritten from another editor instance', async () => {
  const { ref } = await f.review(),
    a = editing(await f.editor.open({ tripId: importTrip, reference: ref })),
    b = editing(await f.editor.open({ tripId: importTrip, reference: ref }));
  const next = structuredClone(a.initial.payload);
  if (next.kind === 'ordinary') next.header.title = 'Newer title';
  await a.keep(a.initial.revision, next);
  await expect(b.keep(b.initial.revision, b.initial.payload)).rejects.toThrow('changed');
  await expect(b.save(b.initial.revision, choices(b.initial))).rejects.toThrow('changed in another editor');
  expect(saves()).toHaveLength(0);
  a.close();
  b.close();
});
it('cancelled originals stay recovery-only until a separate new-attempt workflow is qualified', async () => {
  const { ref } = await f.review(),
    a = editing(await f.editor.open({ tripId: importTrip, reference: ref }));
  f.s.failOutcome = true;
  await expect(a.save(a.initial.revision, choices(a.initial))).rejects.toThrow('Outcome unavailable');
  a.close();
  f.s.failOutcome = false;
  const r = await f.editor.open({ tripId: importTrip, reference: ref });
  if (r.kind !== 'recovery') throw Error('Expected recovery');
  expect((await r.recovery.cancel()).status).toBe('cancelled');
  r.close();
  expect((await f.editor.open({ tripId: importTrip, reference: ref })).kind).toBe('recovery');
  expect(saves()).toHaveLength(0);
});
