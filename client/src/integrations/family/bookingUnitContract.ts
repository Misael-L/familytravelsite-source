import { z } from 'zod';
import { bookingDates } from './bookingCalendarContract';
import { bookingCreationCommand, bookingCreationScope } from './bookingCreationContract';
import { bookingDetailObservation } from './bookingDetailsContract';
import { FamilyApiError } from './errors';
import { locationId } from './planLocationContract';

const bytes = (n: number) =>
  z
    .string()
    .max(n)
    .refine((v) => new TextEncoder().encode(v).length <= n);
export const bookingUnitPeople = z
  .array(locationId)
  .max(2000)
  .refine(
    (ids) => ids.every((id, i) => id === id.toLowerCase() && (i === 0 || ids[i - 1] < id)),
    'Distinct sorted Person identities required'
  );
const observation = z
  .object({
    trip_revision: z.number().int().positive().safe(),
    state_sha256: z.string().regex(/^[a-f0-9]{64}$/),
    roster_sha256: z.string().regex(/^[a-f0-9]{64}$/),
  })
  .strict();
export const bookingUnitChanges = z
  .object({
    title: bytes(4096)
      .refine((s) => !!s.trim())
      .optional(),
    status: z.enum(['pending', 'confirmed']).optional(),
    notes: bytes(65536).nullable().optional(),
    confirmation_code: bytes(4096).nullable().optional(),
    url: bytes(8192)
      .regex(/^https?:\/\/[^\s/?#@]+(?::[0-9]+)?(?:[/?#][^\s]*)?$/i)
      .nullable()
      .optional(),
    dates: bookingDates.optional(),
  })
  .strict();
const common = {
  format: z.literal('family.booking-unit.v1'),
  publication: z.enum(['direct', 'propose']),
  operation_id: locationId,
  reservation_id: locationId,
  scope: bookingCreationScope,
  observation,
  travelers: bookingUnitPeople,
};
export const bookingUnitCommand = z
  .discriminatedUnion('action', [
    z.object({ ...common, action: z.literal('create'), booking: bookingCreationCommand.shape.booking }).strict(),
    z.object({ ...common, action: z.literal('update'), booking: bookingUnitChanges }).strict(),
  ])
  .refine((p) => p.operation_id !== p.reservation_id, 'Distinct operation and booking identities required');
export const bookingUnitContext = z
  .object({
    format: z.literal('family.booking-unit-context.v1'),
    scope: bookingCreationScope,
    reservation_id: locationId,
    action: z.enum(['create', 'update']),
    state: z.object({ booking: bookingDetailObservation, travelers: bookingUnitPeople }).strict().nullable(),
    roster: bookingUnitPeople,
    observation,
    admission: z.object({ direct: z.boolean(), propose: z.boolean() }).strict(),
    native_controls: z.boolean(),
  })
  .strict()
  .refine(
    (c) =>
      c.action === 'create'
        ? c.state === null
        : c.state !== null &&
          c.state.booking.record.id === c.reservation_id &&
          c.state.booking.record.trip_id === c.scope.trip_id &&
          c.state.booking.dates.reservation_id === c.reservation_id &&
          c.state.booking.dates.trip_id === c.scope.trip_id,
    'Context must bind the original booking and Trip'
  );
export const bookingUnitReceipt = z
  .object({
    format: z.literal('family.booking-unit-receipt.v1'),
    operation_id: locationId,
    trip_id: locationId,
    reservation_id: locationId,
    action: z.enum(['create', 'update']),
    status: z.enum(['committed', 'proposed', 'rejected', 'cancelled']),
    changed: z.boolean(),
    read_current_required: z.literal(true),
  })
  .strict()
  .refine((r) => r.status === 'committed' || !r.changed, 'An unpublished decision cannot change a booking');
export const bookingUnitOutcome = z
  .object({
    format: z.literal('family.booking-unit-outcome.v1'),
    current_scope: bookingCreationScope,
    operation_id: locationId,
    trip_id: locationId,
    reservation_id: locationId,
    status: z.enum(['unknown', 'committed', 'proposed', 'rejected', 'cancelled']),
    acknowledgement: bookingUnitReceipt.nullable(),
  })
  .strict()
  .refine(
    (o) =>
      o.current_scope.trip_id === o.trip_id &&
      (o.status === 'unknown' ? o.acknowledgement === null : o.status === 'cancelled' || o.acknowledgement !== null) &&
      (!o.acknowledgement ||
        (o.status === o.acknowledgement.status &&
          o.trip_id === o.acknowledgement.trip_id &&
          o.reservation_id === o.acknowledgement.reservation_id &&
          o.operation_id === o.acknowledgement.operation_id)),
    'Outcome must bind the original decision'
  );
export const bookingUnitIntent = z
  .object({
    format: z.literal('family.booking-unit-intent.v1'),
    source_url: z
      .string()
      .url()
      .max(2048)
      .refine((s) => {
        const u = new URL(s);
        return (
          ['http:', 'https:'].includes(u.protocol) &&
          !u.username &&
          !u.password &&
          !u.search &&
          !u.hash &&
          u.pathname === '/'
        );
      }),
    command: bookingUnitCommand,
  })
  .strict();
export type BookingUnitContext = z.infer<typeof bookingUnitContext>;
export type BookingUnitCommand = z.infer<typeof bookingUnitCommand>;
export type BookingUnitIntent = z.infer<typeof bookingUnitIntent>;
export const bookingUnitContextRequest = z
  .object({ reservation_id: locationId, action: z.enum(['create', 'update']) })
  .strict();
export const bookingUnitUrl = (trip: string | number) => `/trips/${trip}/family/booking-unit`;
export function bookingUnitFailure(message: string): never {
  throw new FamilyApiError(409, 'booking_unit_original_changed', message);
}
export function boundBookingUnit(value: unknown, bytes = 147456) {
  const text = JSON.stringify(value);
  if (typeof text !== 'string' || new TextEncoder().encode(text).length > bytes)
    throw new FamilyApiError(400, 'booking_unit_bound', 'The complete booking request exceeds its bound.');
}
export function checkedBookingUnitReceipt(
  p: {
    command: {
      scope: { trip_id: string };
      operation_id: string;
      reservation_id: string;
      action: 'create' | 'update';
      publication: 'direct' | 'propose';
    };
  },
  raw: unknown
) {
  const a = bookingUnitReceipt.parse(raw),
    c = p.command;
  if (
    a.trip_id !== c.scope.trip_id ||
    a.operation_id !== c.operation_id ||
    a.reservation_id !== c.reservation_id ||
    a.action !== c.action ||
    a.status !== (c.publication === 'direct' ? 'committed' : 'proposed')
  )
    bookingUnitFailure('The booking receipt differs from the original operation or publication choice.');
  return a;
}

/** Shape checks alone cannot bind a server acknowledgement to the dispatched original. */
export function checkedBookingUnitOutcome(p: BookingUnitIntent, raw: unknown) {
  const result = bookingUnitOutcome.parse(raw),
    s = result.current_scope,
    c = p.command;
  if (
    result.operation_id !== c.operation_id ||
    result.trip_id !== c.scope.trip_id ||
    result.reservation_id !== c.reservation_id ||
    s.family_id !== c.scope.family_id ||
    s.user_id !== c.scope.user_id ||
    s.person_id !== c.scope.person_id ||
    (['proposed', 'rejected'].includes(result.status) && c.publication !== 'propose') ||
    (result.acknowledgement && result.acknowledgement.action !== c.action)
  )
    bookingUnitFailure('The booking outcome belongs to another original. Nothing was removed.');
  return result;
}
