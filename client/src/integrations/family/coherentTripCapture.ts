import type { ExpenseSnapshot } from '@family/backend/lib/costs/expenseSnapshot';
import { stayAuthIdentity } from '@family/backend/supabase/stayRpc';
import { useTripStore } from '../../store/tripStore';
import { isEffectivelyOffline } from '../../sync/networkMode';
import { captureReadSession } from '../../sync/readSession';
import type { BookingStayView } from './bookingStayContract';
import { createBookingStayReader, createNativeStayReader } from './bookingStayRead';
import { coherentStayQualificationEnabled } from './coherentStayQualification';
import { serializeCompleteTripV4, type CompleteTripV4, type CompleteTripV4Data } from './completeTripV4';
import { serializeCompleteTripV5, type CompleteTripV5 } from './completeTripV5';
import { serializeCompleteTripV6, type CompleteTripV6 } from './completeTripV6';
import { expenseReadQualificationEnabled } from './expenseReadQualification';
import { getSupabaseUrl } from './legacy/data/supabase/env';
import { checkedNativeStayView } from './nativeStayReadContract';
import { guardedPlannerCache, plannerCacheDb } from './plannerCache';
import { withdrawCompleteTripGeneration } from './plannerCompleteStorage';
import { guardedPlannerRead, type PlannerReadGuard } from './plannerReadGuard';
import { FamilyApiError, type FamilyFrontendRepository } from './repository';
import { stayJson } from './stayContract';
import { createTripPeopleSnapshotReader } from './tripPeopleRead';
import { tripPeopleReadSelected } from './tripPeopleReadQualification';
import { tripPeopleSavedQualified } from './tripPeopleSavedQualification';
type Ancillary = Omit<CompleteTripV4Data, 'core' | 'native_stay_format'>;
type Loader = (
  core: BookingStayView,
  fence: () => Promise<void>,
  guard: PlannerReadGuard
) => Promise<
  | Ancillary
  | (Omit<Ancillary, 'companions'> & {
      companions: Omit<Ancillary['companions'], 'expenses' | 'shares' | 'payers'>;
    })
>;
/** Explicit producer for one canonical core plus independently validated ancillary modules. Does not install native ports. */
export function createCoherentTripCapture(
  repo: FamilyFrontendRepository,
  options: {
    source?: () => string;
    now?: () => number;
    read?: ReturnType<typeof createBookingStayReader>;
    nativeRead?: ReturnType<typeof createNativeStayReader>;
    auth?: typeof stayAuthIdentity;
    peopleRead?: ReturnType<typeof createTripPeopleSnapshotReader>;
    expenseRead?: (
      trip: string,
      signal?: AbortSignal
    ) => Promise<{ snapshot: ExpenseSnapshot; fence: () => Promise<void> }>;
  } = {}
) {
  if (options.read && options.nativeRead) throw new Error('Select exactly one coherent core dialect.');
  const source = options.source ?? getSupabaseUrl,
    now = options.now ?? Date.now,
    read = options.read ?? createBookingStayReader(repo),
    auth = options.auth ?? stayAuthIdentity;
  return async (selector: number | string, load: Loader, signal?: AbortSignal, inherited?: PlannerReadGuard) => {
    if (!coherentStayQualificationEnabled())
      throw new Error('Coherent capture requires the explicit local qualification build.');
    const readSession = captureReadSession(),
      origin = source(),
      actor = repo.captureContext(undefined, { revision: false });
    const opening = await auth(),
      selectedTrip = useTripStore.getState().trip?.id;
    const session = await repo.session(),
      trip = await repo.tripUuid(selector),
      ids = (await repo.views()).ids,
      context = repo.captureContext(trip),
      capturedAt = now();
    const blocked = () =>
      new FamilyApiError(409, 'coherent_capture_changed', 'The original coherent Trip capture ended.');
    const localScope = (selection = selectedTrip) => {
      readSession.assertCurrent();
      actor.assertCurrent();
      context.assertCurrent();
      if (
        signal?.aborted ||
        !coherentStayQualificationEnabled() ||
        origin !== source() ||
        origin !== getSupabaseUrl() ||
        selection !== useTripStore.getState().trip?.id ||
        ids !== repo.knownViews()?.ids ||
        repo.getLayer(trip) !== 'published'
      )
        throw blocked();
    };
    const local = () => {
      localScope();
      if (isEffectivelyOffline()) throw blocked();
    };
    const checkIdentity = async (check: () => void) => {
      check();
      const currentAuth = await auth();
      check();
      if (stayJson(currentAuth) !== stayJson(opening) || currentAuth.user_id !== session.userId) throw blocked();
      const current = await repo.session();
      check();
      if (
        current.userId !== session.userId ||
        current.familyId !== session.familyId ||
        current.personId !== session.personId
      )
        throw blocked();
    };
    const fence = () => checkIdentity(local);
    // Only retain original local intent after an already accepted online read. No offline capture/read authority.
    const originalIntentFence = () => checkIdentity(() => localScope(ids.register('trip', trip)));
    await fence();
    return guardedPlannerRead(
      readSession,
      { uuid: trip, native: ids.register('trip', trip) },
      blocked,
      async (guard) => {
        const scope = {
          trip_id: trip,
          family_id: session.familyId,
          person_id: session.personId,
          user_id: session.userId,
          layer: 'published' as const,
        };
        const lease = await guardedPlannerCache(guard, origin, scope, { now, blocked, fence: local });
        let committed: CompleteTripV4 | CompleteTripV5 | CompleteTripV6 | undefined;
        try {
          const native = options.nativeRead
            ? checkedNativeStayView(await options.nativeRead(trip, signal), scope)
            : null;
          const core = structuredClone(native ? native.core : await read(trip, signal));
          await fence();
          if (options.expenseRead && !expenseReadQualificationEnabled()) throw blocked();
          const financial = options.expenseRead ? await options.expenseRead(trip, signal) : null;
          if (tripPeopleReadSelected() && (!tripPeopleSavedQualified() || !financial)) throw blocked();
          const people = tripPeopleReadSelected()
            ? await (options.peopleRead ?? createTripPeopleSnapshotReader(repo))(trip)
            : null;
          const verify = async () => {
            await fence();
            if (people) {
              if (!tripPeopleSavedQualified()) throw blocked();
              await people.fence();
              if (people.value.scope.session_id !== opening.session_id) throw blocked();
            }
            if (financial) {
              await financial.fence();
              if (financial.snapshot.scope.session_id !== opening.session_id) throw blocked();
            }
          };
          await verify();
          const ancillary = await load(structuredClone(core), verify, guard);
          await verify();
          if (
            'core' in ancillary ||
            'native_stay_format' in ancillary ||
            'expenses' in ancillary ||
            'people' in ancillary
          )
            throw new Error('Ancillary reads cannot replace the canonical core.');
          const serialize = people
            ? serializeCompleteTripV6
            : financial
              ? serializeCompleteTripV5
              : serializeCompleteTripV4;
          // V6 stores one canonical people view, never stale separately fetched member labels.
          const { members: _legacyMembers, ...withoutMembers } = ancillary.companions;
          const envelope = await serialize({
            source: origin,
            scope,
            ownership: lease.completeOwnership(),
            capturedAt,
            verifiedAt: now(),
            data: {
              ...ancillary,
              core,
              ...(people ? { companions: withoutMembers, people: people.value } : {}),
              ...(financial ? { expenses: financial.snapshot } : {}),
              ...(native ? { native_stay_format: native.format } : {}),
            },
          });
          await verify();
          await lease.commitComplete(envelope);
          committed = envelope;
          await verify();
          return { envelope, fence: verify, originalIntentFence };
        } catch (error) {
          if (committed) await withdrawCompleteTripGeneration(plannerCacheDb, committed);
          const e = error as { status?: number; code?: string };
          if (!committed && (e?.status === 401 || e?.status === 403 || ['42501', 'PGRST301'].includes(e?.code ?? '')))
            await lease.evict();
          throw error;
        }
      },
      inherited
    );
  };
}
