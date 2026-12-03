import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import * as older from '../../../tests/fixtures/originalCommandArchive-fecd81c';
import wire from '../../../tests/helpers/fixtures/bookingConversionJournals.json';
import { resetOfflineTestDatabase } from '../../../tests/helpers/offlineDb';
import { resetAllStores } from '../../../tests/helpers/store';
import { installTestLocks } from '../../../tests/helpers/webLocks';
import api from '../../api/client';
import { clearAll, offlineDb } from '../../db/offlineDb';
import {
  ORIGINAL_COMMAND_ARCHIVE_KEY,
  originalCommandDomains,
  originalCommandMetadata,
} from '../../db/originalCommandArchive';
import { isSupportedMutationFormat } from '../../db/queueFormat';
import { useTripStore } from '../../store/tripStore';
import { setAuthed } from '../../sync/authGate';
import { _resetNetworkMode, setForcedOffline } from '../../sync/networkMode';
import { installFamilyCommandRetention } from '../../sync/retainedCommand';
import { captureWriteSession } from '../../sync/writeSession';
import { bookingConversionContext } from './bookingConversionContextContract';
import { bookingConversionIntent } from './bookingConversionUnitContract';
import { bookingReviewWorkspaceView } from './bookingReviewWorkspaceContract';
import { createBookingUnitHandler } from './bookingUnitHandler';
import { bookingUnitArchiveSnapshot, parseBookingUnitRow, retainBookingUnit } from './bookingUnitQueue';
import { createBookingUnitRecovery } from './bookingUnitRecovery';
import { bookingUnitReviewIntent, checkedBookingUnitReviewOutcome } from './bookingUnitReviewContract';
import { createBookingUnitReviewHandler } from './bookingUnitReviewHandler';
import {
  bookingUnitReviewArchiveSnapshot,
  parseBookingUnitReviewRow,
  retainBookingUnitReview,
} from './bookingUnitReviewQueue';
import { createBookingUnitReviewRecovery } from './bookingUnitReviewRecovery';
import { familyBookingUnitReviewRepo } from './bookingUnitReviewTransport';
import { familyBookingUnitRepo } from './bookingUnitTransport';
import { bookingUnitGeneration, bookingUnitOriginal } from './bookingUnitVersions';
import { NOT_HANDLED } from './listHandler';
import { FamilyFrontendRepository, type FamilySession } from './repository';
import { createFamilyAxiosAdapter } from './transport';

const adapter = api.defaults.adapter,
  source = 'https://fixture.invalid';
const scope = wire.direct.scope;
let repo: FamilyFrontendRepository, actor: FamilySession, sid: string, native: number;
let sent: boolean, loseSave: boolean, disposed: boolean, stop: () => void;
let reviewMode: boolean;
const rpc = vi.fn<(name: string, args: Record<string, unknown>) => Promise<unknown>>();
const auth = async () => ({ user_id: actor.userId, session_id: sid });
const context = () => ({ source: () => source, disposed: () => disposed, auth });
const intent = () =>
  bookingConversionIntent.parse({ format: 'family.booking-unit-intent.v6', source_url: source, command: wire.direct });
const review = () =>
  bookingUnitReviewIntent.parse({
    format: 'family.booking-unit-review-intent.v6',
    protocol: 'family.booking-unit.v6',
    source_url: source,
    command: wire.review_command,
    booking: {
      operation_id: wire.proposal.operation_id,
      reservation_id: wire.proposal.reservation_id,
      action: 'update',
    },
  });
async function select(s = scope) {
  actor = {
    userId: s.user_id,
    familyId: s.family_id,
    personId: s.person_id,
    user: {
      username: 'Synthetic journal actor',
      email: 'journal@fixture.invalid',
      avatar_url: null,
      created_at: '2026-01-01',
    },
  };
  sid = s.session_id;
  repo = new FamilyFrontendRepository(
    async () => actor,
    undefined,
    () => ({ userId: actor.userId, familyId: actor.familyId, personId: actor.personId, source })
  );
  await repo.session();
  native = (await repo.views()).ids.register('trip', s.trip_id);
  useTripStore.setState({ trip: { id: native, title: 'Synthetic conversion Trip' } as never });
  const options = { source: () => source, rpc, auth };
  const unit = createBookingUnitHandler(repo, options),
    handler = createBookingUnitReviewHandler(repo, options);
  api.defaults.adapter = createFamilyAxiosAdapter(async (request) => {
    const value = await unit(request);
    return value === NOT_HANDLED ? handler(request) : value;
  });
}
beforeEach(async () => {
  resetAllStores();
  await resetOfflineTestDatabase();
  installTestLocks();
  _resetNetworkMode();
  setAuthed(true);
  Object.defineProperty(navigator, 'onLine', { value: true, writable: true, configurable: true });
  sent = loseSave = disposed = reviewMode = false;
  await select();
  rpc.mockReset().mockImplementation(async (name) => {
    if (name === 'get_family_booking_unit_context_v6') return structuredClone(wire.hotel_context);
    if (name === 'get_family_booking_unit_review_view_v6') return structuredClone(wire.mixed_owner);
    if (name === 'save_family_booking_unit_v6' || name === 'review_family_booking_unit_v6') {
      sent = true;
      if (loseSave) {
        loseSave = false;
        throw new Error('Synthetic lost response');
      }
      return structuredClone(reviewMode ? wire.review_ack : wire.direct_ack);
    }
    if (name === 'get_family_booking_unit_outcome_v6')
      return {
        ...wire.direct_outcome,
        current_scope: {
          ...wire.direct_outcome.current_scope,
          session_id: sid,
        },
        status: sent ? 'committed' : 'unknown',
        acknowledgement: sent ? wire.direct_ack : null,
      };
    if (name === 'get_family_booking_unit_review_outcome_v6')
      return {
        ...wire.review_outcome,
        current_scope: { ...wire.review_outcome.current_scope, session_id: sid },
        status: sent ? 'committed' : 'unknown',
        acknowledgement: sent ? wire.review_ack : null,
      };
    throw new Error('Unexpected protocol ' + name);
  });
  stop = installFamilyCommandRetention();
});
afterEach(() => {
  stop();
  disposed = true;
  api.defaults.adapter = adapter;
  setAuthed(false);
  _resetNetworkMode();
  vi.restoreAllMocks();
});

it.each(['hotel_context', 'ordinary_context', 'timed_hotel_context', 'proposal_context'] as const)(
  'validates actual %s',
  (key) => expect(bookingConversionContext.parse(wire[key])).toEqual(wire[key])
);
it.each(['mixed_owner', 'mixed_author', 'no_review_authority'] as const)('validates actual mixed review %s', (key) =>
  expect(bookingReviewWorkspaceView.parse(wire[key])).toEqual(wire[key])
);
it('refuses mixed views with missing current state, identity collisions or a leaked author original', () => {
  const incomplete = structuredClone(wire.mixed_owner);
  incomplete.current.pop();
  expect(bookingReviewWorkspaceView.safeParse(incomplete).success).toBe(false);
  const collision = structuredClone(wire.mixed_owner);
  const q = collision.proposals.find((p) => p.protocol === 'family.booking-unit.v6');
  if (!q) throw new Error('Missing synthetic conversion proposal');
  q.operation_id = q.intent.reservation_id;
  expect(bookingReviewWorkspaceView.safeParse(collision).success).toBe(false);
  const leaked = structuredClone(wire.mixed_owner);
  const leakedProposal = leaked.proposals.find((p) => p.protocol === 'family.booking-unit.v6');
  if (!leakedProposal) throw new Error('Missing synthetic conversion proposal');
  leakedProposal.own_original = structuredClone(wire.proposal);
  expect(bookingReviewWorkspaceView.safeParse(leaked).success).toBe(false);
});
it('refuses incomplete references, foreign identities and clock changes in actual context', () => {
  for (const patch of [{ reservation_id: wire.direct.operation_id }, { location_impacts: [] }, { action: 'create' }])
    expect(bookingConversionContext.safeParse({ ...wire.hotel_context, ...patch }).success).toBe(false);
  const c = structuredClone(wire.timed_hotel_context);
  c.state.booking.record.starts_at = null;
  expect(bookingConversionContext.safeParse(c).success).toBe(false);
});
it('requires exact v6 generation and new command grammar', () => {
  const p = intent();
  expect(bookingUnitOriginal.parse(p)).toEqual(p);
  expect(bookingUnitGeneration(p)).toBe(6);
  expect(bookingUnitOriginal.safeParse({ ...p, format: 'family.booking-unit-intent.v5' }).success).toBe(false);
});
it('requires an update original and v2 outcome wire contract for a conversion review', () => {
  const p = review();
  expect(bookingUnitReviewIntent.safeParse({ ...p, booking: { ...p.booking, action: 'create' } }).success).toBe(false);
  expect(() =>
    checkedBookingUnitReviewOutcome(p, { ...wire.review_outcome, format: 'family.booking-unit-review-outcome.v1' })
  ).toThrow();
});
it('dispatches the actual v6 context and refuses a wrong generation without fallback', async () => {
  await select(wire.hotel_context.scope);
  expect(
    await familyBookingUnitRepo.context(
      wire.hotel_context.scope.trip_id,
      wire.hotel_context.reservation_id,
      'update',
      false,
      { conversion: true }
    )
  ).toEqual(wire.hotel_context);
  rpc.mockResolvedValueOnce({ ...wire.hotel_context, format: 'family.booking-unit-context.v5' });
  await expect(
    familyBookingUnitRepo.context(
      wire.hotel_context.scope.trip_id,
      wire.hotel_context.reservation_id,
      'update',
      false,
      { conversion: true }
    )
  ).rejects.toThrow();
  expect(rpc.mock.calls.every(([name]) => name === 'get_family_booking_unit_context_v6')).toBe(true);
});
it('dispatches mixed v6 review views with the exact requested protocol', async () => {
  await select(wire.mixed_owner.scope);
  expect(await familyBookingUnitReviewRepo.view(wire.mixed_owner.scope.trip_id, false, false, false, true)).toEqual(
    wire.mixed_owner
  );
});
it('rejects a conversion creation request before either transport path calls the server', async () => {
  await expect(
    familyBookingUnitRepo.context(scope.trip_id, wire.direct.reservation_id, 'create', false, { conversion: true })
  ).rejects.toThrow('existing');
  await expect(
    api.post(`/trips/${scope.trip_id}/family/booking-unit/context`, {
      reservation_id: wire.direct.reservation_id,
      action: 'create',
      protocol: 'family.booking-unit.v6',
    })
  ).rejects.toThrow('existing');
  expect(rpc).not.toHaveBeenCalled();
});
it('retains a v6 command in schema17 and a sticky v9 archive older clients cannot rewrite', async () => {
  const p = intent(),
    row = await retainBookingUnit(captureWriteSession(), p, native);
  expect(row.schemaVersion).toBe(17);
  expect(parseBookingUnitRow(row)).toEqual(p);
  expect(isSupportedMutationFormat(row)).toBe(false);
  const meta = (await bookingUnitArchiveSnapshot(captureWriteSession())).meta;
  // A pending live row gains its journal entry only on explicit cancellation/final proof.
  const v9 = originalCommandMetadata(meta, 'booking_units', [
    { id: row.id, row, row_sha256: 'a'.repeat(64), state: 'pending', proof: null },
  ]);
  expect((v9.familyBookingCreationArchive as { format: string }).format).toBe('family.original-command-archive.v9');
  expect(older.originalCommandDomains(v9)).toBeNull();
  expect(() => older.originalCommandMetadata(v9, 'booking_units', [])).toThrow('unsupported');
  const cleared = originalCommandMetadata(v9, 'booking_units', []);
  expect((cleared.familyBookingCreationArchive as { format: string }).format).toBe(
    'family.original-command-archive.v9'
  );
  expect(originalCommandDomains(v9)?.booking_units[0].row).toEqual(row);
});
it('refuses a v6 original stamped as an older queue schema', async () => {
  const row = await retainBookingUnit(captureWriteSession(), intent(), native);
  expect(() => parseBookingUnitRow({ ...row, schemaVersion: 15 })).toThrow();
});
it('does not strip other retained domains when conversion work requires a newer archive', async () => {
  const row = await retainBookingUnit(captureWriteSession(), intent(), native);
  const other = {
    id: 'synthetic-older-command',
    row: { ...row, id: 'synthetic-older-command', schemaVersion: 3 },
    row_sha256: 'b'.repeat(64),
    state: 'pending' as const,
    proof: null,
  };
  const prior = originalCommandMetadata(undefined, 'transport_route', [other]);
  const next = originalCommandMetadata(prior, 'booking_units', [
    { id: row.id, row, row_sha256: 'a'.repeat(64), state: 'pending', proof: null },
  ]);
  expect(originalCommandDomains(next)?.transport_route).toEqual([other]);
  const following = originalCommandMetadata(next, 'stay_management', []);
  expect(originalCommandDomains(following)?.booking_units[0].row.body).toEqual(intent());
  expect(originalCommandDomains(following)?.transport_route).toEqual([other]);
  expect(older.originalCommandDomains(following)).toBeNull();
});
it('retries one exact original and finalizes only its durable v6 outcome', async () => {
  const p = intent(),
    row = await retainBookingUnit(captureWriteSession(), p, native);
  const engine = await createBookingUnitRecovery(repo, row, context());
  expect((await engine.retry()).status).toBe('committed');
  expect((await offlineDb.mutationQueue.toArray()).length).toBe(0);
  expect(rpc.mock.calls.filter(([name]) => name === 'save_family_booking_unit_v6')).toHaveLength(1);
  expect((await bookingUnitArchiveSnapshot(captureWriteSession())).entries[0].row.body).toEqual(p);
});
it('resolves a lost conversion reply without dispatching the original twice', async () => {
  const row = await retainBookingUnit(captureWriteSession(), intent(), native),
    engine = await createBookingUnitRecovery(repo, row, context());
  loseSave = true;
  await expect(engine.retry()).rejects.toThrow();
  expect((await offlineDb.mutationQueue.toArray())[0].body).toEqual(intent());
  expect((await engine.check()).status).toBe('committed');
  expect(rpc.mock.calls.filter(([name]) => name === 'save_family_booking_unit_v6')).toHaveLength(1);
});
it('a successor session can inspect a retained conversion but cannot dispatch it', async () => {
  const row = await retainBookingUnit(captureWriteSession(), intent(), native);
  sid = crypto.randomUUID();
  const engine = await createBookingUnitRecovery(repo, row, context());
  expect((await engine.check()).status).toBe('unknown');
  await expect(engine.retry()).rejects.toThrow('sign-in');
  expect(rpc.mock.calls.some(([name]) => name === 'save_family_booking_unit_v6')).toBe(false);
  expect((await offlineDb.mutationQueue.toArray())[0]).toEqual(row);
});
it('rejects a mismatched durable conversion receipt and preserves the row', async () => {
  const row = await retainBookingUnit(captureWriteSession(), intent(), native),
    engine = await createBookingUnitRecovery(repo, row, context());
  rpc.mockResolvedValueOnce({ ...wire.direct_outcome, operation_id: crypto.randomUUID() });
  await expect(engine.check()).rejects.toThrow();
  expect((await offlineDb.mutationQueue.toArray())[0]).toEqual(row);
});
it('keeps a cancellation journal when its reply is lost, then recovers the exact cancellation', async () => {
  await select(wire.unknown_command.scope);
  const p = bookingConversionIntent.parse({
    format: 'family.booking-unit-intent.v6',
    source_url: source,
    command: wire.unknown_command,
  });
  const row = await retainBookingUnit(captureWriteSession(), p, native);
  const engine = await createBookingUnitRecovery(repo, row, context());
  let cancelled = false;
  rpc.mockImplementation(async (name, args) => {
    expect(name).toBe('get_family_booking_unit_outcome_v6');
    expect(args.p_command).toEqual(p.command);
    if (args.p_cancel) {
      cancelled = true;
      throw new Error('Synthetic lost cancellation reply');
    }
    return structuredClone(cancelled ? wire.cancelled_outcome : wire.unknown_outcome);
  });
  await expect(engine.cancel()).rejects.toThrow();
  const pending = await bookingUnitArchiveSnapshot(captureWriteSession());
  expect(pending.entries[0].state).toBe('pending');
  expect(pending.entries[0].row.body).toEqual(p);
  expect(pending.rows[0]).toEqual(row);
  expect((await engine.retry()).status).toBe('cancelled');
  const final = await bookingUnitArchiveSnapshot(captureWriteSession());
  expect(final.rows).toHaveLength(0);
  expect(final.entries[0].state).toBe('cancelled');
  expect(final.entries[0].row.body).toEqual(p);
});
it('updates an archived proposal to the real approved decision while preserving its author original', async () => {
  await select(wire.proposal.scope);
  const p = bookingConversionIntent.parse({
    format: 'family.booking-unit-intent.v6',
    source_url: source,
    command: wire.proposal,
  });
  const row = await retainBookingUnit(captureWriteSession(), p, native);
  const engine = await createBookingUnitRecovery(repo, row, context());
  rpc.mockResolvedValueOnce(structuredClone(wire.proposed_outcome));
  expect((await engine.check()).status).toBe('proposed');
  expect((await bookingUnitArchiveSnapshot(captureWriteSession())).rows).toHaveLength(0);
  rpc.mockResolvedValueOnce(structuredClone(wire.approved_outcome));
  expect((await engine.check()).status).toBe('committed');
  const entry = (await bookingUnitArchiveSnapshot(captureWriteSession())).entries[0];
  expect(entry.row.body).toEqual(p);
  expect(entry.proof).toEqual(wire.approved_outcome);
  expect(rpc.mock.calls.every(([name]) => name === 'get_family_booking_unit_outcome_v6')).toBe(true);
});
it('refuses to consume a corrupted retained conversion entry', async () => {
  const row = await retainBookingUnit(captureWriteSession(), intent(), native);
  const engine = await createBookingUnitRecovery(repo, row, context());
  sent = true;
  await engine.check();
  const meta = await offlineDb.syncMeta.get(ORIGINAL_COMMAND_ARCHIVE_KEY);
  const previous = originalCommandDomains(meta)?.booking_units[0];
  if (!previous) throw new Error('Missing synthetic conversion journal');
  const corrupted = originalCommandMetadata(meta, 'booking_units', [{ ...previous, row_sha256: 'f'.repeat(64) }]);
  await offlineDb.syncMeta.put(corrupted);
  rpc.mockClear();
  await expect(engine.check()).rejects.toThrow();
  expect(rpc).not.toHaveBeenCalled();
  expect(await offlineDb.syncMeta.get(ORIGINAL_COMMAND_ARCHIVE_KEY)).toEqual(corrupted);
});
it('offline and disposed sessions retain originals without a dispatch', async () => {
  const row = await retainBookingUnit(captureWriteSession(), intent(), native);
  setForcedOffline(true);
  await expect(createBookingUnitRecovery(repo, row, context())).rejects.toThrow();
  setForcedOffline(false);
  disposed = true;
  await expect(createBookingUnitRecovery(repo, row, context())).rejects.toThrow();
  expect(rpc).not.toHaveBeenCalled();
  expect((await offlineDb.mutationQueue.toArray())[0]).toEqual(row);
});
it('clearAll cannot discard unresolved v6 originals', async () => {
  const row = await retainBookingUnit(captureWriteSession(), intent(), native);
  await expect(clearAll()).rejects.toThrow('retained');
  expect((await offlineDb.mutationQueue.toArray())[0]).toEqual(row);
});
it('retains reviews as schema18 and recovers a lost response through the v6 endpoint', async () => {
  reviewMode = true;
  await select(wire.review_command.scope);
  const p = review(),
    row = await retainBookingUnitReview(captureWriteSession(), p, native);
  expect(row.schemaVersion).toBe(18);
  expect(parseBookingUnitReviewRow(row)).toEqual(p);
  expect(isSupportedMutationFormat(row)).toBe(false);
  const engine = await createBookingUnitReviewRecovery(repo, row, context());
  loseSave = true;
  await expect(engine.retry()).rejects.toThrow();
  expect((await engine.check()).status).toBe('committed');
  expect(rpc.mock.calls.filter(([name]) => name === 'review_family_booking_unit_v6')).toHaveLength(1);
  expect(rpc.mock.calls.some(([name]) => name === 'get_family_booking_unit_review_outcome_v2')).toBe(false);
  expect((await bookingUnitReviewArchiveSnapshot(captureWriteSession())).entries[0].row.body).toEqual(p);
});
it('requires the exact review generation and original review scope', async () => {
  reviewMode = true;
  await select(wire.review_command.scope);
  const p = review(),
    row = await retainBookingUnitReview(captureWriteSession(), p, native);
  expect(() => parseBookingUnitReviewRow({ ...row, schemaVersion: 16 })).toThrow();
  sid = crypto.randomUUID();
  const engine = await createBookingUnitReviewRecovery(repo, row, context());
  expect((await engine.check()).status).toBe('unknown');
  await expect(engine.retry()).rejects.toThrow('sign-in');
  expect(rpc.mock.calls.some(([name]) => name === 'review_family_booking_unit_v6')).toBe(false);
});
it('retains an unknown review cancellation until the real v6 wrapper returns its terminal proof', async () => {
  await select(wire.cancel_review_command.scope);
  const p = bookingUnitReviewIntent.parse({
    format: 'family.booking-unit-review-intent.v6',
    protocol: 'family.booking-unit.v6',
    source_url: source,
    command: wire.cancel_review_command,
    booking: { ...wire.cancel_review_booking, action: 'update' },
  });
  const row = await retainBookingUnitReview(captureWriteSession(), p, native);
  const engine = await createBookingUnitReviewRecovery(repo, row, context());
  let cancelled = false;
  rpc.mockImplementation(async (name, args) => {
    expect(name).toBe('get_family_booking_unit_review_outcome_v6');
    expect(args.p_command).toEqual(p.command);
    if (args.p_cancel) {
      cancelled = true;
      throw new Error('Synthetic lost review cancellation reply');
    }
    return structuredClone(cancelled ? wire.cancelled_review_outcome : wire.unknown_review_outcome);
  });
  await expect(engine.cancel()).rejects.toThrow();
  expect((await bookingUnitReviewArchiveSnapshot(captureWriteSession())).entries[0].state).toBe('pending');
  expect((await engine.retry()).status).toBe('cancelled');
  const final = await bookingUnitReviewArchiveSnapshot(captureWriteSession());
  expect(final.rows).toHaveLength(0);
  expect(final.entries[0].row.body).toEqual(p);
  expect(final.entries[0].proof).toEqual(wire.cancelled_review_outcome);
});
it('refuses a retained review for another source before dispatch or removal', async () => {
  await select(wire.review_command.scope);
  const row = await retainBookingUnitReview(
    captureWriteSession(),
    { ...review(), source_url: 'https://other.fixture.invalid' },
    native
  );
  await expect(createBookingUnitReviewRecovery(repo, row, context())).rejects.toThrow();
  expect(rpc).not.toHaveBeenCalled();
  expect((await offlineDb.mutationQueue.toArray())[0]).toEqual(row);
});
