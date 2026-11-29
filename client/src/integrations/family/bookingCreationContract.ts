import { z } from 'zod';
import { bookingDates } from './bookingCalendarContract';
import { locationId } from './planLocationContract';
import { creationScope } from './plannerCreationContract';

const bytes = (bound: number) => z.string().max(bound).refine((s) => new TextEncoder().encode(s).length <= bound);
export const bookingCreationScope = creationScope.extend({ layer: z.literal('published'), session_id: locationId });
const observation = z.object({ trip_revision: z.number().int().positive().safe() }).strict();
export const bookingCreationContext = z.object({
  format: z.literal('family.booking-create-context.v1'),
  scope: bookingCreationScope,
  observation,
  admission: z.object({ create: z.boolean() }).strict(),
  native_controls: z.boolean(),
}).strict();

const booking = z.object({
  type: z.enum(['hotel', 'restaurant', 'event', 'tour', 'other']),
  status: z.enum(['pending', 'confirmed']),
  title: bytes(4096).refine((s) => !!s.trim()),
  dates: bookingDates,
  confirmation_code: bytes(4096).nullable().optional(),
  notes: bytes(65536).nullable().optional(),
  url: bytes(8192).regex(/^https?:\/\/[^\s/?#@]+(?::[0-9]+)?(?:[/?#][^\s]*)?$/i).nullable().optional(),
}).strict();

/** Strict untimed header/date contract: unsupported companions cannot be silently dropped. */
export const bookingCreationCommand = z.object({
  format: z.literal('family.booking-create.v1'),
  operation_id: locationId,
  reservation_id: locationId,
  scope: bookingCreationScope,
  observation,
  booking,
}).strict().refine((c) => c.operation_id !== c.reservation_id, 'Use distinct booking and operation identities.');

export const bookingCreationReceipt = z.object({
  format: z.literal('family.booking-create-receipt.v1'),
  state: z.literal('published'),
  operation_id: locationId,
  trip_id: locationId,
  reservation_id: locationId,
  read_current_required: z.literal(true),
}).strict();

export const bookingCreationOutcome = z.object({
  format: z.literal('family.booking-create-outcome.v1'),
  trip_id: locationId,
  reservation_id: locationId,
  operation_id: locationId,
  status: z.enum(['unknown', 'committed', 'cancelled']),
  current_scope: bookingCreationScope,
  acknowledgement: bookingCreationReceipt.nullable(),
}).strict().refine((o) => {
  if (o.current_scope.trip_id !== o.trip_id) return false;
  const receipt = o.acknowledgement;
  return o.status === 'committed'
    ? receipt !== null && receipt.trip_id === o.trip_id && receipt.reservation_id === o.reservation_id && receipt.operation_id === o.operation_id
    : receipt === null;
}, 'Outcome and original booking identities must agree.');

export type BookingCreationCommand = z.infer<typeof bookingCreationCommand>;

/** The source belongs to the retained client intent, never to database authorization. */
export const bookingCreationIntent = z.object({
  format: z.literal('family.booking-create-intent.v1'),
  source_url: z.string().url().max(2048),
  command: bookingCreationCommand,
}).strict();
export type BookingCreationIntent = z.infer<typeof bookingCreationIntent>;
