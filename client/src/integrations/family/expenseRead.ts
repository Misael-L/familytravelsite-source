import { expenseIdentity } from '@family/backend/lib/costs/expenseContract';
import { createExpenseSnapshotReader, type ExpenseSnapshot } from '@family/backend/lib/costs/expenseSnapshot';
import { stayAuthIdentity } from '@family/backend/supabase/stayRpc';
import { useTripStore } from '../../store/tripStore';
import { isEffectivelyOffline } from '../../sync/networkMode';
import { captureReadSession } from '../../sync/readSession';
import { projectExactExpenses } from './exactExpenseProjection';
import { expenseReadQualificationEnabled } from './expenseReadQualification';
import { getSupabaseBrowserClient } from './legacy/data/supabase/client';
import { getSupabaseUrl } from './legacy/data/supabase/env';
import { FamilyApiError, type FamilyFrontendRepository } from './repository';
type Options = {
  source?: () => string;
  auth?: typeof stayAuthIdentity;
  rpc?: (trip: string) => Promise<unknown>;
};
/** Actual read path; SQL grants stay closed until separate service qualification. No legacy-table fallback. */
export function createFamilyExpenseReader(repo: FamilyFrontendRepository, options: Options = {}) {
  const source = options.source ?? getSupabaseUrl,
    auth = options.auth ?? stayAuthIdentity;
  const rpc =
    options.rpc ??
    (async (trip: string) => {
      const result = await getSupabaseBrowserClient().rpc('get_family_expense_snapshot_v1', {
        p_trip_id: trip,
      });
      if (result.error) throw result.error;
      return result.data;
    });
  const flights = new Map<string, { task: Promise<ExpenseSnapshot>; current: () => void }>();
  return async (selector: number | string, signal?: AbortSignal) => {
    const owner = captureReadSession(),
      actor = repo.captureContext(undefined, { revision: false });
    const origin = source(),
      selected = useTripStore.getState().trip?.id;
    const refused = () => new FamilyApiError(409, 'expense_read_changed', 'The original expense read ended.');
    const check = () => {
      owner.assertCurrent();
      actor.assertCurrent();
      if (
        !expenseReadQualificationEnabled() ||
        origin !== source() ||
        origin !== getSupabaseUrl() ||
        signal?.aborted ||
        selected !== useTripStore.getState().trip?.id ||
        isEffectivelyOffline()
      )
        throw refused();
    };
    check();
    const opening = await auth();
    check();
    const session = await repo.session();
    check();
    const trip = await repo.tripUuid(selector);
    check();
    const context = repo.captureContext(trip),
      ids = (await repo.views()).ids;
    check();
    const scope = {
      version: 1 as const,
      layer: 'published' as const,
      trip_id: trip,
      family_id: session.familyId,
      user_id: session.userId,
      person_id: session.personId,
      session_id: opening.session_id,
    };
    const local = () => {
      check();
      context.assertCurrent();
      if (
        opening.user_id !== scope.user_id ||
        repo.knownViews()?.ids !== ids ||
        repo.getLayer(trip) !== 'published'
      )
        throw refused();
    };
    const fence = async () => {
      local();
      const current = await auth();
      local();
      const s = await repo.session();
      local();
      if (
        expenseIdentity(current) !== expenseIdentity(opening) ||
        s.userId !== scope.user_id ||
        s.familyId !== scope.family_id ||
        s.personId !== scope.person_id
      )
        throw refused();
    };
    await fence();
    const key = expenseIdentity({ origin, scope });
    let entry = flights.get(key);
    if (entry) {
      try {
        entry.current();
      } catch {
        flights.delete(key);
        entry = undefined;
      }
    }
    if (!entry) {
      const flight = createExpenseSnapshotReader(rpc, {
        source,
        scope: () => scope,
        assertCurrent: local,
        surface: 'web',
      })(trip);
      entry = { task: flight, current: local };
      flights.set(key, entry);
      const own = entry;
      // Every caller awaits the original promise; both outcomes retire only this flight.
      const retire = () => {
        if (flights.get(key) === own) flights.delete(key);
      };
      void flight.then(retire, retire);
    }
    let snapshot: ExpenseSnapshot;
    try {
      snapshot = await entry.task;
    } finally {
      await fence();
    }
    return { snapshot, fence };
  };
}

/** UI callers preflight before a capture can replace its previous complete saved head. */
export function createFamilyExpenseDisplayReader(repo: FamilyFrontendRepository, options: Options = {}) {
  const read = createFamilyExpenseReader(repo, options);
  return async (selector: number | string, signal?: AbortSignal) => {
    const financial = await read(selector, signal);
    projectExactExpenses(financial.snapshot, await repo.views());
    await financial.fence();
    return financial;
  };
}
