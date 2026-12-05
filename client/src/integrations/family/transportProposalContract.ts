import { z } from 'zod';
import { bookingCreationScope } from './bookingCreationContract';
import {
  bookingUnitFailure,
  bookingUnitIntent,
  bookingUnitOutcome,
  bookingUnitPeople,
  bookingUnitReceipt,
  checkedBookingUnitReceipt,
} from './bookingUnitContract';
import { bookingUnitReviewCommand, bookingUnitReviewOutcomeV2 } from './bookingUnitReviewContract';
import { locationId } from './planLocationContract';
import { timedBookingDays } from './timedBookingUnitContract';
import { transportDocument } from './transportDocumentContract';
import { transportDocumentCommand } from './transportDocumentOperations';

// Standalone closed candidate. Do not add this protocol to the dispatch union
// until native forms, retained originals and review recovery are qualified.
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const action = z.enum(['create', 'update']);
const observation = z
  .object({
    trip_revision: z.number().int().positive().safe(),
    state_sha256: digest.nullable(),
    roster_sha256: digest,
  })
  .strict();
const state = z.object({ document: transportDocument, travelers: bookingUnitPeople }).strict();
const choice = {
  action,
  publication: z.enum(['direct', 'propose']),
  reservation_id: locationId,
  document: transportDocument,
  travelers: bookingUnitPeople,
};
const intentShape = z
  .object(choice)
  .strict()
  .refine(
    (c) => c.reservation_id.toLowerCase() === c.document.reservation_id.toLowerCase(),
    'The complete document must belong to its booking.'
  );
export const transportProposalCommand = z
  .object({
    ...choice,
    format: z.literal('family.booking-unit.v7'),
    operation_id: locationId,
    scope: bookingCreationScope,
    observation,
  })
  .strict()
  .superRefine((c, ctx) => {
    // Reuse validation, never replace the retained v7 original with this adapter.
    const { roster_sha256: _roster, ...observed } = c.observation;
    if (
      !intentShape.safeParse({
        action: c.action,
        publication: c.publication,
        reservation_id: c.reservation_id,
        document: c.document,
        travelers: c.travelers,
      }).success ||
      !transportDocumentCommand.safeParse({
        format: 'family.transport-document-command.v1',
        operation_id: c.operation_id,
        mode: c.action === 'create' ? 'create' : 'edit',
        scope: c.scope,
        observation: observed,
        document: c.document,
      }).success ||
      new TextEncoder().encode(JSON.stringify(c)).length > 786432
    )
      ctx.addIssue({
        code: 'custom',
        message: 'The complete transport original is inconsistent or exceeds its bound.',
      });
  });
export const transportProposalContext = z
  .object({
    format: z.literal('family.booking-unit-context.v7'),
    scope: bookingCreationScope,
    action,
    reservation_id: locationId,
    state: state.nullable(),
    days: timedBookingDays,
    roster: bookingUnitPeople,
    observation,
    admission: z.object({ direct: z.boolean(), propose: z.boolean() }).strict(),
    native_controls: z.literal(false),
  })
  .strict()
  .superRefine((c, ctx) => {
    if (
      (c.action === 'create') !== (c.state === null) ||
      (c.action === 'create') !== (c.observation.state_sha256 === null) ||
      (c.state && c.state.document.reservation_id !== c.reservation_id) ||
      new Set(c.days.map((d) => d.id)).size !== c.days.length ||
      c.days.some((d, i) => d.trip_id !== c.scope.trip_id || d.day_index !== i + 1)
    )
      ctx.addIssue({ code: 'custom', message: 'The transport context must bind its booking and ordered Trip days.' });
  });
export const transportProposalIntent = z
  .object({
    format: z.literal('family.booking-unit-intent.v7'),
    source_url: bookingUnitIntent.shape.source_url,
    command: transportProposalCommand,
  })
  .strict();
export const transportProposalOutcome = z
  .object({
    ...bookingUnitOutcome.shape,
    format: z.literal('family.booking-unit-outcome.v7'),
  })
  .strict();
export type TransportProposalIntent = z.infer<typeof transportProposalIntent>;
export function checkedTransportProposalReceipt(p: TransportProposalIntent, raw: unknown) {
  return checkedBookingUnitReceipt(p, raw);
}
export function checkedTransportProposalOutcome(p: TransportProposalIntent, raw: unknown) {
  const o = transportProposalOutcome.parse(raw),
    c = p.command;
  if (
    o.operation_id !== c.operation_id ||
    o.trip_id !== c.scope.trip_id ||
    o.reservation_id !== c.reservation_id ||
    ['trip_id', 'family_id', 'user_id', 'person_id'].some(
      (k) => o.current_scope[k as keyof typeof o.current_scope] !== c.scope[k as keyof typeof c.scope]
    ) ||
    (o.status === 'unknown' ? o.acknowledgement !== null : o.status !== 'cancelled' && o.acknowledgement === null) ||
    (['proposed', 'rejected'].includes(o.status) && c.publication !== 'propose')
  )
    bookingUnitFailure('The transport outcome differs from its exact retained original.');
  if (o.acknowledgement) {
    const a = bookingUnitReceipt.parse(o.acknowledgement);
    if (
      a.operation_id !== c.operation_id ||
      a.trip_id !== c.scope.trip_id ||
      a.reservation_id !== c.reservation_id ||
      a.action !== c.action ||
      a.status !== o.status
    )
      bookingUnitFailure('The transport acknowledgement differs from its original or result.');
  }
  return o;
}

export const transportProposalReviewView = z
  .object({
    format: z.literal('family.booking-unit-review-view.v7'),
    scope: bookingCreationScope,
    proposals: z
      .array(
        z
          .object({
            id: locationId,
            protocol: z.literal('family.booking-unit.v7'),
            command_sha256: digest,
            operation_id: locationId,
            author_person_id: locationId,
            intent: intentShape.refine((c) => c.publication === 'propose'),
            can_review: z.boolean(),
          })
          .strict()
      )
      .max(2000),
    current: z.array(z.object({ reservation_id: locationId, state: state.nullable() }).strict()).max(2000),
    native_controls: z.literal(false),
  })
  .strict()
  .superRefine((v, ctx) => {
    if (
      v.proposals.length !== v.current.length ||
      new Set(v.proposals.map((p) => p.id)).size !== v.proposals.length ||
      v.proposals.some((p, i) => p.intent.reservation_id !== v.current[i].reservation_id) ||
      v.current.some((c) => c.state && c.state.document.reservation_id !== c.reservation_id) ||
      new TextEncoder().encode(JSON.stringify(v.proposals)).length +
        new TextEncoder().encode(JSON.stringify(v.current)).length >
        16777216
    )
      ctx.addIssue({ code: 'custom', message: 'The review must bind every complete proposal to its current booking.' });
  });
export const transportProposalReviewIntent = z
  .object({
    format: z.literal('family.booking-unit-review-intent.v7'),
    protocol: z.literal('family.booking-unit.v7'),
    source_url: bookingUnitIntent.shape.source_url,
    command: bookingUnitReviewCommand,
    booking: z.object({ operation_id: locationId, reservation_id: locationId, action }).strict(),
  })
  .strict()
  .refine((p) => new TextEncoder().encode(JSON.stringify(p.command)).length <= 24000);
export type TransportProposalReviewIntent = z.infer<typeof transportProposalReviewIntent>;
export function checkedTransportProposalReviewReceipt(p: TransportProposalReviewIntent, raw: unknown) {
  const a = bookingUnitReceipt.parse(raw),
    b = p.booking;
  if (
    a.trip_id !== p.command.scope.trip_id ||
    a.operation_id !== b.operation_id ||
    a.reservation_id !== b.reservation_id ||
    a.action !== b.action ||
    a.status !== (p.command.accept ? 'committed' : 'rejected')
  )
    bookingUnitFailure('The transport review receipt differs from the exact proposal.');
  return a;
}
export function checkedTransportProposalReviewOutcome(p: TransportProposalReviewIntent, raw: unknown) {
  const o = bookingUnitReviewOutcomeV2.parse(raw),
    s = p.command.scope;
  if (
    o.operation_id !== p.command.operation_id ||
    o.proposal_id !== p.command.proposal_id ||
    ['trip_id', 'family_id', 'user_id', 'person_id'].some(
      (k) => o.current_scope[k as keyof typeof s] !== s[k as keyof typeof s]
    )
  )
    bookingUnitFailure('The transport review outcome belongs to a different original.');
  if (o.acknowledgement) checkedTransportProposalReviewReceipt(p, o.acknowledgement);
  return o;
}
