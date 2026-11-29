import api from '../../api/client';
import { bookingCreationContext, bookingCreationOutcome, bookingCreationReceipt, type BookingCreationIntent } from './bookingCreationContract';
import { savedLocationResponse } from './planLocations';
export const bookingCreationUrl = (trip: string) => `/trips/${trip}/family/booking-create`;
const options = (p: BookingCreationIntent) => ({ headers: { 'X-Idempotency-Key': p.command.operation_id } });
/** Shared by a captured form and explicit original-operation recovery, never generic queue replay. */
export const familyBookingCreationRepo = {
  context: async (trip: string) => savedLocationResponse(bookingCreationContext, (await api.get(bookingCreationUrl(trip))).data),
  create: async (p: BookingCreationIntent) => savedLocationResponse(bookingCreationReceipt,
    (await api.post(bookingCreationUrl(p.command.scope.trip_id), p, options(p))).data),
  outcome: async (p: BookingCreationIntent) => savedLocationResponse(bookingCreationOutcome,
    (await api.post(bookingCreationUrl(p.command.scope.trip_id) + '/outcome', p, options(p))).data),
  cancel: async (p: BookingCreationIntent) => savedLocationResponse(bookingCreationOutcome,
    (await api.post(bookingCreationUrl(p.command.scope.trip_id) + '/cancel', p, options(p))).data),
};
