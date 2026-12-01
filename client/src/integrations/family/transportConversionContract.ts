import { z } from 'zod';
import { locationId } from './planLocationContract';
import { plannerBookingView } from './plannerBookingContract';
import { transportDocument, transportDocumentState } from './transportDocumentContract';

const row = plannerBookingView.shape.bookings.element.shape;
const rawRow = z.record(z.string(), z.unknown());
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length;
/** Frozen legacy provenance: passthrough row schemas preserve future/unknown fields. */
export const transportLegacySnapshot = z
  .object({
    format: z.literal('family.transport-legacy-snapshot.v1'),
    trip_id: locationId,
    reservation: row.record.extend({ metadata: z.unknown() }),
    endpoints: row.endpoints,
    legs: row.legs,
    calendar: rawRow.nullable(),
    file_links: z.array(rawRow).max(2000),
    expenses: z.array(rawRow).max(2000),
    stay_links: z.array(rawRow).max(2000),
  })
  .strict()
  .superRefine((s, ctx) => {
    const id = s.reservation.id;
    const valid =
      s.reservation.trip_id === s.trip_id &&
      [...s.endpoints, ...s.legs].every((r) => r.reservation_id === id) &&
      [...s.file_links, ...s.expenses, ...s.stay_links, ...(s.calendar ? [s.calendar] : [])].every(
        (r) => r.trip_id === s.trip_id && r.reservation_id === id
      ) &&
      bytes(s) <= 4194304;
    if (!valid)
      ctx.addIssue({ code: 'custom', message: 'The complete original must belong to this booking and Trip.' });
  });
export const transportConversionObservation = z
  .object({ trip_revision: z.number().int().positive().safe(), state_sha256: digest })
  .strict();
const note = z.string().refine((s) => !!s.trim() && new TextEncoder().encode(s).length <= 4096);
/** This foundation is not a public authoring command or an offline queue format. */
export const transportConversionState = z
  .object({
    format: z.literal('family.transport-conversion-state.v1'),
    trip_id: locationId,
    reservation_id: locationId,
    original_sha256: digest,
    original: transportLegacySnapshot,
    original_json: z.string().refine((s) => new TextEncoder().encode(s).length <= 4194304),
    resolution_note: note,
    initial_document: transportDocument,
    state: transportDocumentState.nullable(),
  })
  .strict()
  .superRefine((s, ctx) => {
    const sameOwner =
      s.original.trip_id === s.trip_id &&
      s.original.reservation.id === s.reservation_id &&
      s.initial_document.reservation_id === s.reservation_id &&
      (!s.state || (s.state.trip_id === s.trip_id && s.state.document.reservation_id === s.reservation_id));
    if (
      !sameOwner ||
      !transportOriginalTextMatches(s.original_json, s.original) ||
      !preservesOriginalRoute(s.original, s.initial_document)
    )
      ctx.addIssue({
        code: 'custom',
        message: 'Conversion must preserve the original identities, header and route facts.',
      });
  });
// PostgreSQL canonical text is authoritative for opaque JSON numbers/fields.
// Its digest is checked against the actual producer in qualification; no digest
// is invented by serializing the parsed JavaScript convenience view.
export function transportOriginalTextMatches(text: string, original: unknown) {
  const ordered = (v: unknown) =>
    JSON.stringify(v, (_key, value: unknown) =>
      value && typeof value === 'object' && !Array.isArray(value)
        ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)))
        : value
    );
  try {
    return ordered(transportLegacySnapshot.parse(JSON.parse(text))) === ordered(original);
  } catch {
    return false;
  }
}
const equalFields = (a: Record<string, unknown>, b: Record<string, unknown>, fields: readonly string[]) =>
  fields.every((key) => a[key] === b[key]);
function preservesOriginalRoute(s: z.infer<typeof transportLegacySnapshot>, d: z.infer<typeof transportDocument>) {
  if (
    !equalFields(s.reservation, d.header, ['type', 'status', 'title', 'notes', 'confirmation_code', 'url']) ||
    s.endpoints.length !== d.route.endpoints.length ||
    s.legs.length !== d.route.legs.length
  )
    return false;
  const endpoints = d.route.endpoints.every((e) => {
    const old = s.endpoints.find((v) => v.id === e.id);
    return (
      !!old &&
      equalFields(old, e, ['sequence', 'role', 'name', 'code', 'latitude', 'longitude']) &&
      old.airport_id === (e.source.kind === 'airport' ? e.source.id : null) &&
      old.place_id === (e.source.kind === 'place' ? e.source.id : null)
    );
  });
  return (
    endpoints &&
    d.route.legs.every((l) => {
      const old = s.legs.find((v) => v.id === l.id);
      return (
        !!old &&
        equalFields(old, l, [
          'sequence',
          'from_endpoint_id',
          'to_endpoint_id',
          'carrier_name',
          'service_number',
          'platform',
          'seat',
          'confirmation_code',
        ]) &&
        (old.airline_id ?? null) === (l.carrier.kind === 'airline' ? l.carrier.id : null)
      );
    })
  );
}
export type TransportLegacySnapshot = z.infer<typeof transportLegacySnapshot>;
export type TransportConversionState = z.infer<typeof transportConversionState>;
