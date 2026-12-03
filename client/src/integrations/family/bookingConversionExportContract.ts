import { z } from 'zod';
import { bookingConversionSource } from './bookingConversionReadContract';
import { locationId } from './planLocationContract';
import { verifyTransportOriginalText } from './transportConversionOperations';
import { transportExportProtectedKeys } from './transportTransferContract';

const protectedKeys = [
  ...transportExportProtectedKeys,
  'actor_session_id',
  'actor_user_id',
  'source_operation_id',
  'recorded_xid',
];
const kind = z.enum(['hotel', 'restaurant', 'event', 'tour', 'parking', 'other']);
const policy = z
  .object({
    format: z.literal('family.booking-conversion-export-policy.v1'),
    exact_original: z.literal(false),
    original_retained_in_database: z.literal(true),
    protected_fields: z.array(z.string()).max(128),
    file_links: z.literal('active_inventory_only'),
    expenses: z.literal('exported_expenses_only'),
    omitted_file_links: z.number().int().nonnegative(),
    omitted_expenses: z.number().int().nonnegative(),
    omitted_expense_shares: z.number().int().nonnegative(),
    omitted_expense_payers: z.number().int().nonnegative(),
  })
  .strict();
const snapshot = z
  .object({
    json: z.string().refine((s) => new TextEncoder().encode(s).length <= 4194304),
    sha256: z.string().regex(/^[a-f0-9]{64}$/),
    policy,
  })
  .strict();
export const bookingConversionExport = z
  .object({
    format: z.literal('family.booking-conversion-export.v1'),
    trip_id: locationId,
    reservation_id: locationId,
    operation_id: locationId,
    sequence: z.number().int().positive().safe(),
    from_type: kind,
    to_type: kind,
    reason: z.string(),
    actor_person_id: locationId,
    recorded_at: z.string().datetime({ offset: true }),
    before: snapshot,
    after: snapshot,
  })
  .strict()
  .refine((r) => (r.from_type === 'hotel') !== (r.to_type === 'hotel'));
export const bookingConversionCopyExport = z
  .object({
    format: z.literal('family.booking-conversion-copy-export.v1'),
    trip_id: locationId,
    reservation_id: locationId,
    source_retained: z.literal(true),
    source: bookingConversionSource.nullable(),
  })
  .strict()
  .refine((r) => !r.source || (r.source.trip_id !== r.trip_id && r.source.reservation_id !== r.reservation_id));

/** Keep authoritative PostgreSQL JSON text intact through JSON/TextEncoder export.
 * Parsed numbers below are used only for structural checks, never rewritten. */
export async function checkedBookingConversionExport(raw: unknown) {
  const p = bookingConversionExport.parse(raw);
  for (const [name, expectedType] of [
    ['before', p.from_type],
    ['after', p.to_type],
  ] as const) {
    const part = p[name],
      keys = new Set(part.policy.protected_fields.map((s) => s.toLowerCase()));
    if (protectedKeys.some((key) => !keys.has(key))) throw new Error('Incomplete conversion export policy.');
    await verifyTransportOriginalText(part.json, part.sha256);
    const value: unknown = JSON.parse(part.json);
    const body = z
      .object({
        format: z.literal('family.booking-conversion-snapshot.v1'),
        trip_id: locationId,
        reservation: z.object({ id: locationId, trip_id: locationId, type: kind }).passthrough(),
        expenses: z.array(z.object({ id: locationId }).passthrough()),
        expense_shares: z.array(z.object({ expense_id: locationId }).passthrough()),
        expense_payers: z.array(z.object({ expense_id: locationId }).passthrough()),
      })
      .passthrough()
      .parse(value);
    if (
      body.trip_id !== p.trip_id ||
      body.reservation.id !== p.reservation_id ||
      body.reservation.trip_id !== p.trip_id ||
      body.reservation.type !== expectedType
    )
      throw new Error('Portable conversion owner or direction mismatch.');
    const expenses = new Set(body.expenses.map((e) => e.id));
    if ([...body.expense_shares, ...body.expense_payers].some((e) => !expenses.has(e.expense_id)))
      throw new Error('Portable cost allocations exceed the exported inventory.');
    function check(v: unknown, depth = 0): void {
      if (depth > 64) throw new Error('Portable conversion depth exceeds policy.');
      if (Array.isArray(v)) v.forEach((entry) => check(entry, depth + 1));
      else if (v && typeof v === 'object')
        for (const [key, entry] of Object.entries(v)) {
          if (keys.has(key.toLowerCase())) throw new Error('Protected field remained in portable conversion.');
          check(entry, depth + 1);
        }
    }
    check(value);
  }
  return p;
}
