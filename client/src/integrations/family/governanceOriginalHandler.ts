import { stayAuthIdentity } from '@family/backend/supabase/stayRpc';
import { z } from 'zod';
import { useTripStore } from '../../store/tripStore';
import { captureReadSession } from '../../sync/readSession';
import { captureWriteSession } from '../../sync/writeSession';
import { boundBookingUnit } from './bookingUnitContract';
import { governanceOriginalContext } from './governanceOriginalContract';
import {
  checkedGovernanceOriginalOutcome,
  checkedGovernanceOriginalReceipt,
  governanceFailure,
  governanceOriginalIdentity,
  governanceOriginalIntent,
} from './governanceOriginalDispatch';
import { getSupabaseUrl } from './legacy/data/supabase/env';
import { NOT_HANDLED } from './listHandler';
import { locationRpc } from './planLocations';
import { FamilyApiError, type FamilyFrontendRepository } from './repository';
import type { FamilyRequest } from './transport';
import { visitCommandFailure } from './visitCommands';
export type GovernanceHandlerOptions = {
  qualified?: boolean;
  source?: () => string;
  auth?: typeof stayAuthIdentity;
  rpc?: typeof locationRpc;
};
export function createGovernanceOriginalHandler(
  repo: FamilyFrontendRepository,
  options: GovernanceHandlerOptions = {}
) {
  return async (request: FamilyRequest) => {
    const m = request.pathname.match(
      /^\/trips\/([^/]+)\/family\/governance-original\/(context|commands|outcome|cancel)$/
    );
    if (!m) return NOT_HANDLED;
    if (!options.qualified)
      throw new FamilyApiError(503, 'governance_original_closed', 'Governance recovery is awaiting qualification.');
    if (request.method !== 'POST' || request.query.size || request.headers?.['x-base-updated-at'])
      throw new FamilyApiError(400, 'governance_original_request', 'Use the complete original governance request.');
    try {
      boundBookingUnit(request.body, 8388608);
      const action = m[2],
        { origin, trip, layer, call, checkScope } = await captureGovernanceRequest(
          repo,
          request,
          m[1],
          action,
          options
        );
      if (action === 'context') {
        z.object({}).strict().parse(request.body);
        const v = governanceOriginalContext.parse(
          await call('get_family_plan_governance_context_v2', { p_trip_id: trip, p_layer: layer })
        );
        checkScope(v.scope);
        if (v.scope.layer !== layer) governanceFailure('Another governance layer was returned.');
        return v;
      }
      const p = governanceOriginalIntent.parse(request.body);
      if (p.source_url.replace(/\/$/, '') !== origin.replace(/\/$/, ''))
        governanceFailure('Keep the original governance server.');
      checkScope(p.command.scope, action === 'commands');
      if (request.headers?.['x-idempotency-key'] !== p.command.operation_id)
        governanceFailure('Keep the exact original retry identity.');
      const outcome = async (cancel = false) => {
        const v = checkedGovernanceOriginalOutcome(
          p,
          await call('get_family_plan_governance_outcome_v2', { p_command: p.command, p_cancel: cancel })
        );
        checkScope(v.current_scope);
        return v;
      };
      if (action !== 'commands') {
        const v = await outcome(action === 'cancel');
        if (v.status !== 'unknown') repo.invalidate(trip);
        return v;
      }
      const receipt = checkedGovernanceOriginalReceipt(
          p,
          await call('execute_family_plan_governance_v2', { p_command: p.command })
        ),
        result = await outcome();
      if (
        result.status !== 'committed' ||
        governanceOriginalIdentity(receipt) !== governanceOriginalIdentity(result.acknowledgement)
      )
        governanceFailure('No matching durable governance decision is confirmed. Keep the original.');
      repo.invalidate(trip);
      return receipt;
    } catch (e) {
      if ((e as { code?: string }).code === '54000')
        throw new FamilyApiError(
          409,
          'governance_original_bound',
          'Governance data exceeds its supported bound. The original remains retained.'
        );
      return visitCommandFailure(e);
    }
  };
}

async function captureGovernanceRequest(
  repo: FamilyFrontendRepository,
  request: FamilyRequest,
  selector: string,
  action: string,
  options: GovernanceHandlerOptions
) {
  const owner = ['commands', 'cancel'].includes(action) ? captureWriteSession() : captureReadSession(),
    source = options.source ?? getSupabaseUrl,
    origin = source(),
    auth = options.auth ?? stayAuthIdentity,
    rpc = options.rpc ?? locationRpc,
    opening = useTripStore.getState().trip?.id,
    root = repo.captureContext(undefined, { revision: false });
  let tripCheck = () => {};
  const check = () => {
    owner.assertCurrent();
    root.assertCurrent();
    tripCheck();
    if (request.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    if (source() !== origin || useTripStore.getState().trip?.id !== opening)
      governanceFailure('The original governance server or open Trip changed.');
  };
  check();
  const identity = await auth();
  check();
  const actor = await repo.session();
  check();
  const trip = await repo.tripUuid(selector);
  check();
  tripCheck = repo.captureContext(trip, { revision: false }).assertCurrent;
  const ids = (await repo.views()).ids,
    layer = repo.getLayer(trip);
  check();
  const fence = async () => {
    check();
    const a = await auth();
    check();
    const s = await repo.session();
    check();
    if (
      identity.user_id !== actor.userId ||
      a.user_id !== identity.user_id ||
      a.session_id !== identity.session_id ||
      s.userId !== actor.userId ||
      s.familyId !== actor.familyId ||
      s.personId !== actor.personId ||
      repo.knownViews()?.ids !== ids ||
      repo.getLayer(trip) !== layer ||
      (opening !== undefined && String(opening) !== String(ids.register('trip', trip)))
    )
      governanceFailure('The original governance session ended.');
  };
  const checkScope = (
    s: { trip_id: string; user_id: string; family_id: string; person_id: string; session_id: string },
    current = true
  ) => {
    if (
      s.trip_id !== trip ||
      s.user_id !== actor.userId ||
      s.family_id !== actor.familyId ||
      s.person_id !== actor.personId ||
      (current && s.session_id !== identity.session_id)
    )
      governanceFailure('This original belongs to another account or sign-in.');
  };
  const call = async (name: string, args: Record<string, unknown>) => {
    await fence();
    const v = await rpc(name, args);
    await fence();
    boundBookingUnit(v, 8388608);
    return v;
  };
  await fence();
  return { origin, trip, layer, call, checkScope };
}
