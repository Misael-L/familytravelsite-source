import { transportFixture, transportRow, transportSnapshot } from './familyTransportDocuments';
export const conversionScope = {
  version: 1 as const,
  layer: 'published' as const,
  trip_id: '10000000-0000-4000-8000-000000000001',
  family_id: '20000000-0000-4000-8000-000000000001',
  user_id: '30000000-0000-4000-8000-000000000001',
  person_id: '40000000-0000-4000-8000-000000000001',
  session_id: '50000000-0000-4000-8000-000000000001',
};
export async function conversionProtocolFixture() {
  const d = transportFixture(),
    row = transportRow(d, conversionScope.trip_id);
  const original = {
    format: 'family.transport-legacy-snapshot.v1',
    trip_id: conversionScope.trip_id,
    reservation: { ...row.record, timing_kind: 'legacy_unclassified', metadata: { raw: [1, null, 'preserve'] } },
    endpoints: row.endpoints,
    legs: row.legs,
    calendar: null,
    file_links: [],
    expenses: [],
    stay_links: [],
  };
  const original_json = JSON.stringify(original);
  const digest = Array.from(
    new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(original_json))),
    (v) => v.toString(16).padStart(2, '0')
  ).join('');
  const observation = { trip_revision: 3, state_sha256: digest };
  const context = {
    format: 'family.transport-conversion-context.v1',
    reservation_id: d.reservation_id,
    scope: conversionScope,
    observation,
    original,
    original_json,
    admission: { convert: true },
    native_controls: false as const,
  };
  const command = {
    format: 'family.transport-conversion-command.v1',
    operation_id: '60000000-0000-4000-8000-000000000001',
    scope: conversionScope,
    observation,
    document: d,
    resolution_note: 'Explicit interpretation; retain original clocks.',
  };
  const snapshot = transportSnapshot(
    d,
    {
      trip_id: conversionScope.trip_id,
      family_id: conversionScope.family_id,
      user_id: conversionScope.user_id,
      person_id: conversionScope.person_id,
    },
    3
  );
  const current = snapshot.documents[0];
  const state = {
    format: 'family.transport-conversion-state.v1',
    trip_id: conversionScope.trip_id,
    reservation_id: d.reservation_id,
    original_sha256: digest,
    original,
    original_json,
    initial_document: d,
    resolution_note: command.resolution_note,
    state: current,
  };
  const view = {
    ...snapshot,
    format: 'family.transport-booking-view.v2',
    conversions: [state],
    booking_view: {
      ...snapshot.booking_view,
      bookings: snapshot.booking_view.bookings.map((b) => ({
        ...b,
        record: { ...b.record, conversion_original_sha256: digest },
      })),
    },
  };
  const receipt = {
    format: 'family.transport-conversion-receipt.v1',
    state: 'published',
    trip_id: conversionScope.trip_id,
    reservation_id: d.reservation_id,
    operation_id: command.operation_id,
    changed: true,
    read_current_required: true,
  };
  const outcome = {
    format: 'family.transport-conversion-outcome.v1',
    trip_id: conversionScope.trip_id,
    reservation_id: d.reservation_id,
    operation_id: command.operation_id,
    current_scope: conversionScope,
    status: 'committed',
    acknowledgement: receipt,
  };
  return { context, command, state, view, receipt, outcome };
}
