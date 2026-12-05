import { z } from 'zod';
import type { FamilyImportItemRow } from '../../db/familyImportRows';
import { civilDate } from './bookingCalendarContract';
import { checkedImportSourceReview } from './bookingImportSourceReview';
import { bookingTimingDraftSchema } from './bookingTimingDraft';
import { hotelBookingDraftSchema } from './hotelBookingDraft';
import { hotelLocationContext } from './hotelLocationUnitContract';
import { dependencyIdentity } from './packingBagDependencyContract';
import { locationId } from './planLocationContract';
import { timedBookingContext } from './timedBookingUnitContract';
import { manualTransportTypes, transportCarrierSource, transportEndpointSource } from './transportDocumentContract';
import { transportDocumentContext } from './transportDocumentOperations';
import { transportProposalContext } from './transportProposalContract';
import { transportClock } from './transportScheduleContract';

const text = z.string().max(65536),
  nullable = text.nullable();
const header = z
  .object({
    type: text,
    title: text,
    status: z.enum(['pending', 'confirmed']),
    confirmation_number: nullable,
    notes: nullable,
    url: nullable,
  })
  .strict();
const people = z
  .array(locationId)
  .max(500)
  .refine((v) => new Set(v).size === v.length);
const ordinary = z
  .object({
    kind: z.literal('ordinary'),
    header: header.safeExtend({ type: z.enum(['restaurant', 'event', 'tour', 'parking', 'other']) }),
    travelers: people,
    venue: z
      .object({ location_id: locationId.nullable(), address: nullable, visit_id: locationId.nullable() })
      .strict(),
    timing: bookingTimingDraftSchema,
  })
  .strict();
const hotel = z
  .object({
    kind: z.literal('hotel'),
    header: header.safeExtend({ type: z.literal('hotel') }),
    travelers: people,
    // An editable draft can retain a temporarily incomplete or reversed date range.
    hotel: hotelBookingDraftSchema.safeExtend({
      dates: z.object({ start_date: nullable, end_date: nullable }).strict(),
    }),
  })
  .strict();
const clock = z
  .object({ date: transportClock.shape.date, local_time: nullable, time_zone: nullable, utc_offset: nullable })
  .strict();
const endpoint = z
  .object({
    id: locationId,
    sequence: z.number().int().nonnegative(),
    role: z.enum(['from', 'stop', 'to']),
    name: text,
    code: nullable,
    latitude: nullable,
    longitude: nullable,
    source: transportEndpointSource,
  })
  .strict();
const leg = z
  .object({
    id: locationId,
    sequence: z.number().int().nonnegative(),
    from_endpoint_id: locationId,
    to_endpoint_id: locationId,
    carrier_name: nullable,
    service_number: nullable,
    platform: nullable,
    seat: nullable,
    carrier: transportCarrierSource,
    confirmation_code: nullable,
  })
  .strict();
const documentDraft = z
  .object({
    format: z.literal('family.transport-document.v1'),
    reservation_id: locationId,
    header: z
      .object({
        type: z.enum(manualTransportTypes),
        title: text,
        status: z.enum(['pending', 'confirmed']),
        confirmation_code: nullable,
        notes: nullable,
        url: nullable,
      })
      .strict(),
    route: z.object({ endpoints: z.array(endpoint).min(2).max(64), legs: z.array(leg).min(1).max(63) }).strict(),
    schedule: z
      .object({
        format: z.literal('family.transport-schedule.v1'),
        legs: z
          .array(z.object({ leg_id: locationId, departure: clock, arrival: clock }).strict())
          .min(1)
          .max(63),
      })
      .strict(),
  })
  .strict()
  .superRefine((d, ctx) => {
    const ids = [d.reservation_id, ...d.route.endpoints.map((e) => e.id), ...d.route.legs.map((l) => l.id)];
    if (
      new Set(ids).size !== ids.length ||
      d.route.legs.length !== d.route.endpoints.length - 1 ||
      d.route.endpoints.some(
        (e, i) => e.sequence !== i || e.role !== (i === 0 ? 'from' : i === d.route.endpoints.length - 1 ? 'to' : 'stop')
      ) ||
      d.route.legs.some(
        (l, i) =>
          l.sequence !== i ||
          l.from_endpoint_id !== d.route.endpoints[i].id ||
          l.to_endpoint_id !== d.route.endpoints[i + 1].id
      ) ||
      d.schedule.legs.length !== d.route.legs.length ||
      d.schedule.legs.some((l, i) => l.leg_id !== d.route.legs[i].id)
    )
      ctx.addIssue({
        code: 'custom',
        message: 'The editable route and clock identities must stay complete and ordered.',
      });
  });
export const importNativePayload = z.discriminatedUnion('kind', [
  ordinary,
  hotel,
  z.object({ kind: z.literal('transport'), document: documentDraft }).strict(),
  z
    .object({
      kind: z.literal('transport_proposal'),
      document: documentDraft,
      publication: z.enum(['direct', 'propose']),
      travelers: people,
    })
    .strict(),
]);
export type ImportNativePayload = z.infer<typeof importNativePayload>;
const day = z
  .object({ id: locationId, day_index: z.number().int().positive(), civil_day: civilDate.nullable() })
  .strict();
export const importNativeContext = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('ordinary'), context: timedBookingContext }).strict(),
  z.object({ kind: z.literal('hotel'), context: hotelLocationContext }).strict(),
  z.object({ kind: z.literal('transport'), context: transportDocumentContext, days: z.array(day).max(1000) }).strict(),
  z.object({ kind: z.literal('transport_proposal'), context: transportProposalContext }).strict(),
]);
export type ImportNativeContext = z.infer<typeof importNativeContext>;
export const nativeDraftIdentity = (v: unknown) => dependencyIdentity(v, true);
export function checkedNativeContext(raw: unknown): ImportNativeContext {
  const c = importNativeContext.parse(raw),
    v = c.context;
  if (('action' in v ? v.action !== 'create' : v.mode !== 'create') || v.state !== null)
    throw new Error('Imported drafts need a fresh native creation context.');
  if ('native_controls' in v && c.kind !== 'transport' && c.kind !== 'transport_proposal' && v.native_controls !== true)
    throw new Error('The complete native controls are not available for this context.');
  if (c.kind === 'transport' && new Set(c.days.map((d) => d.id)).size !== c.days.length)
    throw new Error('Use complete distinct observed Trip days.');
  return c;
}
/** Reservation IDs are form allocations, not authority or the editable choices observation. */
export function nativeDraftContextIdentity(c: ImportNativeContext) {
  const { reservation_id: _id, ...context } = c.context;
  return nativeDraftIdentity({ ...c, context });
}
export const nativeDraftRecord = z
  .object({
    format: z.enum(['family.import-native-draft.v1', 'family.import-native-draft.v2']),
    review_revision: z.number().int().positive(),
    job_id: text,
    item_id: locationId,
    trip_id: locationId,
    calendar: z.array(day).max(3660),
    revision: z.number().int().positive(),
    source_review_identity: z.string().max(2097152),
    context_identity: z.string().min(1).max(2097152),
    payload: importNativePayload,
    projection: z
      .object({
        fields: z.array(
          z
            .object({
              path: text,
              decision: z.enum(['use', 'correct', 'leave_unset']),
              note: text,
              targets: z.array(text),
              status: z.enum(['mapped', 'retained_only', 'needs_review', 'omitted']),
            })
            .strict()
        ),
        issues: z.array(z.object({ path: text, message: text }).strict()),
      })
      .strict(),
  })
  .strict()
  .superRefine((v, ctx) => {
    if (
      (v.format === 'family.import-native-draft.v2') !== (v.payload.kind === 'transport_proposal') ||
      (v.format === 'family.import-native-draft.v1' && v.calendar.length > 1000)
    )
      ctx.addIssue({
        code: 'custom',
        message: 'The draft version must preserve its original domain and calendar bound.',
      });
  });

export type ImportNativeDraft = z.infer<typeof nativeDraftRecord>;
export function checkedNativeDraft(item: FamilyImportItemRow, raw: unknown, trip: string): ImportNativeDraft {
  const d = nativeDraftRecord.parse(raw),
    s = checkedImportSourceReview(item.original, item.revision, item.sourceReview);
  if (
    item.decision !== 'reviewed' ||
    !item.reviewed ||
    d.review_revision !== item.revision ||
    d.job_id !== item.jobId ||
    d.item_id !== item.id ||
    d.trip_id !== trip ||
    nativeDraftIdentity(d) !== nativeDraftIdentity(raw) ||
    d.source_review_identity !== nativeDraftIdentity(s) ||
    d.projection.fields.length !== s.fields.length ||
    d.projection.fields.some(
      (f, i) => f.path !== s.fields[i].path || f.decision !== s.fields[i].decision || f.note !== s.fields[i].note
    )
  )
    throw new Error('The retained native draft differs from its source review. Nothing was removed.');
  if (new TextEncoder().encode(JSON.stringify(d)).length > 4 * 1024 * 1024)
    throw new Error('The retained native draft exceeds its bound.');
  return d;
}
