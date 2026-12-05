import { z } from 'zod';
import { bookingReviewWorkspaceView } from './bookingReviewWorkspaceContract';
import { bookingUnitFailure, boundBookingUnit } from './bookingUnitContract';
import { bookingUnitGeneration } from './bookingUnitDispatch';
import { captureBookingUnitRequest } from './bookingUnitHandler';
import {
  bookingUnitReviewIntent,
  bookingUnitReviewOriginalIdentity,
  checkedBookingUnitReviewOutcome,
  checkedBookingUnitReviewReceipt,
} from './bookingUnitReviewDispatch';
import { NOT_HANDLED } from './listHandler';
import { FamilyApiError, type FamilyFrontendRepository } from './repository';
import type { FamilyRequest } from './transport';
import { transportProposalReviewView } from './transportProposalContract';
import { transportReviewWorkspace } from './transportWorkspaceContract';
import { visitCommandFailure } from './visitCommands';

export function createBookingUnitReviewHandler(
  repo: FamilyFrontendRepository,
  options: Parameters<typeof captureBookingUnitRequest>[4] = {}
) {
  return async (request: FamilyRequest) => {
    const match = request.pathname.match(
      /^\/trips\/([^/]+)\/family\/booking-unit-review\/(workspace|view|commands|outcome|cancel)$/
    );
    if (!match) return NOT_HANDLED;
    if (request.method !== 'POST' || request.query.size || request.headers?.['x-base-updated-at'])
      throw new FamilyApiError(400, 'booking_unit_review_request', 'Use the exact original booking review request.');
    try {
      boundBookingUnit(request.body, 32768);
      const action = match[2],
        target = await captureBookingUnitRequest(repo, request, match[1], action, options);
      if (action === 'workspace') {
        z.object({}).strict().parse(request.body);
        const w = transportReviewWorkspace.parse(
          await target.call('get_family_transport_review_workspace_v1', { p_trip_id: target.trip }, 16777216)
        );
        target.checkScope(w.scope);
        return w;
      }
      if (action === 'view') {
        const parsed = z
          .union([
            z.object({}).strict(),
            z
              .object({
                protocol: z.enum([
                  'family.booking-unit.v2',
                  'family.booking-unit.v3',
                  'family.booking-unit.v4',
                  'family.booking-unit.v5',
                  'family.booking-unit.v6',
                  'family.booking-unit.v7',
                ]),
              })
              .strict(),
          ])
          .safeParse(request.body);
        if (!parsed.success) bookingUnitFailure('Use the complete booking review read.');
        const input = parsed.data;
        const version = 'protocol' in input ? bookingUnitGeneration({ format: input.protocol }) : 1;
        const view = (version === 7 ? transportProposalReviewView : bookingReviewWorkspaceView).parse(
          await target.call(`get_family_booking_unit_review_view_v${version}`, { p_trip_id: target.trip }, 16777216)
        );
        if (view.format !== `family.booking-unit-review-view.v${version}`)
          bookingUnitFailure('Wrong booking review generation');
        target.checkScope(view.scope);
        return view;
      }
      const p = bookingUnitReviewIntent.parse(request.body),
        c = p.command;
      if (p.source_url.replace(/\/$/, '') !== target.origin.replace(/\/$/, ''))
        bookingUnitFailure('Original booking review work belongs to its original server.');
      target.checkScope(c.scope, action === 'commands');
      if (request.headers?.['x-idempotency-key'] !== c.operation_id)
        bookingUnitFailure('The retry header must identify the exact original booking review attempt.');
      const outcome = async (cancel = false) => {
        const o = checkedBookingUnitReviewOutcome(
          p,
          await target.call(
            p.format === 'family.booking-unit-review-intent.v7'
              ? 'get_family_booking_unit_review_outcome_v7'
              : p.format === 'family.booking-unit-review-intent.v6'
                ? 'get_family_booking_unit_review_outcome_v6'
                : 'get_family_booking_unit_review_outcome_v2',
            { p_command: c, p_cancel: cancel }
          )
        );
        target.checkScope(o.current_scope);
        return o;
      };
      if (action !== 'commands') {
        const result = await outcome(action === 'cancel');
        if (result.status !== 'unknown') repo.invalidate(target.trip);
        return result;
      }
      const receipt = checkedBookingUnitReviewReceipt(
        p,
        await target.call(`review_family_booking_unit_v${bookingUnitGeneration(p)}`, { p_command: c })
      );
      const result = await outcome();
      if (
        result.status !== 'committed' ||
        bookingUnitReviewOriginalIdentity(result.acknowledgement) !== bookingUnitReviewOriginalIdentity(receipt)
      )
        bookingUnitFailure('The booking review has no matching durable original decision. Keep the original.');
      repo.invalidate(target.trip);
      return receipt;
    } catch (error) {
      return visitCommandFailure(error);
    }
  };
}
export async function handleFamilyBookingUnitReview(repo: FamilyFrontendRepository, request: FamilyRequest) {
  return createBookingUnitReviewHandler(repo)(request);
}
