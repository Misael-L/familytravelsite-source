import { z } from 'zod';
import { bookingDates } from './bookingCalendarContract';
import { bookingCreationScope } from './bookingCreationContract';
import { bookingDetailObservation } from './bookingDetailsContract';
import { locationId } from './planLocationContract';
import { stayCalendarSpan, stayCalendarSpanState } from './stayCalendarSpanContract';
import { stayLocation } from './stayContract';
const bytes = (limit: number) =>
  z
    .string()
    .max(limit)
    .refine((s) => new TextEncoder().encode(s).length <= limit);
const revision = z.number().int().positive().safe();
const clock = z
  .string()
  .regex(/^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/)
  .nullable();
const fields = z
  .object({
    check_in_time: clock,
    check_in_window_end: clock,
    check_out_time: clock,
    check_in_window_end_day_offset: z.union([z.literal(0), z.literal(1)]),
    time_zone: bytes(128).nullable(),
    notes: bytes(20000).nullable(),
  })
  .strict();
const stay = fields.extend({ id: locationId, location_id: locationId, dates: stayCalendarSpan });
const booking = z
  .object({
    id: locationId,
    title: bytes(4096).refine((s) => !!s.trim()),
    status: z.enum(['pending', 'confirmed']),
    dates: bookingDates,
    notes: bytes(65536).nullable(),
    confirmation_code: bytes(4096).nullable(),
    url: bytes(8192)
      .regex(/^https?:\/\/[^\s/?#@]+(?::[0-9]+)?(?:[/?#][^\s]*)?$/i)
      .nullable(),
  })
  .strict()
  .nullable();
const arrival = z.object({ id: locationId, day_id: locationId }).strict().nullable();
const observation = z.object({ trip_revision: revision, location_sha256: z.string().regex(/^[a-f0-9]{64}$/) }).strict();
export const stayCreationIntent = z
  .object({ publication: z.enum(['direct', 'propose']), stay, booking, arrival })
  .strict();
export const stayCreationCommand = stayCreationIntent
  .extend({
    format: z.literal('family.stay-create.v1'),
    operation_id: locationId,
    scope: bookingCreationScope,
    observation,
  })
  .superRefine((p, ctx) => {
    const ids = [p.operation_id, p.stay.id, p.booking?.id, p.arrival?.id]
      .filter((x): x is string => !!x)
      .map((x) => x.toLowerCase());
    if (new Set(ids).size !== ids.length)
      ctx.addIssue({ code: 'custom', message: 'Use distinct operation and child identities.' });
    if (new TextEncoder().encode(JSON.stringify(p)).length > 131072)
      ctx.addIssue({ code: 'custom', message: 'Lodging intent exceeds its bound.' });
  });
export const stayCreationContext = z
  .object({
    format: z.literal('family.stay-create-context.v1'),
    scope: bookingCreationScope,
    observation,
    admission: z.object({ direct: z.boolean(), propose: z.boolean() }).strict(),
    native_controls: z.literal(false),
  })
  .strict();
export const stayCreationReceipt = z
  .object({
    format: z.literal('family.stay-create-receipt.v1'),
    operation_id: locationId,
    trip_id: locationId,
    stay_id: locationId,
    reservation_id: locationId.nullable(),
    arrival_visit_id: locationId.nullable(),
    status: z.enum(['committed', 'proposed', 'cancelled', 'rejected']),
    read_current_required: z.literal(true),
  })
  .strict();
export const stayCreationOutcome = z
  .object({
    format: z.literal('family.stay-create-outcome.v1'),
    current_scope: bookingCreationScope,
    operation_id: locationId,
    trip_id: locationId,
    stay_id: locationId,
    status: z.enum(['unknown', 'cancelled', 'proposed', 'committed', 'rejected']),
    acknowledgement: stayCreationReceipt.nullable(),
  })
  .strict()
  .superRefine((p, ctx) => {
    const ack = p.acknowledgement;
    if (
      (p.status === 'unknown' && ack !== null) ||
      (['committed', 'proposed', 'rejected'].includes(p.status) && ack === null) ||
      (ack &&
        (ack.status !== p.status ||
          ack.trip_id !== p.trip_id ||
          ack.operation_id !== p.operation_id ||
          ack.stay_id !== p.stay_id))
    )
      ctx.addIssue({ code: 'custom', message: 'Outcome must retain the original operation and final status.' });
  });
export const stayCreationReview = z
  .object({
    format: z.literal('family.stay-create-review.v1'),
    operation_id: locationId,
    scope: bookingCreationScope,
    proposal_id: locationId,
    command_sha256: z.string().regex(/^[a-f0-9]{64}$/),
    accept: z.boolean(),
    note: bytes(20000).nullable(),
  })
  .strict();
const timestamp = z.string().datetime({ offset: true });
export const stayCompanionView = z
  .object({
    format: z.literal('family.stay-companion-view.v1'),
    scope: bookingCreationScope,
    revision,
    stays: z
      .array(
        z
          .object({
            calendar: stayCalendarSpanState,
            location: stayLocation,
            fields,
            booking: bookingDetailObservation.nullable(),
            arrival: z
              .object({
                id: locationId,
                day_id: locationId,
                revision,
                notes: z.string().nullable(),
                duration_minutes: z.number().int().nullable(),
                active: z.boolean(),
              })
              .strict()
              .nullable(),
          })
          .strict()
      )
      .max(2000),
    proposals: z
      .array(
        z
          .object({
            id: locationId,
            command_sha256: z.string().regex(/^[a-f0-9]{64}$/),
            author_person_id: locationId,
            intent: stayCreationIntent,
            operation_id: locationId,
            status: z.enum(['proposed', 'committed', 'rejected', 'cancelled']),
            can_review: z.boolean(),
            resolution: z
              .object({
                decision: z.enum(['approved', 'rejected', 'withdrawn']),
                actor_person_id: locationId,
                note: bytes(20000).nullable(),
                recorded_at: timestamp,
              })
              .strict()
              .nullable(),
          })
          .strict()
      )
      .max(2000),
    native_controls: z.literal(false),
  })
  .strict()
  .superRefine((p, ctx) => {
    if (
      p.stays.some(
        (s) =>
          s.calendar.trip_id !== p.scope.trip_id ||
          s.calendar.trip_revision !== p.revision ||
          (s.arrival &&
            s.arrival.day_id !==
              (s.calendar.dates.kind === 'trip_days' ? s.calendar.dates.arrival.id : s.arrival.day_id))
      )
    )
      ctx.addIssue({ code: 'custom', message: 'Lodging rows must bind the complete current Trip.' });
    if (
      new Set(p.stays.map((s) => s.calendar.stay_id)).size !== p.stays.length ||
      new Set(p.proposals.map((s) => s.id)).size !== p.proposals.length
    )
      ctx.addIssue({ code: 'custom', message: 'Duplicate lodging/proposal identities.' });
  });
export type StayCreationCommand = z.infer<typeof stayCreationCommand>;
export type StayCreationReview = z.infer<typeof stayCreationReview>;
