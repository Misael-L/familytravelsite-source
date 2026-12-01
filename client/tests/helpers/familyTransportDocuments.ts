import { transportDocument, type TransportDocument } from '../../src/integrations/family/transportDocumentContract';
import fixture from '../fixtures/transport-document-v1.json';
export const transportFixture = () => transportDocument.parse(structuredClone(fixture));
export function transportRow(document: TransportDocument, trip: string) {
  const h = document.header;
  return {
    record: {
      id: document.reservation_id,
      trip_id: trip,
      ...h,
      timing_kind: 'leg_schedule',
      time_zone: null,
      start_trip_day_id: null,
      end_trip_day_id: null,
      starts_at: null,
      ends_at: null,
      place_id: null,
      hotel_id: null,
      schedule_item_id: null,
      metadata: {},
      sort_order: 0,
      created_at: '2026-11-29T00:00:00Z',
    },
    dates: {
      trip_id: trip,
      reservation_id: document.reservation_id,
      revision: 1,
      start_date: null,
      end_date: null,
      start_day_id: null,
      end_day_id: null,
    },
    visit_state: 'none',
    endpoints: document.route.endpoints.map(({ source, ...e }) => ({
      ...e,
      reservation_id: document.reservation_id,
      airport_id: source.kind === 'airport' ? source.id : null,
      place_id: source.kind === 'place' ? source.id : null,
      time_zone: null,
      local_time: null,
      local_date: null,
    })),
    legs: document.route.legs.map(({ carrier, ...l }) => ({
      ...l,
      reservation_id: document.reservation_id,
      airline_id: carrier.kind === 'airline' ? carrier.id : null,
    })),
  };
}
export function transportSnapshot(
  document: TransportDocument | undefined,
  scope: { trip_id: string; family_id: string; user_id: string; person_id: string },
  revision = 1
) {
  return {
    format: 'family.transport-booking-view.v1',
    booking_view: {
      version: 1,
      ...scope,
      trip_revision: revision,
      days: [],
      bookings: document ? [transportRow(document, scope.trip_id)] : [],
    },
    documents: document
      ? [
          {
            format: 'family.transport-document-state.v1',
            trip_id: scope.trip_id,
            trip_revision: revision,
            schedule_revision: 1,
            document,
          },
        ]
      : [],
  };
}
