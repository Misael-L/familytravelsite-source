import api from '../../api/client';
import { bookingUnitContextRequest, bookingUnitUrl, boundBookingUnit } from './bookingUnitContract';
import {
  bookingUnitOriginal as bookingUnitIntent,
  checkedBookingUnitOriginalOutcome as checkedBookingUnitOutcome,
  checkedBookingUnitOriginalReceipt as checkedBookingUnitReceipt,
  type BookingUnitOriginal as BookingUnitIntent,
} from './bookingUnitDispatch';
import { bookingUnitAnyContext } from './bookingUnitVersions';
import { transportProposalContext } from './transportProposalContract';
import { transportFormWorkspace } from './transportWorkspaceContract';
const path = (p: BookingUnitIntent) => bookingUnitUrl(p.command.scope.trip_id);
const options = (p: BookingUnitIntent) => ({ headers: { 'X-Idempotency-Key': p.command.operation_id } });
export const familyBookingUnitRepo = {
  transportWorkspace: async (trip: string | number, reservation: string, action: 'create' | 'update') => {
    const raw = (
      await api.post(
        bookingUnitUrl(trip) + '/workspace',
        bookingUnitContextRequest.parse({ reservation_id: reservation, action })
      )
    ).data;
    boundBookingUnit(raw, 16777216);
    const w = transportFormWorkspace.parse(raw);
    if (w.context.reservation_id !== reservation || w.context.action !== action)
      throw new Error('Wrong complete transport opening');
    return w;
  },
  transportContext: async (trip: string | number, reservation: string, action: 'create' | 'update') => {
    const input = {
      ...bookingUnitContextRequest.parse({ reservation_id: reservation, action }),
      protocol: 'family.booking-unit.v7',
    };
    const raw = (await api.post(bookingUnitUrl(trip) + '/context', input)).data;
    boundBookingUnit(raw, 16777216);
    const c = transportProposalContext.parse(raw);
    if (c.reservation_id !== reservation || c.action !== action) throw new Error('Wrong complete transport opening');
    return c;
  },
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
