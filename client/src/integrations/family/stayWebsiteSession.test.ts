import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { stayTestId as id, stayWebsiteFixture } from '../../../tests/helpers/familyStayManagement';
import { resetOfflineTestDatabase } from '../../../tests/helpers/offlineDb';
import { resetAllStores } from '../../../tests/helpers/store';
import { installTestLocks } from '../../../tests/helpers/webLocks';
import api from '../../api/client';
import { clearAll, deleteCurrentUserDb, invalidateOfflineSession, offlineDb, reopenForUser } from '../../db/offlineDb';
import { originalCommandDomains, originalCommandMetadata } from '../../db/originalCommandArchive';
import { isSupportedMutationFormat } from '../../db/queueFormat';
import { useTripStore } from '../../store/tripStore';
import { setAuthed } from '../../sync/authGate';
import { mutationQueue } from '../../sync/mutationQueue';
import { _resetNetworkMode, setForcedOffline } from '../../sync/networkMode';
import { installFamilyCommandRetention } from '../../sync/retainedCommand';
import { prepareRetainedWorkExport } from '../../sync/retainedRecovery';
import { captureWriteSession } from '../../sync/writeSession';
import { FamilyFrontendRepository, type FamilySession } from './repository';
import { createStayManagementHandler } from './stayManagementHandler';
import {
  checkedStayOutcome,
  checkedStayReceipt,
  isStayReview,
  type StayManagementOriginal,
} from './stayManagementProtocol';
import { parseStayManagementRow, stayManagementArchiveSnapshot } from './stayManagementQueue';
import { createStayManagementRecovery } from './stayManagementRecovery';
import { createStayWebsiteSession } from './stayWebsiteSession';
import { createFamilyAxiosAdapter } from './transport';

const rpc = vi.fn<(name: string, args: Record<string, unknown>) => Promise<unknown>>(),
  adapter = api.defaults.adapter;
let fixture: ReturnType<typeof stayWebsiteFixture>,
  repo: FamilyFrontendRepository,
  actor: FamilySession,
  source: string,
  sid: string,
  native: number,
  disposed: boolean,
  loseSave: boolean,
  blockReview: boolean,
  loseCancel: boolean,
  failRead: boolean,
  stop: () => void;
const originals = new Map<string, StayManagementOriginal>(),
  statuses = new Map<string, string>();
function required<T>(value: T | null | undefined): T {
  if (value == null) throw new Error('Expected fixture value');
  return value;
}
const auth = async () => ({ user_id: actor.userId, session_id: sid });
const scope = () => ({ ...fixture.scope, session_id: sid });
const rows = () => offlineDb.mutationQueue.toArray();
const journal = () => stayManagementArchiveSnapshot(captureWriteSession());
const calls = (name: string) => rpc.mock.calls.filter(([n]) => n === name);
const open = () =>
  createStayWebsiteSession(repo, fixture.scope.trip_id, {
    qualified: true,
    source: () => source,
    disposed: () => disposed,
    auth,
  });
function ack(p: StayManagementOriginal, status = statuses.get(p.command.operation_id) ?? 'committed'): unknown {
  if (p.kind === 'create')
    return {
      format: 'family.stay-create-receipt.v1',
      operation_id: p.command.operation_id,
      trip_id: p.command.scope.trip_id,
      stay_id: p.command.stay.id,
      reservation_id: p.command.booking?.id ?? null,
      arrival_visit_id: p.command.arrival?.id ?? null,
      status,
      read_current_required: true,
    };
  if (p.kind === 'change')
    return {
      format: 'family.stay-change-receipt.v1',
      operation_id: p.command.operation_id,
      trip_id: p.command.scope.trip_id,
      stay_id: p.command.stay_id,
      action: p.command.action,
      status,
      changed: status === 'committed',
      read_current_required: true,
    };
  const proposal = required(originals.get(p.command.proposal_id));
  return ack(proposal, p.command.accept ? 'committed' : 'rejected');
}
function out(p: StayManagementOriginal) {
  const c = p.command,
    status = statuses.get(c.operation_id) ?? 'unknown';
  return {
    format:
      p.kind === 'create'
        ? 'family.stay-create-outcome.v1'
        : p.kind === 'change'
          ? 'family.stay-change-outcome.v1'
          : p.kind === 'review_creation'
            ? 'family.stay-create-review-outcome.v2'
            : 'family.stay-change-review-outcome.v2',
    current_scope: scope(),
    operation_id: c.operation_id,
    ...(p.kind === 'create' || p.kind === 'change'
      ? { trip_id: c.scope.trip_id, stay_id: p.kind === 'create' ? p.command.stay.id : p.command.stay_id }
      : { proposal_id: p.command.proposal_id }),
    status,
    acknowledgement: ['unknown', 'superseded', 'cancelled'].includes(status) ? null : ack(p, status),
  };
}
function view() {
  const proposals = [...originals.values()].filter(
    (p) => !isStayReview(p) && 'publication' in p.command && p.command.publication === 'propose'
  );
  const proposal = (p: StayManagementOriginal) => ({
    id: p.command.operation_id,
    command_sha256: 'd'.repeat(64),
    author_person_id: actor.personId,
    operation_id: p.command.operation_id,
    status: statuses.get(p.command.operation_id),
    can_review: statuses.get(p.command.operation_id) === 'proposed',
    resolution: null,
    intent:
      p.kind === 'create'
        ? fixture.intent
        : {
            publication: 'propose',
            stay_id: fixture.intent.stay.id,
            action: 'save',
            payload: {
              target: fixture.intent.stay,
              booking: { kind: 'retain' },
              arrival: { policy: 'preserve', visit_id: id(50) },
            },
          },
  });
  return {
    ...fixture.view,
    scope: scope(),
    creation_proposals: proposals.filter((p) => p.kind === 'create').map(proposal),
    change_proposals: proposals.filter((p) => p.kind === 'change').map(proposal),
  };
}
beforeEach(async () => {
  resetAllStores();
  await resetOfflineTestDatabase();
  installTestLocks();
  _resetNetworkMode();
  setAuthed(true);
  fixture = stayWebsiteFixture();
  source = fixture.packet.source_url;
  sid = fixture.scope.session_id;
  disposed = loseSave = loseCancel = failRead = blockReview = false;
  originals.clear();
  statuses.clear();
  actor = {
    userId: fixture.scope.user_id,
    familyId: fixture.scope.family_id,
    personId: fixture.scope.person_id,
    user: { username: 'Synthetic stay', email: 'stay@fixture.invalid', avatar_url: null, created_at: '2026-01-01' },
  };
  repo = new FamilyFrontendRepository(
    async () => actor,
    undefined,
    () => ({ userId: actor.userId, familyId: actor.familyId, personId: actor.personId, source })
  );
  await repo.session();
  native = (await repo.views()).ids.register('trip', fixture.scope.trip_id);
  useTripStore.setState({ trip: { id: native, title: 'Synthetic stay' } as never });
  rpc.mockReset().mockImplementation(async (name, args) => {
    if (name === 'get_family_stay_management_view_v1') {
      if (failRead) throw new Error('Read interrupted');
      return view();
    }
    if (name === 'get_family_stay_creation_context_v1') return { ...fixture.createContext, scope: scope() };
    if (name === 'get_family_stay_change_context_v1')
      return { ...fixture.changeContext, scope: scope(), selection: args.p_selection };
    const command = args.p_command as StayManagementOriginal['command'];
    const kind =
      command.format === 'family.stay-create.v1'
        ? 'create'
        : command.format === 'family.stay-change.v1'
          ? 'change'
          : command.format === 'family.stay-create-review.v1'
            ? 'review_creation'
            : 'review_change';
    const p = { ...fixture.packet, kind, command } as StayManagementOriginal;
    if (name.startsWith('get_')) {
      if (args.p_cancel === true && ['unknown', 'proposed'].includes(statuses.get(command.operation_id) ?? 'unknown')) {
        statuses.set(command.operation_id, 'cancelled');
        if (loseCancel) {
          loseCancel = false;
          throw new Error('Lost cancellation');
        }
      }
      return out(p);
    }
    if (blockReview && isStayReview(p)) throw new Error('Review not sent');
    originals.set(command.operation_id, p);
    statuses.set(
      command.operation_id,
      'publication' in command && command.publication === 'propose' ? 'proposed' : 'committed'
    );
    if (p.kind === 'review_creation' || p.kind === 'review_change')
      statuses.set(p.command.proposal_id, p.command.accept ? 'committed' : 'rejected');
    if (loseSave) {
      loseSave = false;
      throw new Error('Lost acknowledgement');
    }
    return ack(p);
  });
  api.defaults.adapter = createFamilyAxiosAdapter(
    createStayManagementHandler(repo, { source: () => source, rpc, auth })
  );
  stop = installFamilyCommandRetention();
});
afterEach(async () => {
  stop();
  api.defaults.adapter = adapter;
  _resetNetworkMode();
  setAuthed(false);
  vi.restoreAllMocks();
  await resetOfflineTestDatabase();
});
const create = async () => (await open()).openCreate(fixture.intent.stay.location_id, true);
async function pending(commit = false) {
  const f = await create();
  if (commit) loseSave = true;
  else rpc.mockRejectedValueOnce(new Error('Offline before outcome'));
  await expect(f.submit(fixture.intent)).rejects.toThrow();
  return (await rows())[0];
}
it('retains before send, joins submissions, preserves undated intent and reads current without native cache writes', async () => {
  const f = await create(),
    before = useTripStore.getState();
  const [a, b] = await Promise.all([f.submit(fixture.intent), f.submit(fixture.intent)]);
  expect(a).toEqual(b);
  expect(a.status).toBe('committed');
  expect(calls('create_family_stay_companions_v1')).toHaveLength(1);
  expect(await rows()).toEqual([]);
  expect((await journal()).entries).toHaveLength(1);
  const original = parseStayManagementRow((await journal()).entries[0].row);
  expect(original.command).toMatchObject(fixture.intent);
  expect(useTripStore.getState()).toBe(before);
});
it('recovers a lost commit without creating a second stay or fetching another context', async () => {
  const row = await pending(true),
    count = calls('get_family_stay_creation_context_v1').length;
  invalidateOfflineSession();
  const manager = await open(),
    recovered = await manager.recover(row);
  expect((await recovered.retry()).status).toBe('committed');
  expect(calls('create_family_stay_companions_v1')).toHaveLength(1);
  expect(calls('get_family_stay_creation_context_v1')).toHaveLength(count);
  expect((await journal()).entries[0].row).toEqual(row);
});
it('retains a proposed original for withdrawal without blocking new unrelated dispatches', async () => {
  const manager = await open(),
    f = await manager.openCreate(fixture.intent.stay.location_id, true);
  expect((await f.submit({ ...fixture.intent, publication: 'propose' })).status).toBe('proposed');
  expect(await rows()).toEqual([]);
  const [row] = await manager.retained();
  expect(row).toBeDefined();
  expect((await (await manager.recover(row)).cancel()).status).toBe('cancelled');
  expect((await journal()).entries[0].row).toEqual(row);
  expect(await manager.retained()).toEqual([]);
});
it.each(['review_creation', 'review_change'] as const)(
  'retains and verifies %s decisions independently of the author operation',
  async (kind) => {
    const manager = await open();
    if (kind === 'review_creation')
      await (
        await manager.openCreate(fixture.intent.stay.location_id, true)
      ).submit({ ...fixture.intent, publication: 'propose' });
    else
      await (
        await manager.openChange(fixture.intent.stay.id, fixture.changeContext.selection)
      ).submit({
        publication: 'propose',
        stay_id: fixture.intent.stay.id,
        action: 'save',
        payload: {
          target: fixture.intent.stay,
          booking: { kind: 'retain' },
          arrival: { policy: 'preserve', visit_id: id(50) },
        },
      });
    const proposal = [...originals.keys()][0],
      f = await manager.openReview(kind, proposal);
    const result = await f.submit({ accept: false, note: 'Keep current plan' });
    expect(result.status).toBe('committed');
    expect(statuses.get(proposal)).toBe('rejected');
    const reviewRow = required((await journal()).entries.find((e) => e.id !== proposal)).row;
    expect(parseStayManagementRow(reviewRow).kind).toBe(kind);
    expect((await (await manager.recover(reviewRow)).cancel()).status).toBe('committed');
  }
);
it('finishes a lost cancellation after reload without ever sending the original', async () => {
  const row = await pending();
  loseCancel = true;
  await expect((await (await open()).recover(row)).cancel()).rejects.toThrow();
  expect((await journal()).entries[0].state).toBe('pending');
  invalidateOfflineSession();
  expect((await (await (await open()).recover(row)).retry()).status).toBe('cancelled');
  expect(calls('create_family_stay_companions_v1')).toHaveLength(0);
  expect(await rows()).toEqual([]);
});
it('lets a successor sign-in inspect or cancel, but never execute the unknown original', async () => {
  const row = await pending();
  sid = id(70);
  const task = await (await open()).recover(row);
  expect((await task.check()).status).toBe('unknown');
  await expect(task.retry()).rejects.toThrow('earlier sign-in');
  expect((await task.cancel()).status).toBe('cancelled');
  expect(calls('create_family_stay_companions_v1')).toHaveLength(0);
});
it.each(['publication', 'notes', 'companions'] as const)('never changes retained %s on retry', async (kind) => {
  const f = await create();
  loseSave = true;
  await expect(f.submit(fixture.intent)).rejects.toThrow();
  const row = (await rows())[0],
    changed = structuredClone(fixture.intent);
  if (kind === 'publication') changed.publication = 'propose';
  if (kind === 'notes') changed.stay.notes = 'Replacement';
  if (kind === 'companions') changed.arrival = null;
  await expect(f.submit(changed)).rejects.toThrow('original lodging save');
  expect((await rows())[0]).toEqual(row);
});
it('keeps exact originals opaque to generic queue replay and account cleanup', async () => {
  await reopenForUser(actor.userId);
  const row = await pending();
  expect(isSupportedMutationFormat(row)).toBe(false);
  await mutationQueue.flush();
  expect((await rows())[0].body).toEqual(row.body);
  await expect(clearAll()).rejects.toThrow();
  expect(JSON.parse(await (await prepareRetainedWorkExport()).blob.text()).rows[0].body).toEqual(row.body);
  await deleteCurrentUserDb();
  await reopenForUser(actor.userId);
  expect((await rows())[0]).toEqual(row);
});
it.each(['source', 'actor', 'layer', 'offline', 'closed', 'trip', 'signout', 'sid'] as const)(
  'retires a form after %s changes',
  async (kind) => {
    const manager = await open(),
      f = await manager.openCreate(fixture.intent.stay.location_id, true);
    if (kind === 'source') source = 'https://other.invalid';
    if (kind === 'actor') actor = { ...actor, personId: id(80) };
    if (kind === 'layer') repo.setLayer(fixture.scope.trip_id, 'myDraft');
    if (kind === 'offline') setForcedOffline(true);
    if (kind === 'closed') f.close();
    if (kind === 'trip') useTripStore.setState({ trip: { id: native + 1 } as never });
    if (kind === 'signout') invalidateOfflineSession();
    if (kind === 'sid') sid = id(71);
    await expect(f.submit(fixture.intent)).rejects.toThrow();
    expect(await rows()).toEqual([]);
    expect(calls('create_family_stay_companions_v1')).toHaveLength(0);
  }
);
it.each(['source', 'header', 'path', 'query', 'base', 'session'] as const)(
  'refuses mismatched HTTP %s before any SDK command',
  async (kind) => {
    const row = await pending(),
      p = parseStayManagementRow(row),
      headers: Record<string, string> = { 'X-Idempotency-Key': row.id };
    let url = row.url;
    if (kind === 'source') p.source_url = 'https://other.invalid';
    if (kind === 'header') headers['X-Idempotency-Key'] = id(91);
    if (kind === 'path') url = url.replace(fixture.scope.trip_id, id(92));
    if (kind === 'query') url += '?unexpected=1';
    if (kind === 'base') headers['X-Base-Updated-At'] = 'unexpected';
    if (kind === 'session') sid = id(93);
    rpc.mockClear();
    await expect(api.post(url, p, { headers })).rejects.toThrow();
    expect(rpc).not.toHaveBeenCalled();
  }
);
it.each(['booking', 'arrival', 'stay', 'operation', 'trip'] as const)('refuses a wrong %s receipt', (kind) => {
  const p = fixture.packet,
    a = ack(p) as Record<string, unknown>;
  a[kind === 'booking' ? 'reservation_id' : kind === 'arrival' ? 'arrival_visit_id' : kind + '_id'] = id(99);
  expect(() => checkedStayReceipt(p, a)).toThrow();
});
it('rejects an outcome for another proposal even when its author acknowledgement looks valid', () => {
  const p = {
    ...fixture.packet,
    kind: 'review_creation',
    command: {
      format: 'family.stay-create-review.v1',
      operation_id: id(90),
      scope: fixture.scope,
      proposal_id: id(91),
      command_sha256: 'd'.repeat(64),
      accept: true,
      note: null,
    },
  } as StayManagementOriginal;
  expect(() =>
    checkedStayOutcome(p, {
      format: 'family.stay-create-review-outcome.v2',
      current_scope: fixture.scope,
      operation_id: id(90),
      proposal_id: id(92),
      status: 'committed',
      acknowledgement: ack(fixture.packet),
    })
  ).toThrow();
});
it('preserves earlier journal domains and never downgrades the new version', async () => {
  await offlineDb.syncMeta.put(originalCommandMetadata(undefined, 'transport_conversion', []));
  await (await create()).submit(fixture.intent);
  const before = await offlineDb.syncMeta.get(-4),
    after = originalCommandMetadata(before, 'transport_document', []);
  expect((after.familyBookingCreationArchive as { format: string }).format).toBe('family.original-command-archive.v5');
  expect(originalCommandDomains(after)?.stay_management).toEqual(originalCommandDomains(before)?.stay_management);
});
it('retries only current reading after a committed save refresh fails', async () => {
  const f = await create();
  failRead = true;
  await expect(f.submit(fixture.intent)).rejects.toThrow();
  failRead = false;
  expect((await f.submit(fixture.intent)).status).toBe('committed');
  expect(calls('create_family_stay_companions_v1')).toHaveLength(1);
  expect((await journal()).entries).toHaveLength(1);
});
it('refuses missing explicit qualification without reading or retaining work', async () => {
  await expect(createStayWebsiteSession(repo, fixture.scope.trip_id)).rejects.toThrow();
  expect(rpc).not.toHaveBeenCalled();
});
it('rejects a replaced retained row without dispatching or removing it', async () => {
  const row = await pending();
  await offlineDb.mutationQueue.update(row.id, { body: { ...(row.body as object), hidden: true } });
  rpc.mockClear();
  await expect(createStayManagementRecovery(repo, (await rows())[0], { source: () => source, auth })).rejects.toThrow();
  expect(rpc).not.toHaveBeenCalled();
  expect(await rows()).toHaveLength(1);
});
it.each(['save', 'restore', 'trash'] as const)(
  'retains the full %s action and independent companion decisions',
  async (action) => {
    const selection =
      action === 'trash'
        ? { location_id: null, booking: { kind: 'retain' } }
        : { location_id: fixture.intent.stay.location_id, booking: { kind: 'set', reservation_id: null } };
    const manager = await open(),
      f = await manager.openChange(fixture.intent.stay.id, selection);
    const value = {
      publication: 'direct',
      stay_id: fixture.intent.stay.id,
      action,
      payload:
        action === 'trash'
          ? { keep_stop: true }
          : {
              target: fixture.intent.stay,
              booking: selection.booking,
              arrival: { policy: 'release', visit_id: id(65) },
            },
    };
    expect((await f.submit(value)).status).toBe('committed');
    const original = parseStayManagementRow((await journal()).entries[0].row);
    expect(original.kind).toBe('change');
    expect(original.command).toMatchObject(value);
    expect(calls('change_family_stay_v1')).toHaveLength(1);
    expect(calls('get_family_stay_command_context_v1')).toHaveLength(0);
  }
);
it('holds late responses after source and account changes without clearing the original', async () => {
  const f = await create(),
    impl = required(rpc.getMockImplementation());
  rpc.mockImplementation(async (name, args) => {
    const value = await impl(name, args);
    if (name === 'create_family_stay_companions_v1') source = 'https://other.invalid';
    return value;
  });
  await expect(f.submit(fixture.intent)).rejects.toThrow();
  source = fixture.packet.source_url;
  expect(await rows()).toHaveLength(1);
  expect((await journal()).entries).toEqual([]);
});
it.each(['direct', 'propose'] as const)(
  'refuses a submission acknowledgement that changes explicit %s publication',
  async (publication) => {
    const f = await create(),
      impl = required(rpc.getMockImplementation());
    rpc.mockImplementation(async (name, args) => {
      const value = await impl(name, args);
      if (name === 'create_family_stay_companions_v1')
        return { ...(value as object), status: publication === 'direct' ? 'proposed' : 'committed' };
      return value;
    });
    await expect(f.submit({ ...fixture.intent, publication })).rejects.toThrow('Direct or Propose');
    expect(await rows()).toHaveLength(1);
    expect((await journal()).entries).toEqual([]);
  }
);
it('recovers a lost change receipt in a successor session without resending or changing hotel intent', async () => {
  const manager = await open(),
    f = await manager.openChange(fixture.intent.stay.id, fixture.changeContext.selection);
  loseSave = true;
  const value = {
    publication: 'direct',
    stay_id: fixture.intent.stay.id,
    action: 'save',
    payload: {
      target: fixture.intent.stay,
      booking: { kind: 'retain' },
      arrival: { policy: 'preserve', visit_id: id(65) },
    },
  };
  await expect(f.submit(value)).rejects.toThrow();
  const row = (await rows())[0];
  sid = id(74);
  expect((await (await (await open()).recover(row)).retry()).status).toBe('committed');
  expect(calls('change_family_stay_v1')).toHaveLength(1);
  expect((await journal()).entries[0].row).toEqual(row);
});
it('recovers the exact lost review decision after a new login without another review or proposal read', async () => {
  const manager = await open();
  await (
    await manager.openCreate(fixture.intent.stay.location_id, true)
  ).submit({ ...fixture.intent, publication: 'propose' });
  const proposal = [...originals.keys()][0],
    f = await manager.openReview('review_creation', proposal);
  loseSave = true;
  await expect(f.submit({ accept: false, note: 'Original decision' })).rejects.toThrow();
  const row = (await rows())[0];
  sid = id(75);
  const reads = calls('get_family_stay_management_view_v1').length;
  expect((await (await (await open()).recover(row)).check()).status).toBe('committed');
  expect(calls('review_family_stay_creation_v1')).toHaveLength(1);
  expect(calls('get_family_stay_management_view_v1')).toHaveLength(reads);
});
it('resumes an armed cancellation that failed before the server saw it', async () => {
  const row = await pending(),
    impl = required(rpc.getMockImplementation());
  let interrupted = false;
  rpc.mockImplementation(async (name, args) => {
    if (args.p_cancel === true && !interrupted) {
      interrupted = true;
      throw new Error('Not sent');
    }
    return impl(name, args);
  });
  await expect((await (await open()).recover(row)).cancel()).rejects.toThrow();
  expect((await journal()).entries[0].state).toBe('pending');
  expect((await (await (await open()).recover(row)).retry()).status).toBe('cancelled');
  expect(calls('create_family_stay_companions_v1')).toHaveLength(0);
});

async function unsentReview(kind: 'review_creation' | 'review_change') {
  const manager = await open();
  if (kind === 'review_creation')
    await (
      await manager.openCreate(fixture.intent.stay.location_id, true)
    ).submit({ ...fixture.intent, publication: 'propose' });
  else
    await (
      await manager.openChange(fixture.intent.stay.id, fixture.changeContext.selection)
    ).submit({
      publication: 'propose',
      stay_id: fixture.intent.stay.id,
      action: 'save',
      payload: {
        target: fixture.intent.stay,
        booking: { kind: 'retain' },
        arrival: { policy: 'preserve', visit_id: id(50) },
      },
    });
  const proposal = [...originals.keys()][0];
  blockReview = true;
  await expect(
    (await manager.openReview(kind, proposal)).submit({ accept: true, note: 'Original review attempt' })
  ).rejects.toThrow('Review not sent');
  blockReview = false;
  return { row: (await rows())[0], proposal };
}
it.each(['review_creation', 'review_change'] as const)(
  'a sole reviewer can cancel an unsent %s after a successor sign-in and submit a fresh review',
  async (kind) => {
    const { row, proposal } = await unsentReview(kind);
    const exact = structuredClone(row);
    sid = id(70);
    const task = await (await open()).recover(row);
    expect((await task.check()).status).toBe('unknown');
    await expect(task.retry()).rejects.toThrow('earlier sign-in');
    const sent = calls(
      kind === 'review_creation' ? 'review_family_stay_creation_v1' : 'review_family_stay_change_v1'
    ).length;
    expect((await task.cancel()).status).toBe('cancelled');
    expect(
      calls(kind === 'review_creation' ? 'review_family_stay_creation_v1' : 'review_family_stay_change_v1')
    ).toHaveLength(sent);
    expect(await rows()).toEqual([]);
    expect((await journal()).entries.find((e) => e.id === row.id)?.row).toEqual(exact);
    expect(statuses.get(proposal)).toBe('proposed');
    const fresh = await (await open()).openReview(kind, proposal);
    expect((await fresh.submit({ accept: false, note: 'Fresh decision after discussion' })).status).toBe('committed');
    expect(statuses.get(proposal)).toBe('rejected');
  }
);
it.each(['review_creation', 'review_change'] as const)(
  'lost %s cancellation resumes after reload and a new sign-in without executing the review',
  async (kind) => {
    const { row, proposal } = await unsentReview(kind);
    loseCancel = true;
    await expect((await (await open()).recover(row)).cancel()).rejects.toThrow('Lost cancellation');
    expect((await journal()).entries.find((e) => e.id === row.id)?.state).toBe('pending');
    invalidateOfflineSession();
    sid = id(70);
    const sent = calls(
      kind === 'review_creation' ? 'review_family_stay_creation_v1' : 'review_family_stay_change_v1'
    ).length;
    expect((await (await (await open()).recover(row)).retry()).status).toBe('cancelled');
    expect(
      calls(kind === 'review_creation' ? 'review_family_stay_creation_v1' : 'review_family_stay_change_v1')
    ).toHaveLength(sent);
    expect(statuses.get(proposal)).toBe('proposed');
    expect(await rows()).toEqual([]);
  }
);
