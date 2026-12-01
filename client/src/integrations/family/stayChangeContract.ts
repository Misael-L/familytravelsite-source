import { z } from 'zod';
import { bookingCreationScope } from './bookingCreationContract';
import { locationId } from './planLocationContract';
import { stayCompanionView, stayCreationIntent, stayCreationReceipt, stayCreationReview } from './stayCreationContract';
const revision = z.number().int().positive().safe();
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const booking = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('retain') }).strict(),
  z.object({ kind: z.literal('set'), reservation_id: locationId.nullable() }).strict(),
]);
export const stayChangeSelection = z.object({ location_id: locationId.nullable(), booking }).strict();
const target = stayCreationIntent.shape.stay;
const payload = z
  .object({
    target,
    booking,
    arrival: z.object({ policy: z.enum(['preserve', 'ensure', 'release']), visit_id: locationId }).strict(),
  })
  .strict();
const base = { publication: z.enum(['direct', 'propose']), stay_id: locationId };
const save = z.object({ ...base, action: z.literal('save'), payload }).strict();
const restore = z.object({ ...base, action: z.literal('restore'), payload }).strict();
const trash = z
  .object({ ...base, action: z.literal('trash'), payload: z.object({ keep_stop: z.boolean() }).strict() })
  .strict();
export const stayChangeIntent = z.discriminatedUnion('action', [save, restore, trash]);
const observation = z.object({ trip_revision: revision, state_sha256: digest, selection_sha256: digest }).strict();
const envelope = {
  format: z.literal('family.stay-change.v1'),
  operation_id: locationId,
  scope: bookingCreationScope,
  observation,
};
export const stayChangeCommand = z
  .discriminatedUnion('action', [save.extend(envelope), restore.extend(envelope), trash.extend(envelope)])
  .superRefine((p, ctx) => {
    const identities = [p.operation_id, p.stay_id];
    if (p.action !== 'trash') {
      identities.push(p.payload.arrival.visit_id);
      if (p.payload.target.id !== p.stay_id)
        ctx.addIssue({ code: 'custom', message: 'Target must retain the original stay identity.' });
    }
    if (new Set(identities.map((s) => s.toLowerCase())).size !== identities.length)
      ctx.addIssue({ code: 'custom', message: 'Operation and stay/arrival identities must be distinct.' });
    if (new TextEncoder().encode(JSON.stringify(p)).length > 131072)
      ctx.addIssue({ code: 'custom', message: 'Stay change exceeds its bound.' });
  });
const projection = stayCompanionView.shape.stays.element;
export const stayChangeContext = z
  .object({
    format: z.literal('family.stay-change-context.v1'),
    scope: bookingCreationScope,
    state: projection,
    selection: stayChangeSelection,
    observation,
    admission: z.object({ direct: z.boolean(), propose: z.boolean() }).strict(),
    native_controls: z.literal(false),
  })
  .strict();
export const stayChangeReceipt = z
  .object({
    format: z.literal('family.stay-change-receipt.v1'),
    operation_id: locationId,
    trip_id: locationId,
    stay_id: locationId,
    action: z.enum(['save', 'trash', 'restore']),
    status: z.enum(['committed', 'proposed', 'cancelled', 'rejected']),
    changed: z.boolean(),
    read_current_required: z.literal(true),
  })
  .strict()
  .refine((p) => p.status === 'committed' || !p.changed, 'Only a published operation can change business rows.');
export const stayChangeOutcome = z
  .object({
    format: z.literal('family.stay-change-outcome.v1'),
    current_scope: bookingCreationScope,
    operation_id: locationId,
    trip_id: locationId,
    stay_id: locationId,
    status: z.enum(['unknown', 'cancelled', 'proposed', 'committed', 'rejected']),
    acknowledgement: stayChangeReceipt.nullable(),
  })
  .strict()
  .superRefine((p, ctx) => {
    const a = p.acknowledgement;
    if (
      (p.status === 'unknown' && a !== null) ||
      (['committed', 'proposed', 'rejected'].includes(p.status) && a === null) ||
      (a &&
        (a.operation_id !== p.operation_id ||
          a.trip_id !== p.trip_id ||
          a.stay_id !== p.stay_id ||
          a.status !== p.status))
    )
      ctx.addIssue({ code: 'custom', message: 'Outcome must bind the retained original operation.' });
  });
export const stayChangeReview = stayCreationReview.extend({ format: z.literal('family.stay-change-review.v1') });
const reviewEnvelope = {
  current_scope: bookingCreationScope,
  proposal_id: locationId,
  operation_id: locationId,
  status: z.enum(['unknown', 'committed', 'superseded']),
};
export const stayChangeReviewOutcome = z
  .object({
    format: z.literal('family.stay-change-review-outcome.v1'),
    ...reviewEnvelope,
    acknowledgement: stayChangeReceipt.nullable(),
  })
  .strict()
  .refine((p) => (p.status === 'committed') === (p.acknowledgement !== null));
export const stayCreationReviewOutcome = z
  .object({
    format: z.literal('family.stay-create-review-outcome.v1'),
    ...reviewEnvelope,
    acknowledgement: stayCreationReceipt.nullable(),
  })
  .strict()
  .refine((p) => (p.status === 'committed') === (p.acknowledgement !== null));
const reviewDispatchEnvelope = {
  ...reviewEnvelope,
  status: z.enum(['unknown', 'committed', 'superseded', 'cancelled']),
};
export const stayChangeReviewDispatchOutcome = z
  .object({
    format: z.literal('family.stay-change-review-outcome.v2'),
    ...reviewDispatchEnvelope,
    acknowledgement: stayChangeReceipt.nullable(),
  })
  .strict()
  .refine((p) => (p.status === 'committed') === (p.acknowledgement !== null));
export const stayCreationReviewDispatchOutcome = z
  .object({
    format: z.literal('family.stay-create-review-outcome.v2'),
    ...reviewDispatchEnvelope,
    acknowledgement: stayCreationReceipt.nullable(),
  })
  .strict()
  .refine((p) => (p.status === 'committed') === (p.acknowledgement !== null));
const resolution = z
  .object({
    decision: z.enum(['approved', 'rejected', 'withdrawn']),
    actor_person_id: locationId,
    note: z.string().nullable(),
    recorded_at: z.string().datetime({ offset: true }),
  })
  .strict()
  .nullable();
const proposals = z
  .array(
    z
      .object({
        id: locationId,
        command_sha256: digest,
        author_person_id: locationId,
        intent: stayChangeIntent,
        operation_id: locationId,
        status: z.enum(['proposed', 'committed', 'rejected', 'cancelled']),
        resolution,
        can_review: z.boolean(),
      })
      .strict()
  )
  .max(2000);
const cursor = z
  .object({ trip_revision: revision, deleted_at: z.string().datetime({ offset: true }), id: locationId })
  .strict();
export const stayManagementView = z
  .object({
    format: z.literal('family.stay-management-view.v1'),
    scope: bookingCreationScope,
    revision,
    stays: stayCompanionView.shape.stays,
    creation_proposals: stayCompanionView.shape.proposals,
    change_proposals: proposals,
    trash: z
      .object({
        allowed: z.boolean(),
        items: z
          .array(z.object({ state: projection, deleted_at: z.string().datetime({ offset: true }) }).strict())
          .max(50),
        has_more: z.boolean(),
        next_cursor: cursor.nullable(),
      })
      .strict(),
    native_controls: z.literal(false),
  })
  .strict()
  .superRefine((p, ctx) => {
    const all = [...p.stays, ...p.trash.items.map((s) => s.state)];
    if (
      all.some((s) => s.calendar.trip_id !== p.scope.trip_id || s.calendar.trip_revision !== p.revision) ||
      new Set(all.map((s) => s.calendar.stay_id)).size !== all.length ||
      p.stays.some((s) => !s.calendar.active) ||
      p.trash.items.some((s) => s.state.calendar.active)
    )
      ctx.addIssue({
        code: 'custom',
        message: 'Management rows must retain their Trip, revision and active/Trash state.',
      });
    if (
      p.trash.has_more !== (p.trash.next_cursor !== null) ||
      (!p.trash.allowed && (p.trash.items.length > 0 || p.trash.has_more)) ||
      (p.trash.next_cursor &&
        (p.trash.next_cursor.trip_revision !== p.revision ||
          p.trash.next_cursor.id !== p.trash.items[p.trash.items.length - 1]?.state.calendar.stay_id))
    )
      ctx.addIssue({ code: 'custom', message: 'Trash cursor must bind its exact last row and snapshot.' });
  });
export type StayChangeCommand = z.infer<typeof stayChangeCommand>;
