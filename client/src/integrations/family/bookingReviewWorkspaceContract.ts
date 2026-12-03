import { z } from 'zod';
import { bookingConversionCommand } from './bookingConversionUnitContract';
import { bookingCreationCommand, bookingCreationScope } from './bookingCreationContract';
import { bookingDetailObservation } from './bookingDetailsContract';
import { bookingTypeConversionChoice } from './bookingTypeConversionContract';
import { bookingUnitChanges, bookingUnitCommand, bookingUnitFailure, bookingUnitPeople } from './bookingUnitContract';
import { bookingUnitOriginalIdentity } from './bookingUnitProtocol';
import { hotelBookingCommand, hotelBookingContext } from './hotelBookingUnitContract';
import { hotelLocationCommand, hotelLocationContext } from './hotelLocationUnitContract';
import {
  bookingReferences,
  bookingVenue,
  checkBookingReferences,
  ordinaryBookingChanges,
  ordinaryBookingCommand,
  ordinaryBookingCreation,
} from './ordinaryBookingContract';
import { locationId } from './planLocationContract';
import { checkBookingTimingEntry } from './timedBookingReadContract';
import {
  timedBookingChanges,
  timedBookingCommand,
  timedBookingContext,
  timedBookingCreation,
  timedBookingDays,
} from './timedBookingUnitContract';
const common = { publication: z.literal('propose'), reservation_id: locationId, travelers: bookingUnitPeople };
const intent = z.discriminatedUnion('action', [
  z.object({ ...common, action: z.literal('create'), booking: bookingCreationCommand.shape.booking }).strict(),
  z.object({ ...common, action: z.literal('update'), booking: bookingUnitChanges }).strict(),
]);
const proposal = z
  .object({
    id: locationId,
    command_sha256: z.string().regex(/^[a-f0-9]{64}$/),
    author_person_id: locationId,
    operation_id: locationId,
    intent,
    status: z.literal('proposed'),
    resolution: z.null(),
    can_review: z.boolean(),
    own_original: bookingUnitCommand.nullable(),
  })
  .strict();
const workspaceV1 = z
  .object({
    format: z.literal('family.booking-unit-review-view.v1'),
    scope: bookingCreationScope,
    revision: z.number().int().positive().safe(),
    roster: z
      .array(
        z
          .object({ person_id: locationId, display_name: z.string(), is_guest: z.boolean(), active: z.boolean() })
          .strict()
      )
      .max(2000),
    proposals: z.array(proposal).max(2000),
    current: z
      .array(
        z
          .object({
            reservation_id: locationId,
            state: z.object({ booking: bookingDetailObservation, travelers: bookingUnitPeople }).strict().nullable(),
          })
          .strict()
      )
      .max(2000),
    native_controls: z.boolean(),
  })
  .strict();
const ordinaryIntent = z.discriminatedUnion('action', [
  z.object({ ...common, action: z.literal('create'), booking: ordinaryBookingCreation }).strict(),
  z.object({ ...common, action: z.literal('update'), booking: ordinaryBookingChanges }).strict(),
]);
const workspaceV2 = z
  .object({
    ...workspaceV1.shape,
    format: z.literal('family.booking-unit-review-view.v2'),
    proposals: z
      .array(
        z.discriminatedUnion('protocol', [
          proposal.extend({ protocol: z.literal('family.booking-unit.v1') }).strict(),
          proposal
            .extend({
              protocol: z.literal('family.booking-unit.v2'),
              intent: ordinaryIntent,
              own_original: ordinaryBookingCommand.nullable(),
            })
            .strict(),
        ])
      )
      .max(2000),
    current: z
      .array(
        z
          .object({
            reservation_id: locationId,
            state: z
              .object({ booking: bookingDetailObservation, travelers: bookingUnitPeople, venue: bookingVenue })
              .strict()
              .nullable(),
          })
          .strict()
      )
      .max(2000),
    references: bookingReferences,
  })
  .strict();
const timedIntent = z.discriminatedUnion('action', [
  z.object({ ...common, action: z.literal('create'), booking: timedBookingCreation }).strict(),
  z.object({ ...common, action: z.literal('update'), booking: timedBookingChanges }).strict(),
]);
const workspaceV3 = z
  .object({
    ...workspaceV2.shape,
    format: z.literal('family.booking-unit-review-view.v3'),
    proposals: z
      .array(
        z.discriminatedUnion('protocol', [
          ...workspaceV2.shape.proposals.element.options,
          proposal
            .extend({
              protocol: z.literal('family.booking-unit.v3'),
              intent: timedIntent,
              own_original: timedBookingCommand.nullable(),
            })
            .strict(),
        ])
      )
      .max(2000),
    current: z
      .array(z.object({ reservation_id: locationId, state: timedBookingContext.shape.state }).strict())
      .max(2000),
    days: timedBookingDays,
  })
  .strict();
const redactedKeys = { format: true, scope: true, observation: true, operation_id: true } as const;
const redactedHotelIntentV4 = z.discriminatedUnion('action', [
  hotelBookingCommand.options[0]
    .omit(redactedKeys)
    .extend({ publication: z.literal('propose') })
    .strict(),
  hotelBookingCommand.options[1]
    .omit(redactedKeys)
    .extend({ publication: z.literal('propose') })
    .strict(),
]);
const redactedHotelIntentV5 = z.discriminatedUnion('action', [
  hotelLocationCommand.options[0]
    .omit(redactedKeys)
    .extend({ publication: z.literal('propose') })
    .strict(),
  hotelLocationCommand.options[1]
    .omit(redactedKeys)
    .extend({ publication: z.literal('propose') })
    .strict(),
]);
const hotelProposalV4 = proposal
  .extend({
    protocol: z.literal('family.booking-unit.v4'),
    intent: redactedHotelIntentV4,
    own_original: hotelBookingCommand.nullable(),
  })
  .strict();
const hotelProposalV5 = proposal
  .extend({
    protocol: z.literal('family.booking-unit.v5'),
    intent: redactedHotelIntentV5,
    own_original: hotelLocationCommand.nullable(),
  })
  .strict();
const workspaceV4 = z
  .object({
    ...workspaceV3.shape,
    format: z.literal('family.booking-unit-review-view.v4'),
    proposals: z
      .array(z.discriminatedUnion('protocol', [...workspaceV3.shape.proposals.element.options, hotelProposalV4]))
      .max(2000),
    stays: hotelBookingContext.shape.stays,
  })
  .strict();
const workspaceV5 = z
  .object({
    ...workspaceV4.shape,
    format: z.literal('family.booking-unit-review-view.v5'),
    proposals: z
      .array(z.discriminatedUnion('protocol', [...workspaceV4.shape.proposals.element.options, hotelProposalV5]))
      .max(2000),
    hotel_venues: z.array(z.object({ reservation_id: locationId, ...bookingVenue.shape }).strict()).max(2000),
    location_impacts: hotelLocationContext.shape.location_impacts,
  })
  .strict();
const conversionProposal = proposal
  .extend({
    protocol: z.literal('family.booking-unit.v6'),
    intent: z
      .object({
        publication: z.literal('propose'),
        action: z.literal('update'),
        reservation_id: locationId,
        booking: bookingConversionCommand.shape.booking,
        travelers: bookingUnitPeople,
        conversion: bookingTypeConversionChoice,
      })
      .strict(),
    own_original: bookingConversionCommand.nullable(),
  })
  .strict();
const workspaceV6 = z
  .object({
    ...workspaceV5.shape,
    format: z.literal('family.booking-unit-review-view.v6'),
    proposals: z
      .array(z.discriminatedUnion('protocol', [...workspaceV5.shape.proposals.element.options, conversionProposal]))
      .max(2000),
  })
  .strict();
type Workspace =
  | z.infer<typeof workspaceV1>
  | z.infer<typeof workspaceV2>
  | z.infer<typeof workspaceV3>
  | z.infer<typeof workspaceV4>
  | z.infer<typeof workspaceV5>
  | z.infer<typeof workspaceV6>;
function checkTimingReview(
  v:
    | z.infer<typeof workspaceV3>
    | z.infer<typeof workspaceV4>
    | z.infer<typeof workspaceV5>
    | z.infer<typeof workspaceV6>
) {
  if (
    new Set(v.days.map((d) => d.id)).size !== v.days.length ||
    v.days.some((d, i) => d.trip_id !== v.scope.trip_id || d.day_index !== i + 1)
  )
    return false;
  try {
    for (const c of v.current)
      if (c.state)
        checkBookingTimingEntry(
          c.state.booking,
          {
            reservation_id: c.reservation_id,
            timing: c.state.timing,
            legacy_original_retained: c.state.legacy_original_retained,
          },
          v.days,
          v.format === 'family.booking-unit-review-view.v6'
        );
  } catch {
    return false;
  }
  return true;
}
function reviewReferencesMatch(
  v:
    | z.infer<typeof workspaceV2>
    | z.infer<typeof workspaceV3>
    | z.infer<typeof workspaceV4>
    | z.infer<typeof workspaceV5>
    | z.infer<typeof workspaceV6>
) {
  try {
    checkBookingReferences(v.references, v.scope.trip_id);
  } catch {
    return false;
  }
  return v.current.every(
    (c) => !c.state?.venue.location_id || v.references.locations.some((l) => l.id === c.state?.venue.location_id)
  );
}
function reviewOriginalMatches(q: Workspace['proposals'][number], v: Workspace) {
  const original = q.own_original;
  if (!original) return true;
  const { format: _f, scope: s, observation: _o, operation_id: op, ...desired } = original;
  if (
    bookingUnitOriginalIdentity({ ...s, session_id: v.scope.session_id }) !== bookingUnitOriginalIdentity(v.scope) ||
    q.author_person_id !== s.person_id ||
    op !== q.operation_id ||
    original.observation.trip_revision > v.revision ||
    bookingUnitOriginalIdentity(desired) !== bookingUnitOriginalIdentity(q.intent)
  )
    return false;
  return true;
}
function checkHotelReviewRegistries(v: Workspace, fail: () => void) {
  if ('location_impacts' in v) {
    const active = v.references.locations
      .filter((l) => !l.deleted_at)
      .map((l) => l.id)
      .sort();
    if (
      bookingUnitOriginalIdentity(active) !== bookingUnitOriginalIdentity(v.location_impacts.map((i) => i.location_id))
    )
      fail();
    for (const current of v.current) {
      const entry = v.hotel_venues.find((e) => e.reservation_id === current.reservation_id);
      if (
        entry &&
        current.state &&
        current.state.booking.record.type === 'hotel' &&
        bookingUnitOriginalIdentity({ location_id: entry.location_id, address_text: entry.address_text }) !==
          bookingUnitOriginalIdentity(current.state.venue)
      )
        fail();
    }
  }
}
function checkHotelReview(v: Workspace, fail: () => void) {
  checkHotelReviewRegistries(v, fail);
  if (
    'stays' in v &&
    (new Set(v.stays.map((s) => s.calendar.stay_id)).size !== v.stays.length ||
      v.stays.some(
        (s) =>
          s.calendar.trip_id !== v.scope.trip_id ||
          s.calendar.trip_revision !== v.revision ||
          !s.calendar.active ||
          s.location.trip_id !== v.scope.trip_id
      ))
  )
    fail();
  if (
    'hotel_venues' in v &&
    (new Set(v.hotel_venues.map((e) => e.reservation_id)).size !== v.hotel_venues.length ||
      v.hotel_venues.some((e) => e.location_id && !v.references.locations.some((l) => l.id === e.location_id)) ||
      new Set(v.location_impacts.map((e) => e.location_id)).size !== v.location_impacts.length ||
      v.location_impacts.some((e) => !v.references.locations.some((l) => l.id === e.location_id && !l.deleted_at)))
  )
    fail();
  for (const q of v.proposals)
    if (
      'protocol' in q &&
      q.protocol === 'family.booking-unit.v5' &&
      q.intent.location.kind !== 'retain' &&
      q.intent.booking.venue?.location_id !== q.intent.location.location_id
    )
      fail();
}
function checkConversionReview(v: Workspace, fail: () => void) {
  for (const q of v.proposals)
    if ('protocol' in q && q.protocol === 'family.booking-unit.v6') {
      const c = q.intent.conversion,
        ids = [q.operation_id, q.intent.reservation_id];
      if (c.location.kind === 'create_manual') ids.push(c.location.location_id);
      if (c.hotel.kind === 'create') {
        ids.push(c.hotel.target.id);
        if (c.hotel.arrival.policy === 'ensure') ids.push(c.hotel.arrival.visit_id);
      }
      if (new Set(ids).size !== ids.length) fail();
    }
}
export const bookingReviewWorkspaceView = z
  .union([workspaceV1, workspaceV2, workspaceV3, workspaceV4, workspaceV5, workspaceV6])
  .superRefine((v, ctx) => {
    const fail = () =>
      ctx.addIssue({
        code: 'custom',
        message: 'The complete review view must bind each proposal, current booking and author original.',
      });
    if ('references' in v && !reviewReferencesMatch(v)) fail();
    if ('days' in v && !checkTimingReview(v)) fail();
    checkHotelReview(v, fail);
    checkConversionReview(v, fail);
    const wanted = new Set(v.proposals.map((q) => q.intent.reservation_id));
    if (
      new Set(v.roster.map((p) => p.person_id)).size !== v.roster.length ||
      new Set(v.proposals.map((q) => q.id)).size !== v.proposals.length ||
      new Set(v.current.map((p) => p.reservation_id)).size !== v.current.length ||
      v.current.length !== wanted.size
    )
      fail();
    for (const c of v.current)
      if (
        !wanted.has(c.reservation_id) ||
        (c.state &&
          (c.state.booking.record.id !== c.reservation_id ||
            c.state.booking.record.trip_id !== v.scope.trip_id ||
            c.state.booking.dates.reservation_id !== c.reservation_id ||
            c.state.booking.dates.trip_id !== v.scope.trip_id))
      )
        fail();
    if (!v.proposals.every((q) => reviewOriginalMatches(q, v))) fail();
  });
export type BookingReviewWorkspaceView = z.infer<typeof bookingReviewWorkspaceView>;
export type BookingReviewProposal = BookingReviewWorkspaceView['proposals'][number];
export function checkBookingReviewScope(view: BookingReviewWorkspaceView, scope: z.infer<typeof bookingCreationScope>) {
  if (bookingUnitOriginalIdentity(view.scope) !== bookingUnitOriginalIdentity(scope))
    bookingUnitFailure('This booking proposal view belongs to another Trip, account or sign-in.');
  return view;
}
