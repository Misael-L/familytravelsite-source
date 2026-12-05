import { extractBookingFiles } from '@family/backend/booking-import';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { familyImportFixture, importDocument, importOwner, importTrip } from '../../../tests/helpers/familyImport';
import { installTestLocks } from '../../../tests/helpers/webLocks';
import api from '../../api/client';
import { currentOfflineDatabase, invalidateOfflineSession, offlineDb, reopenForUser } from '../../db/offlineDb';
import { useTripStore } from '../../store/tripStore';
import { _resetNetworkMode, setForcedOffline } from '../../sync/networkMode';
import { captureWriteSession } from '../../sync/writeSession';
import { openRetainedImportBookingSave } from './bookingImportNativeSave';
import { familyImportPreview } from './bookingImportPreview';
import { openFamilyImportStore } from './bookingImportRetention';
import { openingBookingTiming } from './bookingTimingDraft';
import { createBookingUnitHandler } from './bookingUnitHandler';
import { bookingUnitArchiveSnapshot } from './bookingUnitQueue';
import { bookingUnitOriginal, type BookingUnitOriginal } from './bookingUnitVersions';
import { createFamilyAxiosAdapter } from './transport';

let fixture: Awaited<ReturnType<typeof familyImportFixture>>;
const adapter = api.defaults.adapter;
let sessionId: string, direct: boolean, loseSave: boolean, loseCancel: boolean, failRefresh: boolean, native: number;
const commands = new Map<string, BookingUnitOriginal>(),
  states = new Map<string, 'committed' | 'proposed' | 'cancelled' | 'rejected'>();
const scope = () => ({
  version: 1 as const,
  layer: 'published' as const,
  trip_id: importTrip,
  user_id: importOwner.user_id,
  family_id: importOwner.family_id,
  person_id: importOwner.person_id,
  session_id: sessionId,
});
const auth = async () => ({ user_id: importOwner.user_id, session_id: sessionId });
const source = () => importOwner.source;
const rpc = vi.fn<(name: string, args: Record<string, unknown>) => Promise<unknown>>();
const hydrate = vi.fn(async () => {
  if (failRefresh) throw new Error('Refresh interrupted');
  const ids = (await fixture.repo.views()).ids;
  useTripStore.setState({
    reservations: [...commands.values()]
      .filter((p) => states.get(p.command.operation_id) === 'committed')
      .map(
        (p) =>
          ({
            id: ids.register('reservation', p.command.reservation_id),
            trip_id: native,
            type: 'event',
            title: p.command.booking.title,
            family_booking_allocation: { person_ids: p.command.travelers },
            family_booking_timing: {},
          }) as never
      ),
  });
});
function receipt(p: BookingUnitOriginal, status: string) {
  return {
    format: 'family.booking-unit-receipt.v1',
    operation_id: p.command.operation_id,
    trip_id: importTrip,
    reservation_id: p.command.reservation_id,
    action: 'create',
    status,
    changed: status === 'committed',
    read_current_required: true,
  };
}
function outcome(p: BookingUnitOriginal) {
  const status = states.get(p.command.operation_id) ?? 'unknown';
  return {
    format: 'family.booking-unit-outcome.v3',
    current_scope: scope(),
    operation_id: p.command.operation_id,
    trip_id: importTrip,
    reservation_id: p.command.reservation_id,
    status,
    acknowledgement: status === 'unknown' || status === 'cancelled' ? null : receipt(p, status),
  };
}
beforeEach(async () => {
  _resetNetworkMode();
  setForcedOffline(false);
  installTestLocks();
  fixture = await familyImportFixture();
  sessionId = crypto.randomUUID();
  direct = true;
  loseSave = false;
  loseCancel = false;
  failRefresh = false;
  commands.clear();
  states.clear();
  rpc.mockReset();
  hydrate.mockClear();
  native = (await fixture.repo.views()).ids.register('trip', importTrip);
  useTripStore.setState({ trip: { id: native } as never, reservations: [] });
  rpc.mockImplementation(async (name, args) => {
    if (name === 'get_family_booking_unit_context_v3')
      return {
        format: 'family.booking-unit-context.v3',
        scope: scope(),
        reservation_id: args.p_reservation_id,
        action: 'create',
        state: null,
        roster: [],
        observation: {
          trip_revision: 1,
          state_sha256: 'a'.repeat(64),
          roster_sha256: 'b'.repeat(64),
          references_sha256: 'c'.repeat(64),
          days_sha256: 'd'.repeat(64),
        },
        admission: { direct, propose: true },
        native_controls: true,
        references: { locations: [], visits: [] },
        days: [],
      };
    if (name === 'save_family_booking_unit_v3') {
      const p = bookingUnitOriginal.parse({
        format: 'family.booking-unit-intent.v3',
        source_url: source(),
        command: args.p_command,
      });
      // The actual dispatch must see both durable local records, never a queue-only partial save.
      const row = await offlineDb.mutationQueue.get(p.command.operation_id),
        items = await offlineDb.familyImportItems.toArray();
      expect(row?.body).toEqual(p);
      expect(items.some((i) => (i.save as { original?: { id: string } })?.original?.id === row?.id)).toBe(true);
      commands.set(p.command.operation_id, p);
      const status = p.command.publication === 'direct' ? 'committed' : 'proposed';
      states.set(p.command.operation_id, status);
      if (loseSave) {
        loseSave = false;
        throw new Error('Committed reply lost');
      }
      return receipt(p, status);
    }
    if (name === 'get_family_booking_unit_outcome_v3') {
      const p = bookingUnitOriginal.parse({
        format: 'family.booking-unit-intent.v3',
        source_url: source(),
        command: args.p_command,
      });
      if (args.p_cancel) {
        states.set(p.command.operation_id, 'cancelled');
        if (loseCancel) {
          loseCancel = false;
          throw new Error('Cancellation reply lost');
        }
      }
      return outcome(p);
    }
    throw new Error('Unexpected fixture RPC ' + name);
  });
  api.defaults.adapter = createFamilyAxiosAdapter(createBookingUnitHandler(fixture.repo, { source, rpc, auth }));
});
afterEach(async () => {
  api.defaults.adapter = adapter;
  await fixture.close();
  vi.restoreAllMocks();
  _resetNetworkMode();
  useTripStore.setState({ trip: null, reservations: [] });
});
async function review(options: { kind?: string; file?: boolean; expense?: boolean; stay?: boolean } = {}) {
  const store = await openFamilyImportStore(fixture.repo, importTrip),
    jobId = `family-local-${crypto.randomUUID()}`,
    files = [importDocument()];
  await store.create(jobId, files);
  const parsed = await extractBookingFiles(files);
  const saved = await store.complete(jobId, {
      items: parsed.items.map(familyImportPreview),
      warnings: parsed.warnings,
    }),
    item = saved.items[0];
  await store.review(jobId, item.id, 0, {
    kind: 'reviewed',
    item: { ...item.original, type: options.kind ?? 'event', title: 'Reviewed event' },
    followups: {
      attachDocumentIds: options.file ? [item.documentId] : [],
      createExpense: !!options.expense,
      createStay: !!options.stay,
    },
  });
  return { store, ref: { jobId, itemId: item.id, revision: 1 } };
}
const open = (ref: Parameters<typeof openRetainedImportBookingSave>[2]) =>
  openRetainedImportBookingSave(fixture.repo, importTrip, ref, { source, auth, hydrate, disposed: () => false });
function fields(editor: Awaited<ReturnType<typeof form>>) {
  if (!editor.unit.timing) throw new Error('Expected complete timing');
  return {
    title: editor.reviewed.title,
    type: editor.reviewed.type,
    status: 'pending',
    reservation_time: null,
    reservation_end_time: null,
    location: 'Reviewed address',
    confirmation_number: 'BOOK123',
    notes: 'Reviewed notes',
    url: '',
    assignment_id: '',
    accommodation_id: '',
    place_id: '',
    metadata: {},
    endpoints: [],
    needs_review: false,
    family_timing: {
      ...openingBookingTiming(editor.unit.timing),
      time_zone: 'Europe/Paris',
      start: { date: { kind: 'civil', value: '2026-12-20' }, local_time: '00:00:30.123456', utc_offset: '+01:00' },
    },
  };
}
async function form(ref: Parameters<typeof open>[0]) {
  const result = await open(ref);
  if (result.kind !== 'form' || !result.form.unit) throw new Error('Expected new form');
  return { ...result, unit: result.form.unit };
}
const saves = () => rpc.mock.calls.filter(([name]) => name === 'save_family_booking_unit_v3');
it('saves an ordinary reviewed import through the actual native form, adapter, handler, queue and recovery', async () => {
  const { store, ref } = await review(),
    editor = await form(ref);
  const result = await editor.unit.save(fields(editor), [], []);
  expect(result.status).toBe('committed');
  expect(saves()).toHaveLength(1);
  const retained = await store.read(ref.jobId),
    binding = retained.items[0].save as { original: { id: string } };
  expect(retained.job.format).toBe('family.import-review.v2');
  expect(binding.original.id).toBe([...commands.keys()][0]);
  expect([...commands.values()][0].command.booking).toMatchObject({
    title: 'Reviewed event',
    timing: {
      intent: { time_zone: 'Europe/Paris', start: { local_time: '00:00:30.123456', utc_offset_seconds: 3600 } },
    },
  });
  expect(await offlineDb.mutationQueue.count()).toBe(0);
  expect((await bookingUnitArchiveSnapshot(captureWriteSession())).entries).toHaveLength(1);
  editor.close();
});
it('a committed lost reply reopens as exact-operation recovery without a new context or second save', async () => {
  const { ref } = await review(),
    editor = await form(ref);
  loseSave = true;
  await expect(editor.unit.save(fields(editor), [], [])).rejects.toThrow('Committed reply lost');
  editor.close();
  const original = structuredClone((await offlineDb.mutationQueue.toArray())[0]),
    contexts = rpc.mock.calls.filter(([n]) => n.includes('context')).length;
  currentOfflineDatabase().close();
  await reopenForUser(importOwner.native_user);
  const resumed = await open(ref);
  expect(resumed.kind).toBe('recovery');
  if (resumed.kind !== 'recovery') return;
  expect(resumed.original).toEqual(original);
  expect((await resumed.recovery.check()).status).toBe('committed');
  expect(saves()).toHaveLength(1);
  expect(rpc.mock.calls.filter(([n]) => n.includes('context'))).toHaveLength(contexts);
  expect(await offlineDb.mutationQueue.count()).toBe(0);
  resumed.close();
});
it('a settled imported booking cannot become another create when reopened', async () => {
  const { store, ref } = await review(),
    editor = await form(ref);
  await editor.unit.save(fields(editor), [], []);
  editor.close();
  await expect(store.review(ref.jobId, ref.itemId, 1, { kind: 'skipped' })).rejects.toThrow('review changed');
  const resumed = await open(ref);
  expect(resumed.kind).toBe('recovery');
  if (resumed.kind !== 'recovery') return;
  expect((await resumed.recovery.retry()).status).toBe('committed');
  expect(saves()).toHaveLength(1);
  resumed.close();
});
it.each([{ file: true }, { expense: true }, { stay: true }, { kind: 'activity' }, { kind: 'flight' }])(
  'refuses unsupported requested follow-ups/domain before any booking-protocol request: %j',
  async (options) => {
    const { store, ref } = await review(options);
    await expect(open(ref)).rejects.toThrow();
    expect(rpc).not.toHaveBeenCalled();
    expect(await offlineDb.mutationQueue.count()).toBe(0);
    expect((await store.read(ref.jobId)).items[0].save).toBeUndefined();
  }
);
it('binding storage failure rolls back the queued original and job-format upgrade before dispatch', async () => {
  const { store, ref } = await review(),
    editor = await form(ref);
  vi.spyOn(offlineDb.familyImportItems, 'update').mockRejectedValueOnce(new Error('Binding quota'));
  const data = fields(editor);
  await expect(editor.unit.save(data, [], [])).rejects.toThrow('Binding quota');
  expect(saves()).toHaveLength(0);
  expect(await offlineDb.mutationQueue.count()).toBe(0);
  expect((await store.read(ref.jobId)).job.format).toBe('family.import-review.v1');
  await editor.unit.save(data, [], []);
  expect(saves()).toHaveLength(1);
  editor.close();
});
it('an edited review revision refuses the older open form before queuing or dispatching', async () => {
  const { store, ref } = await review(),
    editor = await form(ref),
    row = (await store.read(ref.jobId)).items[0];
  if (!row.followups) throw Error('Missing retained follow-up choices');
  await store.review(ref.jobId, ref.itemId, 1, {
    kind: 'reviewed',
    item: { ...row.reviewed, title: 'Newer choice' },
    followups: row.followups,
  });
  await expect(editor.unit.save(fields(editor), [], [])).rejects.toThrow('current review');
  expect(saves()).toHaveLength(0);
  expect(await offlineDb.mutationQueue.count()).toBe(0);
  editor.close();
});
it('two open forms cannot create two bookings from one retained item', async () => {
  const { ref } = await review(),
    one = await form(ref),
    two = await form(ref);
  const result = await Promise.allSettled([one.unit.save(fields(one), [], []), two.unit.save(fields(two), [], [])]);
  expect(result.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  expect(saves()).toHaveLength(1);
  expect(commands.size).toBe(1);
  one.close();
  two.close();
});
it('a new sign-in may check or cancel an unknown original but cannot execute it', async () => {
  const { ref } = await review(),
    editor = await form(ref);
  // Lose the request before commit, after both local records exist.
  const implementation = rpc.getMockImplementation();
  if (!implementation) throw Error('Missing fixture RPC');
  rpc.mockImplementation(async (name, args) =>
    name === 'save_family_booking_unit_v3'
      ? Promise.reject(new Error('Request interrupted'))
      : implementation(name, args)
  );
  await expect(editor.unit.save(fields(editor), [], [])).rejects.toThrow('Request interrupted');
  editor.close();
  sessionId = crypto.randomUUID();
  invalidateOfflineSession();
  rpc.mockImplementation(implementation);
  const resumed = await open(ref);
  if (resumed.kind !== 'recovery') throw new Error('Expected recovery');
  expect((await resumed.recovery.check()).status).toBe('unknown');
  await expect(resumed.recovery.retry()).rejects.toThrow('earlier sign-in');
  expect(commands.size).toBe(0);
  expect((await resumed.recovery.cancel()).status).toBe('cancelled');
  expect(await offlineDb.mutationQueue.count()).toBe(0);
  resumed.close();
});
it('proposals preserve their proposed result and can be withdrawn through retained recovery', async () => {
  direct = false;
  const { ref } = await review(),
    editor = await form(ref);
  expect(editor.unit.publication).toBe('propose');
  expect((await editor.unit.save(fields(editor), [], [])).status).toBe('proposed');
  editor.close();
  const resumed = await open(ref);
  if (resumed.kind !== 'recovery') throw new Error('Expected recovery');
  expect((await resumed.recovery.cancel()).status).toBe('cancelled');
  expect(saves()).toHaveLength(1);
  resumed.close();
});
it('a failed post-commit refresh keeps one original and recovery can refresh later', async () => {
  const { ref } = await review(),
    editor = await form(ref);
  failRefresh = true;
  await expect(editor.unit.save(fields(editor), [], [])).rejects.toThrow('confirmed');
  editor.close();
  failRefresh = false;
  const resumed = await open(ref);
  if (resumed.kind !== 'recovery') throw new Error('Expected recovery');
  expect((await resumed.recovery.check()).status).toBe('committed');
  expect(saves()).toHaveLength(1);
  resumed.close();
});
it.each(['close', 'navigate'])('an import form cannot begin a save after %s', async (action) => {
  const { ref } = await review(),
    editor = await form(ref),
    data = fields(editor);
  if (action === 'close') editor.close();
  else useTripStore.setState({ trip: { id: native + 1 } as never });
  await expect(editor.unit.save(data, [], [])).rejects.toThrow();
  editor.close();
  expect(saves()).toHaveLength(0);
  expect(await offlineDb.mutationQueue.count()).toBe(0);
});

it('a missing frozen association cannot turn a settled import into a new create', async () => {
  const { ref } = await review(),
    editor = await form(ref);
  await editor.unit.save(fields(editor), [], []);
  editor.close();
  const before = rpc.mock.calls.length;
  await offlineDb.familyImportItems.update(ref.itemId, { save: undefined });
  await expect(open(ref)).rejects.toThrow('save links');
  expect(rpc.mock.calls).toHaveLength(before);
  expect(saves()).toHaveLength(1);
});
it('an unknown save-binding format stays held without opening a fresh form', async () => {
  const { ref, store } = await review(),
    editor = await form(ref);
  await editor.unit.save(fields(editor), [], []);
  editor.close();
  const item = (await store.read(ref.jobId)).items[0];
  await offlineDb.familyImportItems.update(ref.itemId, { save: { ...(item.save as object), format: 'future' } });
  const before = rpc.mock.calls.length;
  await expect(open(ref)).rejects.toThrow('unsupported');
  expect(rpc.mock.calls).toHaveLength(before);
});
it('a lost proposal-withdrawal reply resumes the original cancellation without another create', async () => {
  direct = false;
  const { ref } = await review(),
    editor = await form(ref);
  await editor.unit.save(fields(editor), [], []);
  editor.close();
  const resumed = await open(ref);
  if (resumed.kind !== 'recovery') throw Error('Expected recovery');
  loseCancel = true;
  await expect(resumed.recovery.cancel()).rejects.toThrow('Cancellation reply lost');
  resumed.close();
  const again = await open(ref);
  if (again.kind !== 'recovery') throw Error('Expected recovery');
  expect((await again.recovery.retry()).status).toBe('cancelled');
  expect(saves()).toHaveLength(1);
  again.close();
});
it('caller mutation of the returned original cannot change the command used by recovery', async () => {
  const { ref } = await review(),
    editor = await form(ref);
  loseSave = true;
  await expect(editor.unit.save(fields(editor), [], [])).rejects.toThrow();
  editor.close();
  const resumed = await open(ref);
  if (resumed.kind !== 'recovery') throw Error('Expected recovery');
  (resumed.original.body as { command: { booking: { title: string } } }).command.booking.title = 'Changed externally';
  expect((await resumed.recovery.check()).status).toBe('committed');
  expect([...commands.values()][0].command.booking.title).toBe('Reviewed event');
  expect(saves()).toHaveLength(1);
  resumed.close();
});
