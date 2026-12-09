import { expenseIdentity, parseExpenseScope } from '@family/backend/lib/costs/expenseContract';
import { getSupabaseBrowserClient } from '@family/backend/supabase/client';
import { getSupabaseUrl } from '@family/backend/supabase/env';
import { withFamilyOperationContext } from '@family/backend/supabase/operationContext';
import { stayAuthIdentity } from '@family/backend/supabase/stayRpc';
import { offlineSourceOwner } from '../../db/offlineDb';
import { isEffectivelyOffline } from '../../sync/networkMode';
import { expenseBundleFailure } from './expenseBundleOriginal';
import { expenseBundleRecoveryQualificationEnabled } from './expenseBundleRecovery';
import { capturePlannerSessionContext, type PlannerSessionEnvironment } from './plannerSessionContext';
import type { FamilyFrontendRepository } from './repository';

/** A fresh network owner for an explicit cold-start action. The selected native
 * Trip need not be published yet. SQL/preflight still decide present authority;
 * the local Auth identity only fences the action's original sign-in. */
export async function captureExpenseUploadRecoveryOwner(
  repo: FamilyFrontendRepository,
  trip: string,
  env: PlannerSessionEnvironment
) {
  const c = capturePlannerSessionContext(repo, trip, env, expenseBundleFailure),
    client = getSupabaseBrowserClient(),
    owner = offlineSourceOwner();
  const check = () => {
    c.check();
    if (
      !expenseBundleRecoveryQualificationEnabled() ||
      isEffectivelyOffline() ||
      c.layer !== 'published' ||
      getSupabaseBrowserClient() !== client ||
      c.source !== getSupabaseUrl() ||
      !owner ||
      expenseIdentity(offlineSourceOwner()) !== expenseIdentity(owner) ||
      owner.source !== c.source
    )
      throw expenseBundleFailure();
  };
  check();
  const opening = await withFamilyOperationContext({ assertCurrent: check }, () => stayAuthIdentity());
  check();
  const actor = await c.checkSession(() => {});
  check();
  const scope = parseExpenseScope({
    version: 1,
    layer: 'published',
    trip_id: trip,
    user_id: actor.userId,
    family_id: actor.familyId,
    person_id: actor.personId,
    session_id: opening.session_id,
  });
  const local = () => {
    check();
    if (
      opening.user_id !== scope.user_id ||
      owner?.user_id !== scope.user_id ||
      owner.family_id !== scope.family_id ||
      owner.person_id !== scope.person_id
    )
      throw expenseBundleFailure();
  };
  const fence = async () => {
    local();
    const identity = await withFamilyOperationContext({ assertCurrent: local }, () => stayAuthIdentity());
    local();
    const current = await c.checkSession(() => {});
    local();
    if (
      expenseIdentity(identity) !== expenseIdentity(opening) ||
      current.userId !== scope.user_id ||
      current.personId !== scope.person_id ||
      current.familyId !== scope.family_id
    )
      throw expenseBundleFailure();
  };
  await fence();
  return { opening, origin: c.source, trip, scope, local, fence };
}
