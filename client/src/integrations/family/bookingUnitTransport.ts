import api from '../../api/client';
import { bookingUnitContextRequest, bookingUnitUrl, boundBookingUnit } from './bookingUnitContract';
import {
  bookingUnitAnyContext,
  bookingUnitOriginal as bookingUnitIntent,
  checkedBookingUnitOriginalOutcome as checkedBookingUnitOutcome,
  checkedBookingUnitOriginalReceipt as checkedBookingUnitReceipt,
  type BookingUnitOriginal as BookingUnitIntent,
} from './bookingUnitVersions';
const path = (p: BookingUnitIntent) => bookingUnitUrl(p.command.scope.trip_id);
const options = (p: BookingUnitIntent) => ({ headers: { 'X-Idempotency-Key': p.command.operation_id } });
export const familyBookingUnitRepo = {
  context: async (
    trip: string | number,
    reservation: string,
    action: 'create' | 'update',
    ordinary = false,
    selection: boolean | { timed?: boolean; hotel?: boolean; conversion?: boolean } = false
  ) => {
    const timed = typeof selection === 'boolean' ? selection : selection.timed,
      hotel = typeof selection === 'object' && selection.hotel;
    const conversion = typeof selection === 'object' && selection.conversion;
    if (conversion && action !== 'update') throw new Error('Conversions require an existing booking.');
    const version = conversion ? 6 : hotel ? 5 : timed ? 3 : ordinary ? 2 : 1;
    const input = {
      ...bookingUnitContextRequest.parse({ reservation_id: reservation, action }),
      ...(version > 1 ? { protocol: `family.booking-unit.v${version}` } : {}),
    };
    const raw = (await api.post(bookingUnitUrl(trip) + '/context', input)).data;
    boundBookingUnit(raw, version > 1 ? 16777216 : 393216);
    const value = bookingUnitAnyContext.parse(raw);
    if (value.format !== `family.booking-unit-context.v${version}`)
      throw new Error('Wrong original booking context version');
    return value;
  },
  execute: async (original: BookingUnitIntent) => {
    const p = bookingUnitIntent.parse(original);
    return checkedBookingUnitReceipt(p, (await api.post(path(p) + '/commands', p, options(p))).data);
  },
  outcome: async (original: BookingUnitIntent, cancel = false) => {
    const p = bookingUnitIntent.parse(original);
    return checkedBookingUnitOutcome(
      p,
      (await api.post(path(p) + (cancel ? '/cancel' : '/outcome'), p, options(p))).data
    );
  },
};
