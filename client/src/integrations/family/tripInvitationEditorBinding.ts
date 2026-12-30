import { withFamilyOperationContext } from '@family/backend/supabase/operationContext';
import { stayAuthIdentity } from '@family/backend/supabase/stayRpc';
import type { OriginalCommandEntry } from '../../db/originalCommandArchive';
import { isNativeApp } from '../../native/platform';
import { acquireLocalOriginalLock } from '../../sync/queueLock';
import { captureWriteSession } from '../../sync/writeSession';
import { createAuthenticatedTripSharingWorkspace } from './authenticatedTripSharingWorkspace';
import { getSupabaseUrl } from './legacy/data/supabase/env';
import { sameOriginalStayRow as same } from './originalStayIntentQueue';
import type { FamilyFrontendRepository } from './repository';
import { parseTripInvitationContext, tripInvitationPreviewRequest } from './tripInvitationContext';
import { checkedTripSharingEntry, readTripSharingJournal, withdrawPreparedTripSharing } from './tripSharingJournal';
import { tripSharingFailure } from './tripSharingOriginal';
import { tripSharingCommandsQualified } from './tripSharingQualification';
import { createTripSharingRpc } from './tripSharingRpc';
/** Preview only discloses the trip name and the actor's own attendance. No private Trip/header read is needed. */
export async function tripInvitationEditorBinding(repo: FamilyFrontendRepository, token: string, live: () => boolean) {
  const owner = captureWriteSession(),
    actor = repo.captureContext(undefined, { revision: false }),
    origin = getSupabaseUrl();
  const tracks = new Map<string, { native: number; assertCurrent(): void }>();
  const base = () => {
    owner.assertCurrent();
    actor.assertCurrent();
    if (!live() || isNativeApp() || getSupabaseUrl() !== origin) throw tripSharingFailure();
  };
  base();
  const { p_token_sha256: hash } = await tripInvitationPreviewRequest(token);
  base();
  const ids = (await repo.views()).ids;
  base();
  const check = () => {
    base();
    if (repo.knownViews()?.ids !== ids) throw tripSharingFailure();
    for (const [trip, v] of tracks) {
      v.assertCurrent();
      if (repo.getLayer(trip) !== 'published' || ids.uuid('trip', v.native) !== trip) throw tripSharingFailure();
    }
  };
  const current = () => {
    try {
      check();
      return true;
    } catch {
      return false;
    }
  };
  const track = (trip: string) => {
    check();
    if (!tracks.has(trip))
      tracks.set(trip, { native: ids.register('trip', trip), ...repo.captureContext(trip, { revision: false }) });
    check();
    return tracks.get(trip)!;
  };
  const read = async () => {
    check();
    const all = await readTripSharingJournal(owner);
    check();
    return all.entries
      .filter((e) => {
        const p = checkedTripSharingEntry(e).original,
          c = p.command;
        if (c.format !== 'family.trip-invitation-command.v1' || c.token_sha256 !== hash) return false;
        if (p.source_url !== origin || e.row.tripId !== track(c.scope.trip_id).native) throw tripSharingFailure();
        return true;
      })
      .sort((a, b) => b.row.createdAt - a.row.createdAt || a.id.localeCompare(b.id));
  };
  const load = async () => {
    check();
    if (!tripSharingCommandsQualified()) throw tripSharingFailure();
    const identity = await withFamilyOperationContext({ assertCurrent: check }, () => stayAuthIdentity());
    check();
    const session = await repo.session();
    check();
    if (identity.user_id !== session.userId) throw tripSharingFailure();
    const call = createTripSharingRpc(identity);
    const raw = await withFamilyOperationContext({ assertCurrent: check }, () =>
      call('get_family_trip_invitation_context_v1', { p_token_sha256: hash })
    );
    check();
    const value = await parseTripInvitationContext(raw, {
      identity: { ...identity, family_id: session.familyId, person_id: session.personId },
      token_sha256: hash,
    });
    check();
    track(value.scope.trip_id);
    return value;
  };
  const open = async (trip: string) => {
    check();
    track(trip);
    const w = await createAuthenticatedTripSharingWorkspace(
      repo,
      { source: () => origin, disposed: () => !current(), canDispatch: tripSharingCommandsQualified },
      trip
    );
    check();
    return w;
  };
  const withdraw = async (e: OriginalCommandEntry) => {
    const release = await acquireLocalOriginalLock(owner);
    try {
      check();
      if (!release) throw tripSharingFailure();
      const saved = (await read()).find((v) => v.id === e.id);
      check();
      if (!saved || !same(saved, e)) throw tripSharingFailure();
      return await withdrawPreparedTripSharing(owner, e);
    } finally {
      release?.();
    }
  };
  const destination = async (e: OriginalCommandEntry | undefined) => {
    check();
    let trip: string;
    if (e) {
      const saved = (await read()).find((v) => v.id === e.id);
      check();
      if (!saved || !same(saved, e) || checkedTripSharingEntry(saved).phase !== 'committed') throw tripSharingFailure();
      trip = checkedTripSharingEntry(saved).original.command.scope.trip_id;
    } else {
      const v = await load();
      check();
      if (!v.admission.already_attending) throw tripSharingFailure();
      trip = v.scope.trip_id;
    }
    const native = track(trip).native;
    repo.invalidate(trip);
    check();
    return native;
  };
  check();
  return { hash, check, current, read, load, open, withdraw, destination };
}
