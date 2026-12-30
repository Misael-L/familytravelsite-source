import { stayAuthIdentity } from '@family/backend/supabase/stayRpc';
import { isEffectivelyOffline } from '../../sync/networkMode';
import { captureReadSession } from '../../sync/readSession';
import { getSupabaseBrowserClient } from './legacy/data/supabase/client';
import { getSupabaseUrl } from './legacy/data/supabase/env';
import { FamilyApiError, type FamilyFrontendRepository } from './repository';
import { parseTripPlaceSearch, tripPlaceSearchQuery } from './tripPlaceSearchContract';
import { tripPlaceSearchQualified } from './tripPlaceSearchQualification';
type Options = {
  auth?: typeof stayAuthIdentity;
  rpc?: (family: string, query: string, signal?: AbortSignal) => Promise<unknown>;
};
/** A global read: planner selection is irrelevant. No cache publication or table fallback. */
export function createTripPlaceSearchReader(repo: FamilyFrontendRepository, options: Options = {}) {
  return async (input: unknown, signal?: AbortSignal) => {
    const query = tripPlaceSearchQuery(input),
      read = captureReadSession(),
      actor = repo.captureContext(undefined, { revision: false }),
      source = getSupabaseUrl(),
      client = getSupabaseBrowserClient(),
      auth = options.auth ?? stayAuthIdentity;
    const refused = () => new FamilyApiError(409, 'trip_search_changed', 'The original Trip search ended.');
    const check = () => {
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      read.assertCurrent();
      actor.assertCurrent();
      if (
        !tripPlaceSearchQualified() ||
        source !== getSupabaseUrl() ||
        client !== getSupabaseBrowserClient() ||
        isEffectivelyOffline()
      )
        throw refused();
    };
    check();
    const opening = await auth();
    check();
    const session = await repo.session();
    check();
    const ids = (await repo.views()).ids;
    check();
    const scope = {
      version: 1 as const,
      family_id: session.familyId,
      user_id: session.userId,
      person_id: session.personId,
      session_id: opening.session_id,
    };
    const local = () => {
      check();
      if (opening.user_id !== scope.user_id || repo.knownViews()?.ids !== ids) throw refused();
    };
    const fence = async () => {
      local();
      const current = await auth();
      local();
      const s = await repo.session();
      local();
      if (
        current.user_id !== scope.user_id ||
        current.session_id !== scope.session_id ||
        s.userId !== scope.user_id ||
        s.familyId !== scope.family_id ||
        s.personId !== scope.person_id
      )
        throw refused();
    };
    await fence();
    let raw: unknown;
    try {
      if (options.rpc) raw = await options.rpc(scope.family_id, query, signal);
      else {
        const request = client.rpc('search_family_trip_places_v1', { p_family_id: scope.family_id, p_query: query });
        const result = await (signal ? request.abortSignal(signal) : request);
        if (result.error) throw result.error;
        raw = result.data;
      }
    } finally {
      await fence();
    }
    const value = parseTripPlaceSearch(raw, { scope, query });
    local();
    return {
      matches: value.matches.map((row) => ({ trip_id: ids.register('trip', row.trip_id), places: row.places })),
    };
  };
}
