import 'fake-indexeddb/auto';
import { Buffer } from 'node:buffer';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ack, coverAck, id } from '../../../../supabase/tests/new_trip_protocol338_corpus.mjs';
import { readOriginalWorkArchive } from '../../../tests/browser/family-offline-lifecycle/original-work-reader.mjs';
import { familyImportFixture, importOwner } from '../../../tests/helpers/familyImport';
import { readOriginalWorkPackage } from '../../../tests/helpers/readOriginalWorkPackage';
import { installTestLocks } from '../../../tests/helpers/webLocks';
import { apiClient } from '../../api/client';
import {
  NEW_TRIP_SUBMISSION_STORES,
  type NewTripSubmissionEvent,
  type NewTripSubmissionOriginal,
} from '../../db/newTripSubmissionRows';
import {
  clearAll,
  clearTripData,
  deleteCurrentUserDb,
  detachOfflineDatabase,
  invalidateOfflineSession,
  offlineDb,
  reopenForUser,
} from '../../db/offlineDb';
import { mutationQueue } from '../../sync/mutationQueue';
import { setForcedOffline } from '../../sync/networkMode';
import { prepareOriginalWorkExport } from '../../sync/originalWorkExport';
import { readQueueStatus } from '../../sync/queueStatus';
import { captureWriteSession } from '../../sync/writeSession';
import {
  parseNewTripAck,
  parseNewTripCoverAck,
  type NewTripCommand,
  type NewTripScope,
} from './newTripCommandContract';
import type { NewTripDraft } from './newTripDraftContract';
import { saveNewTripDraft, setNewTripDraftArchived } from './newTripDraftStore';
import type { createNewTripPort } from './newTripRpc';
import { createNewTripSubmissionController } from './newTripSubmissionController';
import { readNewTripSubmissions, type NewTripSubmissionView } from './newTripSubmissionJournal';
const source = { ...importOwner, source: 'http://127.0.0.1:58071' };
const scope: NewTripScope = {
  version: 1,
  layer: 'proposal',
  family_id: source.family_id,
  user_id: source.user_id,
  person_id: source.person_id,
  session_id: id(4),
};
const bytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
type Port = ReturnType<typeof createNewTripPort>;
let f: Awaited<ReturnType<typeof familyImportFixture>>,
  session: ReturnType<typeof captureWriteSession>,
  ctl: ReturnType<typeof createNewTripSubmissionController>;
let port: {
  create: ReturnType<typeof vi.fn<Port['create']>>;
  outcome: ReturnType<typeof vi.fn<Port['outcome']>>;
  upload: ReturnType<typeof vi.fn<Port['upload']>>;
  coverOutcome: ReturnType<typeof vi.fn<Port['coverOutcome']>>;
};
let currentScope = scope;
beforeEach(async () => {
  installTestLocks();
  setForcedOffline(false);
  f = await familyImportFixture(source);
  session = captureWriteSession();
  currentScope = scope;
  port = {
    create: vi.fn<Port['create']>().mockImplementation(async (c) => parseNewTripAck(ack(c), c)),
    upload: vi
      .fn<Port['upload']>()
      .mockImplementation(async (c, parent) => parseNewTripCoverAck(coverAck(c), c, parent)),
    outcome: vi
      .fn<Port['outcome']>()
      .mockImplementation(async (c, cancel) => outcome(c, cancel ? 'cancelled' : 'unknown')),
    coverOutcome: vi
      .fn<Port['coverOutcome']>()
      .mockImplementation(async (c, parent, cancel) =>
        imageOutcome(c, parent.trip_id, cancel ? 'cancelled' : 'pending')
      ),
  };
  ctl = createNewTripSubmissionController(session, currentScope, port);
});
afterEach(async () => {
  ctl.dispose();
  setForcedOffline(false);
  vi.restoreAllMocks();
  await f.close();
});
function draft(): NewTripDraft {
  return {
    format: 'family.new-trip-draft.v1',
    step: 'review',
    fields: {
      name: '  Family proposal 東京  ',
      notes: 'Original notes\n',
      start_date: '',
      end_date: '',
      day_count: 7,
      currency_code: 'EUR',
      country_ids: [id(12), id(6)],
      place_ids: [id(7)],
      traveler_person_ids: [source.person_id],
      primary_country_id: id(6),
      occasion: 'trip',
      reminder_days: 3,
    },
    labels: { countries: { [id(6)]: 'Japan' }, places: { [id(7)]: 'Tokyo' }, travelers: { [source.person_id]: 'You' } },
    queries: { cover: '', country: '', place: '' },
    custom_reminder: false,
    cover: { kind: 'none' },
  };
}
async function saved(upload = false, value = draft(), data = bytes) {
  if (upload) {
    const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', data)), (b) =>
      b.toString(16).padStart(2, '0')
    ).join('');
    value = {
      ...value,
      cover: {
        kind: 'upload',
        sha256: hash,
        mime_type: 'image/png',
        byte_size: data.byteLength,
        file_name: 'cover.png',
        last_modified: 123,
      },
    };
  }
  return saveNewTripDraft(session, crypto.randomUUID(), 0, value, upload ? data.buffer : undefined);
}
const reference = (d: Awaited<ReturnType<typeof saved>>) => ({
  draftId: d.head.id,
  revision: d.head.revision,
  sha256: d.revision.sha256,
});
async function prepared(upload = false) {
  const d = await saved(upload);
  return { draft: d, view: await ctl.prepare(reference(d), crypto.randomUUID()) };
}
async function latest(): Promise<NewTripSubmissionView> {
  return (await readNewTripSubmissions(session))[0];
}
function cancelled(c: NewTripCommand) {
  return { ...ack(c), status: 'cancelled', trip_id: null, proposal_id: null, revision_after: null, calendar: null };
}
function outcome(
  c: NewTripCommand,
  status: 'unknown' | 'committed' | 'cancelled',
  coverStatus: 'pending' | 'applied' | 'cancelled' = 'pending'
) {
  return {
    format: 'family.new-trip-outcome.v1',
    operation_id: c.operation_id,
    current_scope: currentScope,
    status,
    acknowledgement: status === 'unknown' ? null : status === 'cancelled' ? cancelled(c) : ack(c),
    cover_outcome:
      status === 'committed' && c.cover.kind === 'upload'
        ? { status: coverStatus, acknowledgement: coverStatus === 'pending' ? null : imageReceipt(c, coverStatus) }
        : null,
  };
}
function imageReceipt(c: NewTripCommand, status: 'applied' | 'cancelled') {
  return status === 'applied' ? coverAck(c) : { ...coverAck(c), status, file_id: null, revision_after: null };
}
function imageOutcome(c: NewTripCommand, tripId: string | null, status: 'pending' | 'applied' | 'cancelled') {
  return {
    format: 'family.new-trip-cover-outcome.v2',
    operation_id: c.operation_id,
    trip_id: tripId,
    current_scope: currentScope,
    status,
    acknowledgement: status === 'pending' ? null : imageReceipt(c, status),
  };
}
async function cold(later = false) {
  ctl.dispose();
  detachOfflineDatabase();
  await reopenForUser(source.native_user);
  session = captureWriteSession();
  currentScope = later ? { ...scope, session_id: id(70) } : scope;
  ctl = createNewTripSubmissionController(session, currentScope, port);
  return latest();
}
async function counts() {
  return Promise.all(NEW_TRIP_SUBMISSION_STORES.map((name) => offlineDb.table(name).count()));
}
function noRequests() {
  expect(port.create).not.toHaveBeenCalled();
  expect(port.outcome).not.toHaveBeenCalled();
  expect(port.upload).not.toHaveBeenCalled();
  expect(port.coverOutcome).not.toHaveBeenCalled();
}
it('prepares the exact form revision, sorted relationships and copied image before any request', async () => {
  const { draft: d, view } = await prepared(true);
  expect(view.original.draftSha256).toBe(d.revision.sha256);
  expect(view.original.command.fields).toMatchObject({
    name: 'Family proposal 東京',
    country_ids: [id(6), id(12)],
    start_date: null,
    end_date: null,
    day_count: 7,
    currency_code: 'EUR',
  });
  expect(await counts()).toEqual([1, 0]);
  noRequests();
  expect(await offlineDb.mutationQueue.count()).toBe(0);
  expect(await offlineDb.trips.count()).toBe(0);
});
it('an incomplete retained form refuses submission without altering or discarding it', async () => {
  const value = draft();
  value.fields.currency_code = null;
  const d = await saved(false, value);
  await expect(ctl.prepare(reference(d), crypto.randomUUID())).rejects.toThrow();
  expect(await counts()).toEqual([0, 0]);
  expect(await offlineDb.familyNewTripDrafts.count()).toBe(1);
  noRequests();
});
it('retains an end-only date and derives duration only when both calendar dates exist', async () => {
  const value = draft();
  value.fields.end_date = '2027-04-20';
  const d = await saved(false, value),
    v = await ctl.prepare(reference(d), crypto.randomUUID());
  expect(v.original.command.fields).toMatchObject({ start_date: null, end_date: '2027-04-20', day_count: 7 });
  const both = draft();
  both.fields.start_date = '2027-04-02';
  both.fields.end_date = '2027-04-06';
  const e = await saved(false, both),
    w = await ctl.prepare(reference(e), crypto.randomUUID());
  expect(w.original.command.fields.day_count).toBe(5);
  expect(e.revision.draft.fields.day_count).toBe(7);
});
it('preparation is idempotent for one exact operation and refuses a second proposal for that draft', async () => {
  const { draft: d, view } = await prepared();
  expect(await ctl.prepare(reference(d), view.original.id)).toEqual(view);
  await expect(ctl.prepare(reference(d), crypto.randomUUID())).rejects.toThrow();
  const other = await saved();
  await expect(ctl.prepare(reference(other), view.original.id)).rejects.toThrow();
  expect(await counts()).toEqual([1, 0]);
  noRequests();
});
it('the attempt marker is committed before the qualified port is called', async () => {
  const { view } = await prepared();
  port.create.mockImplementationOnce(async (c) => {
    const pending = await latest();
    expect(pending.state.creation.status).toBe('unconfirmed');
    expect(await counts()).toEqual([1, 1]);
    return parseNewTripAck(ack(c), c);
  });
  const done = await ctl.sendCreation(view);
  expect(done.state.creation.status).toBe('committed');
  expect(await counts()).toEqual([1, 2]);
  expect(port.create).toHaveBeenCalledOnce();
});
it('an attempt persistence failure sends nothing and rolls back the event', async () => {
  const { view } = await prepared();
  vi.spyOn(session.db.familyNewTripSubmissionEvents, 'add').mockRejectedValueOnce(Error('Owned quota refusal'));
  await expect(ctl.sendCreation(view)).rejects.toThrow('Owned quota refusal');
  noRequests();
  expect(await counts()).toEqual([1, 0]);
});
it('a lost creation reply survives cold reopen and requires inspection before an explicit same-session retry', async () => {
  const { view } = await prepared();
  port.create.mockRejectedValueOnce(Error('Lost response'));
  await expect(ctl.sendCreation(view)).rejects.toThrow('Lost response');
  const uncertain = await cold();
  noAutomaticSend();
  await expect(ctl.sendCreation(uncertain)).rejects.toThrow();
  expect(port.create).toHaveBeenCalledOnce();
  const inspected = await ctl.inspectCreation(uncertain);
  expect(inspected.state.creation.retryReady).toBe(true);
  const done = await ctl.sendCreation(inspected);
  expect(done.state.creation.status).toBe('committed');
  expect(port.create).toHaveBeenCalledTimes(2);
  expect(port.create.mock.calls[1][0]).toEqual(view.original.command);
});
function noAutomaticSend() {
  expect(port.create).toHaveBeenCalledOnce();
  expect(port.upload).not.toHaveBeenCalled();
}
it('later private sign-in inspects an old original without rebinding or executing it', async () => {
  const { view } = await prepared();
  port.create.mockRejectedValueOnce(Error('Lost response'));
  await expect(ctl.sendCreation(view)).rejects.toThrow();
  const restored = await cold(true);
  await expect(ctl.sendCreation(restored)).rejects.toThrow();
  port.outcome.mockImplementationOnce(async (c) => outcome(c, 'committed'));
  const done = await ctl.inspectCreation(restored);
  expect(done.original.command.scope.session_id).toBe(scope.session_id);
  expect(done.state.creation.acknowledgement?.original_session_id).toBe(scope.session_id);
  expect(done.state.creation.status).toBe('committed');
  expect(port.create).toHaveBeenCalledOnce();
});
it('a lost cancellation reply preserves stop intent through an unknown outcome and later sign-in', async () => {
  const { view } = await prepared();
  port.outcome.mockRejectedValueOnce(Error('Lost stop response'));
  await expect(ctl.cancelCreation(view)).rejects.toThrow();
  const v = await cold(true);
  const checked = await ctl.inspectCreation(v);
  expect(checked.state.creation.stopRequested).toBe(true);
  await expect(ctl.sendCreation(checked)).rejects.toThrow();
  const stopped = await ctl.cancelCreation(checked);
  expect(stopped.state.creation.status).toBe('cancelled');
  expect(port.create).not.toHaveBeenCalled();
  expect(stopped.original.command.scope.session_id).toBe(scope.session_id);
});
it('editing the draft cannot bypass an uncertain original, but a confirmed stop permits a new reviewed revision', async () => {
  const { draft: d, view } = await prepared();
  port.create.mockRejectedValueOnce(Error('Lost'));
  await expect(ctl.sendCreation(view)).rejects.toThrow();
  const edited = { ...d.revision.draft, fields: { ...d.revision.draft.fields, name: 'New reviewed proposal' } };
  const e = await saveNewTripDraft(session, d.head.id, 1, edited);
  await expect(ctl.prepare(reference(e), crypto.randomUUID())).rejects.toThrow();
  const stopped = await ctl.cancelCreation(await latest());
  expect(stopped.state.creation.status).toBe('cancelled');
  const next = await ctl.prepare(reference(e), crypto.randomUUID());
  expect(next.original.command.fields.name).toBe('New reviewed proposal');
  expect(await counts()).toEqual([2, 3]);
});
it('a failed local result write leaves the committed attempt recoverable by inspection', async () => {
  const { view } = await prepared();
  port.create.mockImplementationOnce(async (c) => {
    vi.spyOn(session.db.familyNewTripSubmissionEvents, 'add').mockRejectedValueOnce(
      Error('Owned result quota failure')
    );
    return parseNewTripAck(ack(c), c);
  });
  await expect(ctl.sendCreation(view)).rejects.toThrow('Owned result quota failure');
  expect((await latest()).state.creation.status).toBe('unconfirmed');
  port.outcome.mockImplementationOnce(async (c) => outcome(c, 'committed'));
  expect((await ctl.inspectCreation(await latest())).state.creation.status).toBe('committed');
  expect(port.create).toHaveBeenCalledOnce();
});
it('cover dispatch uses retained bytes only after the creation receipt is durable', async () => {
  const { view } = await prepared(true);
  await expect(ctl.sendCover(view)).rejects.toThrow();
  const created = await ctl.sendCreation(view);
  port.upload.mockImplementationOnce(async (c, parent, data) => {
    expect((await latest()).state.creation.acknowledgement).toEqual(parent);
    expect(new Uint8Array(data)).toEqual(bytes);
    return parseNewTripCoverAck(coverAck(c), c, parent);
  });
  const done = await ctl.sendCover(created);
  expect(done.state.creation.acknowledgement).toEqual(created.state.creation.acknowledgement);
  expect(done.state.cover.status).toBe('applied');
  expect(await counts()).toEqual([1, 4]);
});
it('a lost image reply needs a fresh pending observation before exact explicit retry', async () => {
  const { view } = await prepared(true),
    created = await ctl.sendCreation(view);
  port.upload.mockRejectedValueOnce(Error('Lost image reply'));
  await expect(ctl.sendCover(created)).rejects.toThrow();
  const uncertain = await cold();
  await expect(ctl.sendCover(uncertain)).rejects.toThrow();
  expect(port.upload).toHaveBeenCalledOnce();
  const checked = await ctl.inspectCover(uncertain),
    done = await ctl.sendCover(checked);
  expect(done.state.cover.status).toBe('applied');
  expect(port.upload).toHaveBeenCalledTimes(2);
  expect(port.upload.mock.calls[1][0]).toEqual(view.original.command);
});
it('later sign-in may stop an unfinished cover while preserving the already-created Trip', async () => {
  const { view } = await prepared(true),
    created = await ctl.sendCreation(view);
  port.upload.mockRejectedValueOnce(Error('Lost image reply'));
  await expect(ctl.sendCover(created)).rejects.toThrow();
  const restored = await cold(true);
  await expect(ctl.sendCover(restored)).rejects.toThrow();
  const done = await ctl.cancelCover(restored);
  expect(done.state.creation.status).toBe('committed');
  expect(done.state.cover.status).toBe('cancelled');
  expect(done.state.creation.acknowledgement).toEqual(created.state.creation.acknowledgement);
  await expect(ctl.sendCover(done)).rejects.toThrow();
  await expect(ctl.cancelCreation(done)).rejects.toThrow();
});
it('creation inspection also recovers a completed image receipt after a lost image reply', async () => {
  const { view } = await prepared(true),
    created = await ctl.sendCreation(view);
  port.upload.mockRejectedValueOnce(Error('Lost'));
  await expect(ctl.sendCover(created)).rejects.toThrow();
  const v = await cold(true);
  port.outcome.mockImplementationOnce(async (c) => outcome(c, 'committed', 'applied'));
  const done = await ctl.inspectCreation(v);
  expect(done.state.cover.status).toBe('applied');
  expect(done.original).toEqual(view.original);
});
it('terminal creation and image receipts cannot regress to unknown or pending', async () => {
  const { view } = await prepared(true),
    created = await ctl.sendCreation(view),
    done = await ctl.sendCover(created);
  await expect(ctl.inspectCreation(done)).rejects.toThrow();
  expect((await latest()).state.creation.status).toBe('committed');
  await expect(ctl.inspectCover(await latest())).rejects.toThrow();
  expect((await latest()).state.cover.status).toBe('applied');
});
it.each(['operation_id', 'original_session_id', 'family_id', 'calendar'] as const)(
  'rejects a malformed creation receipt (%s) while retaining the attempt',
  async (key) => {
    const { view } = await prepared();
    port.create.mockImplementationOnce(async (c) => ({
      ...ack(c),
      [key]: key === 'calendar' ? null : crypto.randomUUID(),
    }));
    await expect(ctl.sendCreation(view)).rejects.toThrow();
    expect((await latest()).state.creation.status).toBe('unconfirmed');
    expect(await counts()).toEqual([1, 1]);
  }
);
it('an image receipt for a different Trip cannot settle the retained image original', async () => {
  const { view } = await prepared(true),
    created = await ctl.sendCreation(view);
  port.upload.mockImplementationOnce(async (c) => ({ ...coverAck(c), trip_id: crypto.randomUUID() }));
  await expect(ctl.sendCover(created)).rejects.toThrow();
  expect((await latest()).state.cover.status).toBe('unconfirmed');
});
it('a stale view cannot dispatch after the journal has changed', async () => {
  const { view } = await prepared();
  await ctl.inspectCreation(view);
  await expect(ctl.sendCreation(view)).rejects.toThrow();
  expect(port.create).not.toHaveBeenCalled();
  expect(await counts()).toEqual([1, 2]);
});
it('two controllers racing one reviewed original produce only one dispatch', async () => {
  const { view } = await prepared(),
    other = createNewTripSubmissionController(session, currentScope, port);
  try {
    const results = await Promise.allSettled([ctl.sendCreation(view), other.sendCreation(view)]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((r) => r.status === 'rejected')).toHaveLength(1);
    expect(port.create).toHaveBeenCalledOnce();
  } finally {
    other.dispose();
  }
});
it('offline preparation is durable but offline dispatch creates no attempt or network call', async () => {
  setForcedOffline(true);
  const { view } = await prepared();
  await expect(ctl.sendCreation(view)).rejects.toThrow();
  expect(await counts()).toEqual([1, 0]);
  noRequests();
});
it('missing Web Locks refuses dispatch before writing an attempt', async () => {
  const { view } = await prepared();
  Object.defineProperty(navigator, 'locks', { value: undefined, configurable: true });
  await expect(ctl.sendCreation(view)).rejects.toThrow();
  expect(await counts()).toEqual([1, 0]);
  noRequests();
});
it('disposing during a remote request retains its attempt and withholds the late result', async () => {
  const { view } = await prepared();
  let release: (() => void) | undefined, entered: (() => void) | undefined;
  const started = new Promise<void>((r) => {
      entered = r;
    }),
    waiting = new Promise<void>((r) => {
      release = r;
    });
  port.create.mockImplementationOnce(async (c) => {
    entered?.();
    await waiting;
    return parseNewTripAck(ack(c), c);
  });
  const sending = ctl.sendCreation(view);
  await started;
  ctl.dispose();
  release?.();
  await expect(sending).rejects.toThrow();
  expect(await counts()).toEqual([1, 1]);
  const restored = await cold(true);
  port.outcome.mockImplementationOnce(async (c) => outcome(c, 'committed'));
  expect((await ctl.inspectCreation(restored)).state.creation.status).toBe('committed');
});
it('a session change after dispatch preserves the uncertain original without publishing its reply', async () => {
  const { view } = await prepared();
  port.create.mockImplementationOnce(async (c) => {
    invalidateOfflineSession();
    return parseNewTripAck(ack(c), c);
  });
  await expect(ctl.sendCreation(view)).rejects.toThrow();
  session = captureWriteSession();
  expect((await latest()).state.creation.status).toBe('unconfirmed');
  expect(await counts()).toEqual([1, 1]);
});
it('a changed or archived draft refuses its old creation command while retaining inspection and stop', async () => {
  const { draft: d, view } = await prepared();
  await saveNewTripDraft(session, d.head.id, 1, {
    ...d.revision.draft,
    fields: { ...d.revision.draft.fields, name: 'Changed' },
  });
  await expect(ctl.sendCreation(view)).rejects.toThrow();
  noRequests();
  const done = await ctl.cancelCreation(view);
  expect(done.state.creation.status).toBe('cancelled');
  const a = await prepared();
  await setNewTripDraftArchived(session, a.draft.head, true);
  await expect(ctl.sendCreation(a.view)).rejects.toThrow();
});
it('only a never-attempted original may be withdrawn locally, including in a later private session', async () => {
  await prepared(true);
  const restored = await cold(true);
  const done = await ctl.withdraw(restored);
  expect(done.state.creation.status).toBe('withdrawn');
  expect(done.state.cover.status).toBe('not_applicable');
  noRequests();
  await expect(ctl.sendCreation(done)).rejects.toThrow();
  expect(await offlineDb.familyNewTripDraftImages.count()).toBe(1);
});
it('an uncertain original cannot be converted into a local withdrawal', async () => {
  const { view } = await prepared();
  port.create.mockRejectedValueOnce(Error('Lost'));
  await expect(ctl.sendCreation(view)).rejects.toThrow();
  await expect(ctl.withdraw(await latest())).rejects.toThrow();
  expect(await counts()).toEqual([1, 1]);
});
it('cache eviction and sign-out cleanup preserve the complete journal and image originals', async () => {
  const { view } = await prepared(true);
  port.create.mockRejectedValueOnce(Error('Lost'));
  await expect(ctl.sendCreation(view)).rejects.toThrow();
  await clearTripData(1);
  await expect(clearAll()).rejects.toThrow();
  await deleteCurrentUserDb();
  await reopenForUser(source.native_user);
  session = captureWriteSession();
  expect((await latest()).original).toEqual(view.original);
  expect(await counts()).toEqual([1, 1]);
  expect(await offlineDb.familyNewTripDraftImages.count()).toBe(1);
  expect(await readQueueStatus(undefined, true)).toMatchObject({ pending: 0, retained: 5 });
});
it('the generic queue cannot replay even an unconfirmed original', async () => {
  const { view } = await prepared();
  port.create.mockRejectedValueOnce(Error('Lost'));
  await expect(ctl.sendCreation(view)).rejects.toThrow();
  const network = vi.spyOn(apiClient, 'request').mockRejectedValue(Error('Unexpected replay'));
  await mutationQueue.flush();
  expect(network).not.toHaveBeenCalled();
  expect(await counts()).toEqual([1, 1]);
});
it.each(['original-format', 'event-hash', 'chain-link', 'sequence-gap', 'unknown-payload', 'orphan-event'] as const)(
  'preserves and exports %s while refusing new interpretation or execution',
  async (kind) => {
    const { view } = await prepared(true);
    port.create.mockRejectedValueOnce(Error('Lost'));
    await expect(ctl.sendCreation(view)).rejects.toThrow();
    const event = (await offlineDb.familyNewTripSubmissionEvents.toArray())[0];
    if (kind === 'original-format')
      await offlineDb.familyNewTripSubmissions.update(view.original.id, { format: 'future' as never });
    if (kind === 'event-hash')
      await offlineDb.familyNewTripSubmissionEvents.update(event.id, { sha256: '0'.repeat(64) });
    if (kind === 'chain-link')
      await offlineDb.familyNewTripSubmissionEvents.update(event.id, { previousSha256: '0'.repeat(64) });
    if (kind === 'sequence-gap') await offlineDb.familyNewTripSubmissionEvents.update(event.id, { sequence: 4 });
    if (kind === 'unknown-payload')
      await offlineDb.familyNewTripSubmissionEvents.update(event.id, { payload: { kind: 'future' } as never });
    if (kind === 'orphan-event') await offlineDb.familyNewTripSubmissions.delete(view.original.id);
    await expect(ctl.read()).rejects.toThrow();
    await expect(ctl.sendCreation(view)).rejects.toThrow();
    expect(port.create).toHaveBeenCalledOnce();
    const out = await prepareOriginalWorkExport();
    try {
      const read = readOriginalWorkArchive(Buffer.from(await out.blob.arrayBuffer()));
      expect(read.payload.automatic_replay).toBe(false);
      expect(read.payload.native_version).toBe(23);
      expect(read.data.new_trip_submissions.familyNewTripSubmissionEvents).toHaveLength(1);
    } finally {
      out.dispose();
    }
  }
);
it('the independent v11 reader reconstructs exact originals, attempts and both receipts', async () => {
  const { view } = await prepared(true),
    created = await ctl.sendCreation(view),
    done = await ctl.sendCover(created),
    out = await prepareOriginalWorkExport();
  try {
    const read = readOriginalWorkArchive(Buffer.from(await out.blob.arrayBuffer()));
    const stores = read.data.new_trip_submissions as {
      familyNewTripSubmissions: Array<{ key: string; row: NewTripSubmissionOriginal }>;
      familyNewTripSubmissionEvents: Array<{ key: string; row: NewTripSubmissionEvent }>;
    };
    expect(stores.familyNewTripSubmissions[0]).toEqual({ key: view.original.id, row: view.original });
    expect(stores.familyNewTripSubmissionEvents).toHaveLength(4);
    expect(stores.familyNewTripSubmissionEvents[1].row.payload).toMatchObject({
      kind: 'result',
      response: created.state.creation.acknowledgement,
    });
    expect(stores.familyNewTripSubmissionEvents[3].row.payload).toMatchObject({
      kind: 'result',
      response: done.state.cover.acknowledgement,
    });
  } finally {
    out.dispose();
  }
});
it('the binary package preserves command history alongside more than the inline image allowance', async () => {
  let first: Awaited<ReturnType<typeof saved>> | undefined;
  for (let n = 0; n < 3; n++) {
    const data = new Uint8Array(6 * 1024 * 1024);
    data.set(bytes);
    data[data.length - 1] = n;
    const d = await saved(true, draft(), data);
    if (!first) first = d;
  }
  if (!first) throw Error('Missing owned fixture');
  const view = await ctl.prepare(reference(first), crypto.randomUUID());
  port.create.mockRejectedValueOnce(Error('Lost'));
  await expect(ctl.sendCreation(view)).rejects.toThrow();
  const out = await prepareOriginalWorkExport();
  try {
    expect(out.filename).toBe('family-original-work-v6.ftwork');
    const read = await readOriginalWorkPackage(out.blob);
    expect(read.data).toMatchObject({
      new_trip_submissions: { familyNewTripSubmissions: [{ key: view.original.id, row: view.original }] },
    });
    expect(read.payload.automatic_replay).toBe(false);
  } finally {
    out.dispose();
  }
}, 60000);
it('another source or Family cannot dispatch or read the original private command', async () => {
  await prepared();
  await f.switchTo({ ...source, family_id: crypto.randomUUID() });
  await expect(ctl.read()).rejects.toThrow();
  session = captureWriteSession();
  expect(() =>
    createNewTripSubmissionController(session, { ...scope, family_id: crypto.randomUUID() }, port)
  ).toThrow();
  expect(await readNewTripSubmissions(session)).toEqual([]);
  noRequests();
});

it('a cancelled creation receipt is not accepted as a successful create dispatch', async () => {
  const { view } = await prepared();
  port.create.mockImplementationOnce(async (c) => cancelled(c));
  await expect(ctl.sendCreation(view)).rejects.toThrow();
  expect((await latest()).state.creation.status).toBe('unconfirmed');
});
it('a cancelled image receipt is not accepted as a successful upload dispatch', async () => {
  const { view } = await prepared(true),
    created = await ctl.sendCreation(view);
  port.upload.mockImplementationOnce(async (c) => imageReceipt(c, 'cancelled'));
  await expect(ctl.sendCover(created)).rejects.toThrow();
  expect((await latest()).state.cover.status).toBe('unconfirmed');
});
it('a lost cover-cancellation reply keeps stop intent even after a fresh pending observation', async () => {
  const { view } = await prepared(true),
    created = await ctl.sendCreation(view);
  port.coverOutcome.mockRejectedValueOnce(Error('Lost image stop reply'));
  await expect(ctl.cancelCover(created)).rejects.toThrow();
  const checked = await ctl.inspectCover(await latest());
  expect(checked.state.cover.stopRequested).toBe(true);
  expect(checked.state.cover.retryReady).toBe(false);
  await expect(ctl.sendCover(checked)).rejects.toThrow();
  expect(port.upload).not.toHaveBeenCalled();
  const done = await ctl.cancelCover(checked);
  expect(done.state.cover.status).toBe('cancelled');
  expect(done.state.creation.acknowledgement).toEqual(created.state.creation.acknowledgement);
});

it.each(['cancel', 'withdraw'] as const)(
  'an explicit new submission may reuse the reviewed form after confirmed %s',
  async (kind) => {
    const { draft: d, view } = await prepared(true);
    const stopped = kind === 'cancel' ? await ctl.cancelCreation(view) : await ctl.withdraw(view);
    expect(['cancelled', 'withdrawn']).toContain(stopped.state.creation.status);
    const next = await ctl.prepare(reference(d), crypto.randomUUID());
    expect(next.original.command.fields).toEqual(view.original.command.fields);
    expect(next.original.command.cover).toEqual(view.original.command.cover);
    expect(next.original.id).not.toBe(view.original.id);
    expect(next.original.draftRevision).toBe(view.original.draftRevision);
    expect((await readNewTripSubmissions(session)).map((v) => v.original.id).sort()).toEqual(
      [view.original.id, next.original.id].sort()
    );
    expect(await offlineDb.familyNewTripDraftImages.count()).toBe(1);
    await expect(ctl.prepare(reference(d), crypto.randomUUID())).rejects.toThrow();
  }
);
