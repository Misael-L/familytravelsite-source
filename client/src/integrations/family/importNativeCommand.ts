import type { PlannerBookingRequest } from '../../repo/plannerBookingPort';
import { hotelBookingHeaderData, prepareHotelBooking } from './hotelBookingDraft';
import type { FamilyIdentityRegistry } from './identity';
import { checkedNativeContext, type ImportNativePayload } from './importNativeDraftContract';
import { assertNativeDraftReferences } from './importNativeDraftReferences';
import { nativeBookingUnitPeople } from './nativeBookingUnit';
import { nativeTimedBookingFields } from './nativeTimedBooking';
import { transportFormDocument, type TransportFormDraft } from './transportFormDraft';

/** The exact same native validators construct both expected and submitted business intent. */
export function nativeImportCommandParts(raw: unknown, payload: ImportNativePayload, ids: FamilyIdentityRegistry) {
  const c = checkedNativeContext(raw);
  assertNativeDraftReferences(payload, c);
  if (c.kind === 'transport_proposal' && payload.kind === 'transport_proposal')
    return {
      document: transportFormDocument(
        payload.document as TransportFormDraft,
        c.context.days.map((d) => ({ ...d, civil_day: d.civil_day ?? null }))
      ),
      publication: payload.publication,
      travelers: [...payload.travelers].sort(),
    };
  if (c.kind === 'transport' && payload.kind === 'transport')
    return transportFormDocument(
      payload.document as TransportFormDraft,
      c.days.map((d) => ({ ...d, civil_day: d.civil_day ?? null }))
    );
  const request: PlannerBookingRequest = {
    tripId: c.context.scope.trip_id,
    original: null,
    kind: c.kind === 'hotel' ? 'hotel' : 'ordinary',
    accommodations: [],
    places: [],
    withCheckInEnd: true,
  };
  if (c.kind === 'ordinary' && payload.kind === 'ordinary') {
    const data = {
      ...payload.header,
      reservation_time: null,
      reservation_end_time: null,
      location: payload.venue.address,
      place_id: payload.venue.location_id ? ids.register('place', payload.venue.location_id) : null,
      assignment_id: payload.venue.visit_id ? ids.register('assignment', payload.venue.visit_id) : null,
      accommodation_id: null,
      metadata: {},
      endpoints: [],
      needs_review: false,
      family_timing: payload.timing,
    };
    return {
      publication: c.context.admission.direct ? 'direct' : 'propose',
      booking: nativeTimedBookingFields(c.context, request, data, [], ids),
      travelers: nativeBookingUnitPeople(
        ids,
        payload.travelers.map((id) => ids.register('person', id)),
        c.context.roster
      ),
    };
  }
  if (c.kind === 'hotel' && payload.kind === 'hotel')
    return {
      ...prepareHotelBooking(
        c.context,
        request,
        { ...hotelBookingHeaderData(payload.header), family_hotel: payload.hotel },
        []
      ),
      travelers: nativeBookingUnitPeople(
        ids,
        payload.travelers.map((id) => ids.register('person', id)),
        c.context.roster
      ),
    };
  throw new Error('The final native payload belongs to another creation context.');
}
