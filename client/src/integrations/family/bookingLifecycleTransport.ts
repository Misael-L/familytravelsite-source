import api from '../../api/client';
import {
  bookingLifecycleContextRequest,
  checkedLifecycleContext,
  checkedLifecycleProposals,
} from './bookingLifecycleContextContract';
import {
  bookingLifecycleIntent,
  bookingLifecycleUrl,
  boundLifecycle,
  checkedLifecycleOutcome,
  checkedLifecycleReceipt,
  isLifecycleReview,
  type BookingLifecycleIntent,
} from './bookingLifecycleContract';
import { bookingLifecycleProfileEnabled } from './bookingLifecycleProfile';
const base = (p: BookingLifecycleIntent) => bookingLifecycleUrl(p.command.scope.trip_id);
const options = (p: BookingLifecycleIntent, signal?: AbortSignal) => ({
  signal,
  headers: { 'X-Idempotency-Key': p.command.operation_id },
});
export const familyBookingLifecycleRepo = {
  context: async (trip: string, reservation: string, signal?: AbortSignal) => {
    const input = bookingLifecycleContextRequest.parse({ reservation_id: reservation });
    const raw = (await api.post(bookingLifecycleUrl(trip) + '/context', input, { signal })).data;
    boundLifecycle(raw, 524288);
    return checkedLifecycleContext(raw, trip, reservation, bookingLifecycleProfileEnabled());
  },
  proposals: async (trip: string, signal?: AbortSignal) => {
    const raw = (await api.post(bookingLifecycleUrl(trip) + '/proposals', {}, { signal })).data;
    boundLifecycle(raw, 1048576);
    const result = checkedLifecycleProposals(raw, bookingLifecycleProfileEnabled());
    if (result.scope.trip_id !== trip) throw new Error('The proposal queue belongs to another Trip.');
    return result;
  },
  execute: async (original: BookingLifecycleIntent, signal?: AbortSignal) => {
    const p = bookingLifecycleIntent.parse(original);
    return checkedLifecycleReceipt(
      p,
      (await api.post(base(p) + (isLifecycleReview(p) ? '/reviews' : '/commands'), p, options(p, signal))).data
    );
  },
  outcome: async (original: BookingLifecycleIntent, cancel = false, signal?: AbortSignal) => {
    const p = bookingLifecycleIntent.parse(original),
      suffix = isLifecycleReview(p) ? (cancel ? '/review-cancel' : '/review-outcome') : cancel ? '/cancel' : '/outcome';
    return checkedLifecycleOutcome(p, (await api.post(base(p) + suffix, p, options(p, signal))).data);
  },
};
