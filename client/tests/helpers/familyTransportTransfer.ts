import { transportExportProtectedKeys } from '../../src/integrations/family/transportTransferContract';
import { conversionProtocolFixture, conversionScope } from './familyTransportConversion';
import { transportSnapshot } from './familyTransportDocuments';
export async function transferFixture() {
  const source = await conversionProtocolFixture(),
    old = source.command.document;
  const ids = [old.reservation_id, ...old.route.endpoints.map((e) => e.id), ...old.route.legs.map((l) => l.id)];
  const mapping = new Map(ids.map((id, i) => [id, `90000000-0000-4000-8000-${(i + 1).toString().padStart(12, '0')}`]));
  const document = JSON.parse(
    JSON.stringify(old, (_key, value: unknown) => (typeof value === 'string' ? (mapping.get(value) ?? value) : value))
  ) as typeof old;
  document.header.status = 'pending';
  document.header.confirmation_code = null;
  for (const l of document.route.legs) l.confirmation_code = null;
  const target = {
    trip_id: '80000000-0000-4000-8000-000000000001',
    family_id: conversionScope.family_id,
    user_id: conversionScope.user_id,
    person_id: conversionScope.person_id,
  };
  const packet = transportSnapshot(document, target, 3);
  const origin = {
    format: 'family.transport-copy-origin.v1',
    trip_id: target.trip_id,
    reservation_id: document.reservation_id,
    original_retained: true as const,
    original: { trip_id: source.state.trip_id, reservation_id: source.state.reservation_id },
    state: packet.documents[0],
  };
  const view = {
    ...packet,
    format: 'family.transport-booking-view.v3',
    conversions: [],
    copy_origins: [origin],
    booking_view: {
      ...packet.booking_view,
      bookings: packet.booking_view.bookings.map((b) => ({
        ...b,
        record: { ...b.record, conversion_original_sha256: null, copy_origin_retained: true },
      })),
    },
  };
  const original_json = source.state.original_json;
  const portable = {
    format: 'family.transport-conversion-export.v1',
    trip_id: source.state.trip_id,
    reservation_id: source.state.reservation_id,
    original_json,
    sha256: source.state.original_sha256,
    initial_document: source.state.initial_document,
    resolution_note: source.state.resolution_note,
    converted_at: '2026-11-30T00:00:00Z',
    policy: {
      format: 'family.transport-provenance-export-policy.v1',
      exact_original: false as const,
      original_retained_in_database: true as const,
      protected_fields: [...transportExportProtectedKeys],
      file_links: 'active_inventory_only',
      expenses: 'exported_expenses_only',
      omitted_file_links: 0,
      omitted_expenses: 0,
    },
  };
  return { source, document, origin, view, portable };
}
export async function replacePortableJSON<T extends { original_json: string; sha256: string }>(
  portable: T,
  original: unknown
): Promise<T> {
  const original_json = JSON.stringify(original),
    sha256 = Array.from(
      new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(original_json))),
      (v) => v.toString(16).padStart(2, '0')
    ).join('');
  return { ...portable, original_json, sha256 };
}
