import api from '../../api/client';
import { bookingReviewWorkspaceView } from './bookingReviewWorkspaceContract';
import { boundBookingUnit } from './bookingUnitContract';
import {
  bookingUnitReviewIntent,
  bookingUnitReviewUrl,
  checkedBookingUnitReviewOutcome,
  checkedBookingUnitReviewReceipt,
  type BookingUnitReviewIntent,
} from './bookingUnitReviewDispatch';
import { transportProposalReviewView } from './transportProposalContract';
import { transportReviewWorkspace } from './transportWorkspaceContract';
const options = (p: BookingUnitReviewIntent) => ({ headers: { 'X-Idempotency-Key': p.command.operation_id } });
export const familyBookingUnitReviewRepo = {
  transportWorkspace: async (trip: string | number) => {
    const raw = (await api.post(bookingUnitReviewUrl(trip) + '/workspace', {})).data;
    boundBookingUnit(raw, 16777216);
    return transportReviewWorkspace.parse(raw);
  },
  transportView: async (trip: string | number) => {
    const raw = (await api.post(bookingUnitReviewUrl(trip) + '/view', { protocol: 'family.booking-unit.v7' })).data;
    boundBookingUnit(raw, 16777216);
    return transportProposalReviewView.parse(raw);
  },
  view: async (trip: string | number, ordinary = false, timed = false, hotel = false, conversion = false) => {
    const version = conversion ? 6 : hotel ? 5 : timed ? 3 : ordinary ? 2 : 1;
    const raw = (
      await api.post(
        bookingUnitReviewUrl(trip) + '/view',
        version > 1 ? { protocol: `family.booking-unit.v${version}` } : {}
      )
    ).data;
    boundBookingUnit(raw, 16777216);
    const view = bookingReviewWorkspaceView.parse(raw);
    if (view.format !== `family.booking-unit-review-view.v${version}`)
      throw new Error('Wrong booking review generation');
    return view;
  },
  execute: async (original: BookingUnitReviewIntent) => {
    const p = bookingUnitReviewIntent.parse(original);
    return checkedBookingUnitReviewReceipt(
      p,
      (await api.post(bookingUnitReviewUrl(p.command.scope.trip_id) + '/commands', p, options(p))).data
    );
  },
  outcome: async (original: BookingUnitReviewIntent, cancel = false) => {
    const p = bookingUnitReviewIntent.parse(original);
    return checkedBookingUnitReviewOutcome(
      p,
      (await api.post(bookingUnitReviewUrl(p.command.scope.trip_id) + (cancel ? '/cancel' : '/outcome'), p, options(p)))
        .data
    );
  },
};
