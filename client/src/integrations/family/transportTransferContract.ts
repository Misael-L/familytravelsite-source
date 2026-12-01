import { z } from 'zod';
import { locationId } from './planLocationContract';
import { transportLegacySnapshot } from './transportConversionContract';
import { verifyTransportOriginalText } from './transportConversionOperations';
import { transportDocument, transportDocumentState } from './transportDocumentContract';
export const transportExportProtectedKeys = [
  'recovery_xid',
  'calendar_feed_token',
  'storage_path',
  'apns_token',
  'device_token',
  'push_token',
  'feed_token',
  'public_url',
  'mapbox_public_token',
  'carto_api_key',
  'session_id',
  'original_session_id',
  'request_sha256',
  'access_token',
  'refresh_token',
  'authorization',
  'service_role_key',
] as const;
const reference = z.object({ trip_id: locationId, reservation_id: locationId }).strict();
export const transportCopyOrigin = z
  .object({
    format: z.literal('family.transport-copy-origin.v1'),
    trip_id: locationId,
    reservation_id: locationId,
    original_retained: z.literal(true),
    original: reference.nullable(),
    state: transportDocumentState.nullable(),
  })
  .strict()
  .refine(
    (o) =>
      (!o.state || (o.state.trip_id === o.trip_id && o.state.document.reservation_id === o.reservation_id)) &&
      (!o.original || (o.original.trip_id !== o.trip_id && o.original.reservation_id !== o.reservation_id)),
    'Copy lineage must name its own current booking and a separate retained original.'
  );
export const transportConversionExport = z
  .object({
    format: z.literal('family.transport-conversion-export.v1'),
    trip_id: locationId,
    reservation_id: locationId,
    original_json: z.string().refine((s) => new TextEncoder().encode(s).length <= 4194304),
    sha256: z.string().regex(/^[a-f0-9]{64}$/),
    initial_document: transportDocument,
    resolution_note: z.string(),
    converted_at: z.string(),
    policy: z
      .object({
        format: z.literal('family.transport-provenance-export-policy.v1'),
        exact_original: z.literal(false),
        original_retained_in_database: z.literal(true),
        protected_fields: z.array(z.string()).max(128),
        file_links: z.literal('active_inventory_only'),
        expenses: z.literal('exported_expenses_only'),
        omitted_file_links: z.number().int().nonnegative(),
        omitted_expenses: z.number().int().nonnegative(),
      })
      .strict(),
  })
  .strict()
  .refine(
    (p) => p.initial_document.reservation_id === p.reservation_id,
    'Portable provenance must name its own booking.'
  );
export const transportCopyExport = z
  .object({
    format: z.literal('family.transport-copy-export.v1'),
    trip_id: locationId,
    reservation_id: locationId,
    original_retained: z.literal(true),
    original: reference.nullable(),
  })
  .strict();
/** The checksum authenticates the filtered portable text, never an unfiltered database original. */
export async function checkedTransportConversionExport(raw: unknown) {
  const p = transportConversionExport.parse(raw),
    original = transportLegacySnapshot.parse(JSON.parse(p.original_json));
  if (original.trip_id !== p.trip_id || original.reservation.id !== p.reservation_id)
    throw new Error('Portable provenance owner mismatch.');
  await verifyTransportOriginalText(p.original_json, p.sha256);
  const keys = new Set(p.policy.protected_fields.map((s) => s.toLowerCase()));
  if (transportExportProtectedKeys.some((key) => !keys.has(key)))
    throw new Error('Incomplete portable provenance policy.');
  function check(value: unknown, depth = 0): void {
    if (depth > 64) throw new Error('Portable provenance depth exceeds its policy.');
    if (Array.isArray(value)) {
      for (const v of value) check(v, depth + 1);
    } else if (value && typeof value === 'object')
      for (const [k, v] of Object.entries(value)) {
        if (keys.has(k.toLowerCase())) throw new Error('Protected field remained in portable provenance.');
        check(v, depth + 1);
      }
  }
  check(original);
  check(p.initial_document);
  return p;
}
