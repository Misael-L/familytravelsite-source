import { stayAuthIdentity } from '@family/backend/supabase/stayRpc';
import { useTripStore } from '../../store/tripStore';
import { captureReadSession } from '../../sync/readSession';
import { captureWriteSession } from '../../sync/writeSession';
import { getSupabaseUrl } from './legacy/data/supabase/env';
import { NOT_HANDLED } from './listHandler';
import { locationRpc } from './planLocations';
import { FamilyApiError, type FamilyFrontendRepository } from './repository';
import { stayManagementView } from './stayChangeContract';
import {
  boundStayValue,
  checkedStayContext,
  checkedStayOutcome,
  checkedStayReceipt,
  isStayReview,
  stayManagementContextRequest,
  stayManagementOriginal,
  stayManagementPageRequest,
  stayManagementRpc,
  stayOriginalIdentity,
  stayProtocolFailure,
} from './stayManagementProtocol';
import type { FamilyRequest } from './transport';
import { visitCommandFailure } from './visitCommands';

type HandlerOptions = { source?: () => string; rpc?: typeof locationRpc; auth?: typeof stayAuthIdentity };
async function captureStayRequest(
  repo: FamilyFrontendRepository,
  request: FamilyRequest,
  tripKey: string,
  action: string,
  options: HandlerOptions
) {
  const source = options.source ?? getSupabaseUrl,
    rpc = options.rpc ?? locationRpc,
    auth = options.auth ?? stayAuthIdentity;
  const owner = ['commands', 'cancel'].includes(action) ? captureWriteSession() : captureReadSession(),
    origin = source(),
    openingTrip = useTripStore.getState().trip?.id,
    initial = repo.captureContext(undefined, { revision: false });
  let tripCheck = () => {};
  const check = () => {
    owner.assertCurrent();
    initial.assertCurrent();
    tripCheck();
    if (request.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    if (source() !== origin || useTripStore.getState().trip?.id !== openingTrip)
      stayProtocolFailure('The lodging server or open Trip changed.');
  };
  check();
  const identity = await auth();
  check();
  const actor = await repo.session();
  check();
  const trip = await repo.tripUuid(tripKey);
  check();
  tripCheck = repo.captureContext(trip, { revision: false }).assertCurrent;
  const ids = (await repo.views()).ids;
  check();
  const checkScope = (
    s: { trip_id: string; family_id: string; user_id: string; person_id: string; session_id: string },
    current = true
  ) => {
    if (
      s.trip_id !== trip ||
      s.family_id !== actor.familyId ||
      s.user_id !== actor.userId ||
      s.person_id !== actor.personId ||
      (current && s.session_id !== identity.session_id)
    )
      stayProtocolFailure('The lodging response or original belongs to another account or sign-in.');
  };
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
      ids !== repo.knownViews()?.ids ||
      repo.getLayer(trip) !== 'published' ||
      (openingTrip !== undefined && String(openingTrip) !== String(ids.register('trip', trip)))
    )
      stayProtocolFailure('The original lodging session or published itinerary ended.');
  };
  const call = async (name: string, args: Record<string, unknown>, limit = 139264) => {
    await fence();
    const result = await rpc(name, args);
    await fence();
    boundStayValue(result, limit);
    return result;
  };
  await fence();
  return { origin, trip, checkScope, call };
}
type RequestTarget = Awaited<ReturnType<typeof captureStayRequest>>;
async function readStayRequest(request: FamilyRequest, action: string, target: RequestTarget) {
  const { trip, checkScope, call } = target;
  if (action === 'view' || action === 'page') {
    const page = stayManagementPageRequest.parse(action === 'page' ? request.body : {});
    const view = stayManagementView.parse(
      await call(
        'get_family_stay_management_view_v1',
        {
          p_trip_id: trip,
          p_after: page.after,
          p_limit: page.limit,
        },
        4 * 1024 * 1024
      )
    );
    checkScope(view.scope);
    if (page.after && page.after.trip_revision !== view.revision)
      stayProtocolFailure('The lodging Trash snapshot changed. Reload it before continuing.');
    return view;
  }
  if (action === 'context') {
    const input = stayManagementContextRequest.parse(request.body);
    const context = checkedStayContext(
      input,
      await call(
        input.kind === 'create' ? 'get_family_stay_creation_context_v1' : 'get_family_stay_change_context_v1',
        input.kind === 'create'
          ? { p_trip_id: trip, p_location_id: input.location_id, p_with_booking: input.with_booking }
          : { p_trip_id: trip, p_stay_id: input.stay_id, p_selection: input.selection }
      )
    );
    checkScope(context.scope);
    return context;
  }
}
async function writeStayRequest(
  repo: FamilyFrontendRepository,
  request: FamilyRequest,
  action: string,
  target: RequestTarget
) {
  const { origin, trip, checkScope, call } = target;
  const p = stayManagementOriginal.parse(request.body),
    c = p.command;
  if (p.source_url.replace(/\/$/, '') !== origin.replace(/\/$/, ''))
    stayProtocolFailure('Original lodging work belongs to its original server.');
  checkScope(c.scope, action === 'commands');
  if (request.headers?.['x-idempotency-key'] !== c.operation_id)
    stayProtocolFailure('The retry header must identify the exact original lodging operation.');
  const outcome = async (cancel = false) => {
    const result = checkedStayOutcome(
      p,
      await call(stayManagementRpc[p.kind][1], {
        p_command: c,
        p_cancel: cancel,
      })
    );
    checkScope(result.current_scope);
    return result;
  };
  if (action !== 'commands') {
    const result = await outcome(action === 'cancel');
    if (!['unknown', 'proposed'].includes(result.status)) repo.invalidate(trip);
    return result;
  }
  const receipt = checkedStayReceipt(p, await call(stayManagementRpc[p.kind][0], { p_command: c }));
  if (
    (p.kind === 'create' || p.kind === 'change') &&
    receipt.status !== (p.command.publication === 'direct' ? 'committed' : 'proposed')
  )
    stayProtocolFailure('The submission response changed the original Direct or Propose choice.');
  if (isStayReview(p)) {
    // Review receipts identify the author's operation. Bind them to the review via its exact outcome.
    const result = await outcome();
    if (result.status !== 'committed' || stayOriginalIdentity(receipt) !== stayOriginalIdentity(result.acknowledgement))
      stayProtocolFailure('The review has no matching original acknowledgement. Keep the original work.');
  }
  repo.invalidate(trip);
  return receipt;
}
/** Exact-source website protocol. This does not admit the legacy accommodation writers. */
export function createStayManagementHandler(repo: FamilyFrontendRepository, options: HandlerOptions = {}) {
  return async (request: FamilyRequest) => {
    const match = request.pathname.match(
      /^\/trips\/([^/]+)\/family\/stay-management(?:\/(page|context|commands|outcome|cancel))?$/
    );
    if (!match) return NOT_HANDLED;
    const action = match[2] ?? 'view';
    if (
      request.method !== (action === 'view' ? 'GET' : 'POST') ||
      request.query.size ||
      request.headers?.['x-base-updated-at']
    )
      throw new FamilyApiError(400, 'stay_management_request', 'Use the explicit complete lodging request.');
    try {
      boundStayValue(request.body ?? null);
      const target = await captureStayRequest(repo, request, match[1], action, options);
      return ['view', 'page', 'context'].includes(action)
        ? await readStayRequest(request, action, target)
        : await writeStayRequest(repo, request, action, target);
    } catch (error) {
      return visitCommandFailure(error);
    }
  };
}
export async function handleFamilyStayManagement(repo: FamilyFrontendRepository, request: FamilyRequest) {
  return createStayManagementHandler(repo)(request);
}
