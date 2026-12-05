import { stayAuthIdentity } from '@family/backend/supabase/stayRpc';
import { useTripStore } from '../../store/tripStore';
import { isEffectivelyOffline } from '../../sync/networkMode';
import { captureWriteSession } from '../../sync/writeSession';
import { bookingUnitFailure } from './bookingUnitContract';
import { FamilyApiError, type FamilyFrontendRepository } from './repository';
import { createStayCommandFence } from './stayCommandFence';
import type { TransportProposalIntent } from './transportProposalContract';

export type TransportProposalLifetime = {
  qualified: boolean;
  nativeImport?: import('./importNativeWriter').NativeImportWriter;
  workspace?: boolean;
  requireNativeControls?: boolean;
  source: () => string;
  disposed: () => boolean;
  auth?: typeof stayAuthIdentity;
};
/** A form/review lifetime never adopts another actor, Trip, server or sign-in. */
export async function captureTransportProposalSession(
  repo: FamilyFrontendRepository,
  tripKey: string | number,
  lifetime: TransportProposalLifetime
) {
  if (!lifetime.qualified) bookingUnitFailure('Complete transport controls are not admitted in this session.');
  const base = captureWriteSession(),
    origin = lifetime.source(),
    abort = new AbortController(),
    actor = await repo.session(),
    ids = (await repo.views()).ids,
    trip = await repo.tripUuid(tripKey),
    context = repo.captureContext(trip, { revision: false });
  const check = () => {
    base.assertCurrent();
    context.assertCurrent();
    if (
      abort.signal.aborted ||
      lifetime.disposed() ||
      lifetime.source() !== origin ||
      isEffectivelyOffline() ||
      repo.knownViews()?.ids !== ids ||
      repo.getLayer(trip) !== 'published' ||
      useTripStore.getState().trip?.id !== ids.register('trip', trip)
    )
      bookingUnitFailure('The complete transport session ended. Its original work remains retained.');
  };
  const opening = async () => {
    check();
    const now = await repo.session();
    check();
    if (now.userId !== actor.userId || now.familyId !== actor.familyId || now.personId !== actor.personId)
      bookingUnitFailure('The complete transport session belongs to another Family actor.');
  };
  await opening();
  const bind = (scope: TransportProposalIntent['command']['scope']) => {
    if (
      scope.trip_id !== trip ||
      scope.family_id !== actor.familyId ||
      scope.user_id !== actor.userId ||
      scope.person_id !== actor.personId
    )
      bookingUnitFailure('The transport context belongs to another Trip or Family actor.');
    return createStayCommandFence(
      scope,
      repo,
      lifetime.auth ?? stayAuthIdentity,
      check,
      () =>
        new FamilyApiError(
          409,
          'transport_proposal_session',
          'The original transport sign-in ended. Check or cancel its retained original.'
        )
    );
  };
  return { trip, ids, origin, abort, check, opening, bind, owner: { ...base, assertCurrent: check } };
}
