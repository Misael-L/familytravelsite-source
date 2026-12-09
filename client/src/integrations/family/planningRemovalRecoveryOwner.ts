import { expenseIdentity, parseExpenseScope } from '@family/backend/lib/costs/expenseContract';
import { withFamilyOperationContext } from '@family/backend/supabase/operationContext';
import { stayAuthIdentity } from '@family/backend/supabase/stayRpc';
import { useTripStore } from '../../store/tripStore';
import { captureWriteSession } from '../../sync/writeSession';
import { expensePlanningDeleteFailure as fail } from './expensePlanningDeleteOriginal';
import { getSupabaseUrl } from './legacy/data/supabase/env';
import type { FamilyFrontendRepository } from './repository';
/** Cold recovery has no ready publication. Its route/problem lifetime must remain explicit. */
export async function capturePlanningRemovalRecoveryOwner(
  repo: FamilyFrontendRepository,
  env: { source(): string; disposed(): boolean; recovery: { current(): boolean } },
  selector: number | string
) {
  const owner = captureWriteSession(),
    actor = repo.captureContext(undefined, { revision: false }),
    origin = env.source();
  const base = () => {
    owner.assertCurrent();
    actor.assertCurrent();
    if (env.disposed() || !env.recovery.current() || env.source() !== origin || getSupabaseUrl() !== origin)
      throw fail();
  };
  base();
  const opening = await withFamilyOperationContext({ assertCurrent: base }, () => stayAuthIdentity());
  base();
  const session = await repo.session();
  base();
  const trip = await repo.tripUuid(selector),
    ids = (await repo.views()).ids,
    native = ids.register('trip', trip),
    context = repo.captureContext(trip, { revision: false });
  const scope = Object.freeze(
    parseExpenseScope({
      version: 1,
      layer: 'published',
      trip_id: trip,
      family_id: session.familyId,
      person_id: session.personId,
      user_id: session.userId,
      session_id: opening.session_id,
    })
  );
  const local = () => {
    base();
    context.assertCurrent();
    const selected = useTripStore.getState().trip?.id;
    if (
      opening.user_id !== scope.user_id ||
      repo.knownViews()?.ids !== ids ||
      repo.getLayer(trip) !== 'published' ||
      (selected !== undefined && selected !== native)
    )
      throw fail();
  };
  const fence = async () => {
    local();
    const auth = await withFamilyOperationContext({ assertCurrent: local }, () => stayAuthIdentity()),
      current = await repo.session();
    local();
    if (
      expenseIdentity(auth) !== expenseIdentity(opening) ||
      current.userId !== scope.user_id ||
      current.personId !== scope.person_id ||
      current.familyId !== scope.family_id
    )
      throw fail();
  };
  await fence();
  return { opening, origin, trip, scope, local, fence };
}
