import { z } from 'zod';
import {
  bookingLifecycleContextRequest,
  checkedLifecycleContext,
  checkedLifecycleProposals,
} from './bookingLifecycleContextContract';
import {
  bookingLifecycleIntent,
  boundLifecycle,
  checkedLifecycleOutcome,
  checkedLifecycleReceipt,
  isLifecycleReview,
  lifecycleFailure,
} from './bookingLifecycleContract';
import { captureBookingUnitRequest } from './bookingUnitHandler';
import { NOT_HANDLED } from './listHandler';
import { FamilyApiError, type FamilyFrontendRepository } from './repository';
import type { FamilyRequest } from './transport';
import { visitCommandFailure } from './visitCommands';
type Options = Parameters<typeof captureBookingUnitRequest>[4] & { qualified?: boolean; nativeLifecycle?: boolean };
function lifecycleRpc(review: boolean, dispatch: boolean, native = false) {
  const version = native ? 2 : 1;
  return review
    ? dispatch
      ? `review_family_booking_lifecycle_v${version}`
      : `get_family_booking_lifecycle_review_outcome_v${version}`
    : dispatch
      ? `save_family_booking_lifecycle_v${version}`
      : `get_family_booking_lifecycle_outcome_v${version}`;
}
const readActions = new Set(['context', 'proposals']);
async function readLifecycleRequest(
  repo: FamilyFrontendRepository,
  request: FamilyRequest,
  trip: string,
  action: string,
  options: Options
) {
  const target = await captureBookingUnitRequest(repo, request, trip, 'outcome', options);
  if (action === 'proposals') {
    z.object({}).strict().parse(request.body);
    const result = checkedLifecycleProposals(
      await target.call(
        options.nativeLifecycle
          ? 'get_family_booking_lifecycle_proposals_v2'
          : 'get_family_booking_lifecycle_proposals_v1',
        { p_trip_id: target.trip },
        1048576
      ),
      options.nativeLifecycle
    );
    target.checkScope(result.scope);
    return result;
  }
  const input = bookingLifecycleContextRequest.parse(request.body);
  const context = checkedLifecycleContext(
    await target.call(
      options.nativeLifecycle ? 'get_family_booking_lifecycle_context_v2' : 'get_family_booking_lifecycle_context_v1',
      { p_trip_id: target.trip, p_reservation_id: input.reservation_id },
      524288
    ),
    target.trip,
    input.reservation_id,
    options.nativeLifecycle
  );
  target.checkScope(context.scope);
  return context;
}

/** Explicit candidate only. No default adapter installation or hosted RPC admission. */
export function createBookingLifecycleHandler(repo: FamilyFrontendRepository, options: Options = {}) {
  return async (request: FamilyRequest) => {
    const match = request.pathname.match(
      /^\/trips\/([^/]+)\/family\/booking-lifecycle\/(context|proposals|commands|outcome|cancel|reviews|review-outcome|review-cancel)$/
    );
    if (!match) return NOT_HANDLED;
    if (!options.qualified)
      throw new FamilyApiError(
        501,
        'booking_lifecycle_unqualified',
        'Booking Trash recovery is not admitted in this adapter.'
      );
    if (request.method !== 'POST' || request.query.size || request.headers?.['x-base-updated-at'])
      throw new FamilyApiError(
        400,
        'booking_lifecycle_request',
        'Use the exact complete booking Trash or review original.'
      );
    try {
      boundLifecycle(request.body);
      const action = match[2];
      if (readActions.has(action)) return await readLifecycleRequest(repo, request, match[1], action, options);
      const p = bookingLifecycleIntent.parse(request.body);
      const review = isLifecycleReview(p),
        dispatch = action === 'commands' || action === 'reviews',
        cancel = action === 'cancel' || action === 'review-cancel';
      if (review !== action.startsWith('review')) lifecycleFailure('Use this original command’s own recovery path.');
      const target = await captureBookingUnitRequest(
        repo,
        request,
        match[1],
        dispatch ? 'commands' : cancel ? 'cancel' : 'outcome',
        options
      );
      if (p.source_url.replace(/\/$/, '') !== target.origin.replace(/\/$/, ''))
        lifecycleFailure('The original booking operation belongs to its original server.');
      target.checkScope(p.command.scope, dispatch);
      if (request.headers?.['x-idempotency-key'] !== p.command.operation_id)
        lifecycleFailure('The retry header must identify the exact original lifecycle operation.');
      const name = lifecycleRpc(review, dispatch, options.nativeLifecycle);
      const raw = await target.call(name, { p_command: p.command, ...(!dispatch ? { p_cancel: cancel } : {}) }, 65536);
      if (dispatch) {
        const receipt = checkedLifecycleReceipt(p, raw);
        repo.invalidate(target.trip);
        return receipt;
      }
      const result = checkedLifecycleOutcome(p, raw);
      target.checkScope(result.current_scope);
      if (result.status !== 'unknown') repo.invalidate(target.trip);
      return result;
    } catch (error) {
      return visitCommandFailure(error);
    }
  };
}
