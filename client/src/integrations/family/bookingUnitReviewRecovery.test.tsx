import {recoveryEnglish} from '../../../tests/helpers/recoveryText';
import {activateFamilyFrontend} from './runtime';
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import packets from '../../../tests/helpers/fixtures/bookingUnitReviews.json';
import { resetOfflineTestDatabase } from '../../../tests/helpers/offlineDb';
import { cleanup, fireEvent, render, screen, waitFor } from '../../../tests/helpers/render';
import { resetAllStores } from '../../../tests/helpers/store';
import { installTestLocks } from '../../../tests/helpers/webLocks';
import api from '../../api/client';
import { clearAll, invalidateOfflineSession, offlineDb } from '../../db/offlineDb';
import { originalCommandMetadata } from '../../db/originalCommandArchive';
import { isSupportedMutationFormat } from '../../db/queueFormat';
import { useTripStore } from '../../store/tripStore';
import { setAuthed } from '../../sync/authGate';
import { mutationQueue } from '../../sync/mutationQueue';
import { _resetNetworkMode, setForcedOffline } from '../../sync/networkMode';
import { installFamilyCommandRetention } from '../../sync/retainedCommand';
import { captureWriteSession } from '../../sync/writeSession';
import { FamilyCreationRecoveryActions } from './FamilyCreationRecoveryActions';
import {
  bookingUnitReviewCommand,
  bookingUnitReviewIntent,
  checkedBookingUnitReviewOutcome,
  checkedBookingUnitReviewReceipt,
  type BookingUnitReviewIntent,
} from './bookingUnitReviewContract';
import { createBookingUnitReviewHandler } from './bookingUnitReviewHandler';
import { bookingUnitReviewArchiveSnapshot, retainBookingUnitReview } from './bookingUnitReviewQueue';
import { createBookingUnitReviewRecovery } from './bookingUnitReviewRecovery';
import { createPlannerBookingUnitReviewRecovery } from './plannerBookingUnitReviewRecovery';
import { FamilyFrontendRepository, type FamilySession } from './repository';
import { createFamilyAxiosAdapter } from './transport';

vi.mock('@family/backend/supabase/stayRpc', async (original) => ({
  ...(await original<typeof import('@family/backend/supabase/stayRpc')>()),
  stayAuthIdentity: () => auth(),
}));
const originalScope = packets.command.scope,
  originalBooking = {
    operation_id: packets.proposal.operation_id,
    reservation_id: packets.proposal.intent.reservation_id,
    action: packets.proposal.intent.action,
  };
const rpc = vi.fn<(name: string, args: Record<string, unknown>) => Promise<unknown>>(),
  adapter = api.defaults.adapter;
let repo: FamilyFrontendRepository,
  actor: FamilySession,
  sid: string,
  source: string,
  native: number,
  disposed: boolean;
let loseSave: boolean,
  loseCancel: boolean,
  failOutcome: boolean,
  proposal: string,
  reviewSaves: number,
  stop: () => void;
const ledger = new Map<string, { command: unknown; status: string }>();
const auth = async () => ({ user_id: actor.userId, session_id: sid });
const rows = () => offlineDb.mutationQueue.toArray();
const journal = () => bookingUnitReviewArchiveSnapshot(captureWriteSession());
const currentScope = () => ({ ...originalScope, session_id: sid });
function intent(accept = true): BookingUnitReviewIntent {
  return bookingUnitReviewIntent.parse({
    format: 'family.booking-unit-review-intent.v1',
    source_url: source,
    command: { ...packets.command, operation_id: crypto.randomUUID(), accept },
    booking: originalBooking,
  });
}
function receipt(p: BookingUnitReviewIntent) {
  return {
    format: 'family.booking-unit-receipt.v1',
    ...p.booking,
    trip_id: p.command.scope.trip_id,
    status: p.command.accept ? 'committed' : 'rejected',
    changed: p.command.accept,
    read_current_required: true,
  };
}
function outcome(p: BookingUnitReviewIntent) {
  const status = ledger.get(p.command.operation_id)?.status ?? (proposal === 'pending' ? 'unknown' : 'superseded');
  return {
    format: 'family.booking-unit-review-outcome.v2',
    current_scope: currentScope(),
    operation_id: p.command.operation_id,
    proposal_id: p.command.proposal_id,
    status,
    acknowledgement: status === 'committed' ? receipt(p) : null,
  };
}
async function retained(p = intent()) {
  return retainBookingUnitReview(captureWriteSession(), p, native);
}
async function engine(row: Awaited<ReturnType<typeof retained>>) {
  return createBookingUnitReviewRecovery(repo, row, { source: () => source, disposed: () => disposed, auth });
}
function cold() {
  return createPlannerBookingUnitReviewRecovery(repo, originalScope.trip_id, {
    source: () => source,
    current: () => !disposed,
  });
}

beforeEach(async () => {
  cleanup();
  resetAllStores();
  await resetOfflineTestDatabase();
  installTestLocks();
  _resetNetworkMode();
  setAuthed(true);
  localStorage.clear();
  Object.defineProperty(navigator, 'onLine', { value: true, writable: true, configurable: true });
  mutationQueue._resetFlushing();
  source = 'https://review.example.test';
  sid = originalScope.session_id;
  disposed = loseSave = loseCancel = failOutcome = false;
  proposal = 'pending';
  reviewSaves = 0;
  ledger.clear();
  actor = {
    userId: originalScope.user_id,
    familyId: originalScope.family_id,
    personId: originalScope.person_id,
    user: {
      username: 'Synthetic reviewer',
      email: 'review@fixture.invalid',
      avatar_url: null,
      created_at: '2026-01-01',
    },
  };
  repo = new FamilyFrontendRepository(
    async () => actor,
    undefined,
    () => ({ userId: actor.userId, familyId: actor.familyId, personId: actor.personId, source })
  );
  await repo.session();
  native = (await repo.views()).ids.register('trip', originalScope.trip_id);
  useTripStore.setState({ trip: { id: native, title: 'Synthetic review Trip' } as never });
  rpc.mockReset().mockImplementation(async (name, args) => {
    const command = bookingUnitReviewCommand.parse(args.p_command),
      p = bookingUnitReviewIntent.parse({
        format: 'family.booking-unit-review-intent.v1',
        source_url: source,
        command,
        booking: originalBooking,
      });
    const id = command.operation_id,
      prior = ledger.get(id);
    if (prior && JSON.stringify(prior.command) !== JSON.stringify(command)) throw new Error('Original review changed');
    if (name === 'get_family_booking_unit_review_outcome_v2') {
      if (failOutcome) throw new Error('Review outcome unavailable');
      if (args.p_cancel === true && outcome(p).status === 'unknown') {
        ledger.set(id, { command, status: 'cancelled' });
        if (loseCancel) {
          loseCancel = false;
          throw new Error('Review cancellation reply lost');
        }
      }
      return outcome(p);
    }
    if (name !== 'review_family_booking_unit_v1') throw new Error('Unqualified RPC');
    if (outcome(p).status === 'cancelled') throw new Error('Original review cancelled');
    if (!prior) {
      if (proposal !== 'pending') throw new Error('Another review decided it');
      reviewSaves++;
      proposal = command.accept ? 'approved' : 'rejected';
      ledger.set(id, { command, status: 'committed' });
    }
    if (loseSave) {
      loseSave = false;
      throw new Error('Review response lost');
    }
    return receipt(p);
  });
  api.defaults.adapter = createFamilyAxiosAdapter(
    createBookingUnitReviewHandler(repo, { source: () => source, rpc, auth })
  );
  stop = installFamilyCommandRetention();
});
afterEach(async () => {
  cleanup();
  stop();
  disposed = true;
  api.defaults.adapter = adapter;
  setAuthed(false);
  _resetNetworkMode();
  vi.restoreAllMocks();
});

it('the real-service v1 and v2 wire shapes bind the same original review', () => {
  const p = bookingUnitReviewIntent.parse({
    format: 'family.booking-unit-review-intent.v1',
    source_url: source,
    command: packets.command,
    booking: originalBooking,
  });
  expect(checkedBookingUnitReviewOutcome(p, packets.unknown).status).toBe('unknown');
  expect(checkedBookingUnitReviewOutcome(p, packets.cancelled).status).toBe('cancelled');
  expect(() =>
    checkedBookingUnitReviewOutcome(p, { ...packets.cancelled, format: 'family.booking-unit-review-outcome.v1' })
  ).toThrow();
});
it.each([true, false])('approval=%s retains the exact review before dispatch and joins retries', async (accept) => {
  const p = intent(accept),
    row = await retained(p);
  expect(isSupportedMutationFormat(row)).toBe(false);
  const recovery = await engine(row);
  const [a, b] = await Promise.all([recovery.retry(), recovery.retry()]);
  expect(a).toEqual(b);
  expect(a.status).toBe('committed');
  expect(a.acknowledgement.status).toBe(accept ? 'committed' : 'rejected');
  expect(reviewSaves).toBe(1);
  expect(await rows()).toEqual([]);
  expect((await journal()).entries[0].row).toEqual(row);
  expect(rpc.mock.calls[0][0]).toBe('get_family_booking_unit_review_outcome_v2');
});
it('lost review acknowledgement recovers its exact immutable result without execution twice', async () => {
  const row = await retained(),
    recovery = await engine(row);
  loseSave = true;
  await expect(recovery.retry()).rejects.toThrow('Review response lost');
  expect(await rows()).toHaveLength(1);
  expect((await recovery.retry()).status).toBe('committed');
  expect(reviewSaves).toBe(1);
});
it('lost cancellation response keeps an armed original and never executes it on retry', async () => {
  const row = await retained(),
    recovery = await engine(row);
  loseCancel = true;
  await expect(recovery.cancel()).rejects.toThrow();
  expect((await journal()).entries[0].state).toBe('pending');
  expect((await recovery.retry()).status).toBe('cancelled');
  expect(reviewSaves).toBe(0);
  expect(proposal).toBe('pending');
});
it('a successor sign-in may inspect or cancel but cannot execute an unknown original', async () => {
  const row = await retained();
  sid = crypto.randomUUID();
  const recovery = await engine(row);
  expect((await recovery.check()).status).toBe('unknown');
  await expect(recovery.retry()).rejects.toThrow('earlier sign-in');
  expect((await recovery.cancel()).status).toBe('cancelled');
  expect(reviewSaves).toBe(0);
});
it('a successor sign-in recovers a completed rejection as the original decision', async () => {
  const row = await retained(intent(false));
  loseSave = true;
  await expect((await engine(row)).retry()).rejects.toThrow();
  sid = crypto.randomUUID();
  const result = await (await engine(row)).check();
  expect(result.status).toBe('committed');
  expect(result.acknowledgement.status).toBe('rejected');
  expect(reviewSaves).toBe(1);
});
it('another final Family decision is superseded and does not execute the original', async () => {
  const row = await retained();
  proposal = 'withdrawn';
  const result = await (await engine(row)).retry();
  expect(result.status).toBe('superseded');
  expect(reviewSaves).toBe(0);
  expect((await journal()).entries[0].proof).toEqual(result);
});
it('proof storage failure retains the original after the server commits', async () => {
  const row = await retained(),
    recovery = await engine(row);
  vi.spyOn(captureWriteSession().db.syncMeta, 'put').mockRejectedValueOnce(new Error('Proof write failed'));
  await expect(recovery.retry()).rejects.toThrow('Proof write failed');
  expect(await rows()).toHaveLength(1);
  expect((await recovery.check()).status).toBe('committed');
  expect(reviewSaves).toBe(1);
});
it('an unavailable outcome cannot cause blind review dispatch or local discard', async () => {
  const row = await retained();
  failOutcome = true;
  await expect((await engine(row)).retry()).rejects.toThrow('outcome unavailable');
  expect((await rows())[0]).toEqual(row);
  expect(reviewSaves).toBe(0);
});
it('old response identity, author booking and decision mismatches cannot retire an original', async () => {
  const p = intent(),
    raw = outcome(p);
  for (const change of [
    { ...raw, proposal_id: crypto.randomUUID() },
    { ...raw, operation_id: crypto.randomUUID() },
    { ...raw, current_scope: { ...raw.current_scope, family_id: crypto.randomUUID() } },
    { ...raw, current_scope: { ...raw.current_scope, person_id: crypto.randomUUID() } },
    { ...raw, current_scope: { ...raw.current_scope, user_id: crypto.randomUUID() } },
    { ...raw, current_scope: { ...raw.current_scope, trip_id: crypto.randomUUID() } },
  ])
    expect(() => checkedBookingUnitReviewOutcome(p, change)).toThrow();
  for (const changed of [
    { ...receipt(p), operation_id: p.command.operation_id },
    { ...receipt(p), reservation_id: crypto.randomUUID() },
    { ...receipt(p), status: 'rejected', changed: false },
    { ...receipt(p), action: 'create' },
  ])
    expect(() => checkedBookingUnitReviewReceipt(p, changed)).toThrow();
});
it('changed session during a response cannot publish or retire its original', async () => {
  const row = await retained();
  const implementation = rpc.getMockImplementation();
  rpc.mockImplementationOnce(async (name, args) => {
    const value = await implementation(name, args);
    invalidateOfflineSession();
    return value;
  });
  await expect((await engine(row)).check()).rejects.toThrow();
  expect(await rows()).toHaveLength(1);
  expect(reviewSaves).toBe(0);
});
it.each(['offline', 'source', 'actor', 'layer', 'disposed'] as const)(
  '%s transition refuses review execution',
  async (change) => {
    const row = await retained(),
      recovery = await engine(row);
    if (change === 'offline') setForcedOffline(true);
    if (change === 'source') source = 'https://next.example.test';
    if (change === 'actor') actor = { ...actor, userId: crypto.randomUUID() };
    if (change === 'layer') repo.setLayer(originalScope.trip_id, 'myDraft');
    if (change === 'disposed') disposed = true;
    await expect(recovery.retry()).rejects.toThrow();
    expect(reviewSaves).toBe(0);
    expect(await rows()).toHaveLength(1);
  }
);
it('conflicting concurrent recovery actions are refused', async () => {
  const recovery = await engine(await retained());
  const cancel = recovery.cancel();
  await expect(recovery.retry()).rejects.toThrow('Wait for');
  await cancel;
  expect(reviewSaves).toBe(0);
});
it('generic cache clearing cannot discard an unresolved review', async () => {
  const row = await retained();
  await expect(clearAll()).rejects.toThrow('retained');
  expect((await rows())[0]).toEqual(row);
});
it('journal-only cancellation is discoverable while a complete planner load is held', async () => {
  const row = await retained();
  loseCancel = true;
  await expect((await engine(row)).cancel()).rejects.toThrow();
  await offlineDb.mutationQueue.delete(row.id);
  const task = await cold().inspect();
  expect(task.intent).toBe('cancel-command');
  expect(await task.retry()).toBe('cancelled');
  expect(reviewSaves).toBe(0);
  expect(recoveryEnglish(task.settlementMessage('cancelled'))).toContain('This attempt did not decide the proposal');
});
it('confirmation separates review-attempt cancellation from deciding the Family proposal', async () => {
  await retained();
  const task = await cold().inspect(),
    settled = vi.fn(),
    run = async (work: () => Promise<unknown>) => {
      await work();
    };
  activateFamilyFrontend();
  render(<FamilyCreationRecoveryActions task={task} busy={false} run={run} settled={settled} />);
  fireEvent.click(screen.getByRole('button', { name: 'Cancel original booking review…' }));
  await waitFor(() => expect(screen.getByText(/proposal remains pending for a fresh review/)).toBeVisible());
  expect(rpc).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Keep original save' }));
  expect(rpc).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Cancel original booking review…' }));
  await screen.findByRole('button', { name: 'Confirm cancellation' });
  fireEvent.click(screen.getByRole('button', { name: 'Confirm cancellation' }));
  await waitFor(() => expect(settled).toHaveBeenCalledWith('cancelled'));
  expect(proposal).toBe('pending');
  expect(reviewSaves).toBe(0);
});
it('retains earlier booking-save journal rows while a review decision is archived', async () => {
  const old = {
    id: 'synthetic-old',
    row: { id: 'synthetic-old' },
    row_sha256: 'a'.repeat(64),
    state: 'committed',
    proof: { old: true },
  };
  await offlineDb.syncMeta.put(originalCommandMetadata(undefined, 'booking_units', [old] as never));
  const row = await retained();
  await (await engine(row)).cancel();
  expect((await journal()).meta.familyBookingCreationArchive).toMatchObject({ booking_units: [old] });
});
it('cannot rebind a tampered row or its archived digest', async () => {
  const row = await retained();
  await offlineDb.mutationQueue.update(row.id, { body: { ...(row.body as object), extra: true } });
  await expect((await engine(row)).check()).rejects.toThrow();
  expect(reviewSaves).toBe(0);
});
it('a receipt that cannot be bound to the durable review outcome remains unresolved', async () => {
  const row = await retained(),
    implementation = rpc.getMockImplementation();
  rpc.mockImplementation(async (name, args) => {
    const r = await implementation(name, args);
    return name === 'review_family_booking_unit_v1' ? { ...(r as object), operation_id: crypto.randomUUID() } : r;
  });
  const recovery = await engine(row);
  await expect(recovery.retry()).rejects.toThrow('receipt');
  expect(await rows()).toHaveLength(1);
  expect((await recovery.check()).status).toBe('committed');
  expect(reviewSaves).toBe(1);
});
it('complete command bounds are checked before retaining an unusable cancellation request', async () => {
  const p = intent();
  p.command.note = '\u0001'.repeat(15000);
  await expect(retained(p)).rejects.toThrow('bound');
  expect(await rows()).toEqual([]);
});

it('a response for another current sign-in cannot settle a retained review', async () => {
  const row = await retained(),
    implementation = rpc.getMockImplementation();
  rpc.mockImplementationOnce(async (name, args) => {
    const r = (await implementation(name, args)) as Record<string, unknown>;
    return { ...r, current_scope: { ...currentScope(), session_id: crypto.randomUUID() } };
  });
  await expect((await engine(row)).check()).rejects.toThrow('sign-in');
  expect(await rows()).toHaveLength(1);
  expect(reviewSaves).toBe(0);
});
it('dispatch requires the exact operation header and complete original body', async () => {
  const row = await retained();
  await expect(api.post(row.url, row.body, { headers: { 'X-Idempotency-Key': crypto.randomUUID() } })).rejects.toThrow(
    'exact original'
  );
  await expect(
    api.post(row.url, { ...(row.body as object), unexpected: true }, { headers: { 'X-Idempotency-Key': row.id } })
  ).rejects.toThrow();
  expect(rpc).not.toHaveBeenCalled();
  expect((await rows())[0]).toEqual(row);
});
it('an altered archived digest cannot be used for another recovery', async () => {
  const row = await retained(),
    recovery = await engine(row);
  await recovery.cancel();
  const snapshot = await journal(),
    meta = structuredClone(snapshot.meta);
  const archive = meta.familyBookingCreationArchive as { booking_unit_reviews: Array<{ row_sha256: string }> };
  archive.booking_unit_reviews[0].row_sha256 = 'f'.repeat(64);
  await offlineDb.syncMeta.put(meta);
  rpc.mockClear();
  await expect(recovery.check()).rejects.toThrow('changed');
  expect(rpc).not.toHaveBeenCalled();
});
it('an unresolved cancellation in an older domain blocks review dispatch', async () => {
  const row = await retained();
  const prior = {
    id: 'older-cancellation',
    row: { id: 'older-cancellation' },
    row_sha256: 'a'.repeat(64),
    state: 'pending',
    proof: null,
  };
  await offlineDb.syncMeta.put(originalCommandMetadata(undefined, 'booking_units', [prior] as never));
  await expect((await engine(row)).retry()).rejects.toThrow('pending cancellation');
  expect(reviewSaves).toBe(0);
  expect((await rows())[0]).toEqual(row);
});
