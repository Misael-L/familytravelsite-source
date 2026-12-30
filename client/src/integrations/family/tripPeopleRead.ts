import { stayAuthIdentity } from '@family/backend/supabase/stayRpc';
import { useTripStore } from '../../store/tripStore';
import { isEffectivelyOffline } from '../../sync/networkMode';
import { captureReadSession } from '../../sync/readSession';
import { getSupabaseBrowserClient } from './legacy/data/supabase/client';
import { getSupabaseUrl } from './legacy/data/supabase/env';
import { FamilyApiError, type FamilyFrontendRepository } from './repository';
import { parseTripPeopleView, projectTripPeople } from './tripPeopleContract';
import { tripPeopleReadQualified } from './tripPeopleReadQualification';
type Options = { auth?: typeof stayAuthIdentity; rpc?: (trip: string) => Promise<unknown> };
/** No cache publication or table fallback. Every await remains in the opening private session. */
export function createTripPeopleSnapshotReader(repo: FamilyFrontendRepository, options: Options = {}) {
  const auth = options.auth ?? stayAuthIdentity;
  const rpc =
    options.rpc ??
    (async (trip: string) => {
      const r = await getSupabaseBrowserClient().rpc('get_family_trip_people_view_v1', { p_trip_id: trip });
      if (r.error) throw r.error;
      return r.data;
    });
  return async (selector: number | string) => {
    const read = captureReadSession(),
      actor = repo.captureContext(undefined, { revision: false });
    const source = getSupabaseUrl(),
      selected = useTripStore.getState().trip?.id;
    const refused = () => new FamilyApiError(409, 'trip_people_changed', 'The original Trip people read ended.');
    const check = () => {
      read.assertCurrent();
      actor.assertCurrent();
      if (
        !tripPeopleReadQualified() ||
        source !== getSupabaseUrl() ||
        isEffectivelyOffline() ||
        selected !== useTripStore.getState().trip?.id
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
    const scope = {
      version: 1 as const,
      layer: 'published' as const,
      trip_id: trip,
      family_id: session.familyId,
      person_id: session.personId,
      user_id: session.userId,
      session_id: opening.session_id,
    };
    const local = () => {
      check();
      context.assertCurrent();
      if (opening.user_id !== scope.user_id || repo.knownViews()?.ids !== ids || repo.getLayer(trip) !== 'published')
        throw refused();
    };
    const fence = async () => {
      local();
      const current = await auth();
      local();
      const s = await repo.session();
      local();
      if (
        current.user_id !== opening.user_id ||
        current.session_id !== opening.session_id ||
        s.userId !== scope.user_id ||
        s.familyId !== scope.family_id ||
        s.personId !== scope.person_id
      )
        throw refused();
    };
    await fence();
    let raw: unknown;
    try {
      raw = await rpc(trip);
    } finally {
      await fence();
    }
    const value = parseTripPeopleView(raw, scope);
    local();
    return { value, ids, check: local, fence };
  };
}

/** Complete current business projection for the management editor; no saved-cache publication. */
export function createTripPeopleViewReader(repo: FamilyFrontendRepository, options: Options = {}) {
  const read = createTripPeopleSnapshotReader(repo, options);
  return async (selector: number | string) => {
    const snapshot = await read(selector);
    snapshot.check();
    return snapshot.value;
  };
}
export function createTripPeopleReader(repo: FamilyFrontendRepository, options: Options = {}) {
  const read = createTripPeopleSnapshotReader(repo, options);
  return async (selector: number | string) => {
    const { value, ids, check } = await read(selector);
    check();
    return projectTripPeople(value, (person) => ids.register('person', person));
  };
}
