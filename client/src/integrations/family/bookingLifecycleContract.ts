import { z } from 'zod';
import { bookingCreationScope } from './bookingCreationContract';
import { FamilyApiError } from './errors';
import { dependencyIdentity } from './packingBagDependencyContract';
import { locationId } from './planLocationContract';

const digest = z.string().regex(/^[a-f0-9]{64}$/);
const generation = z.number().int().nonnegative().safe();
const boundedText = (max: number) =>
  z
    .string()
    .max(max)
    .refine((s) => new TextEncoder().encode(s).length <= max);
export const bookingLifecycleObservation = z
  .object({
    format: z.literal('family.booking-lifecycle-observation.v1'),
    trip_revision: z.number().int().positive().safe(),
    record_sha256: digest,
    references_sha256: digest,
    lifecycle_revision: generation,
    lifecycle_sha256: digest,
  })
  .strict();
export const bookingLifecycleCommand = z
  .object({
    format: z.literal('family.booking-lifecycle.v1'),
    operation_id: locationId,
    reservation_id: locationId,
    scope: bookingCreationScope,
    observation: bookingLifecycleObservation,
    action: z.enum(['trash', 'restore']),
    publication: z.enum(['direct', 'propose']),
  })
  .strict()
  .refine((c) => c.operation_id !== c.reservation_id);
export const bookingLifecycleReviewCommand = z
  .object({
    format: z.literal('family.booking-lifecycle-review.v1'),
    operation_id: locationId,
    scope: bookingCreationScope,
    proposal_id: locationId,
    command_sha256: digest,
    accept: z.boolean(),
    note: boundedText(20000).nullable(),
  })
  .strict()
  .refine((c) => c.operation_id !== c.proposal_id);
const source = z
  .string()
  .url()
  .max(2048)
  .refine((s) => {
    const u = new URL(s);
    return (
      ['https:', 'http:'].includes(u.protocol) &&
      !u.username &&
      !u.password &&
      !u.search &&
      !u.hash &&
      u.pathname === '/'
    );
  });
const proposal = z
  .object({
    id: locationId,
    operation_id: locationId,
    reservation_id: locationId,
    action: z.enum(['trash', 'restore']),
    author_person_id: locationId,
    command_sha256: digest,
  })
  .strict();
/** The review witness contains public proposal identities, never another actor's original session or notes. */
export const bookingLifecycleIntent = z
  .discriminatedUnion('format', [
    z
      .object({
        format: z.literal('family.booking-lifecycle-intent.v1'),
        source_url: source,
        command: bookingLifecycleCommand,
        display_name: boundedText(4096).optional(),
      })
      .strict(),
    z
      .object({
        format: z.literal('family.booking-lifecycle-review-intent.v1'),
        source_url: source,
        command: bookingLifecycleReviewCommand,
        proposal,
        display_name: boundedText(4096).optional(),
      })
      .strict(),
  ])
  .refine(
    (p) =>
      p.format !== 'family.booking-lifecycle-review-intent.v1' ||
      (p.command.proposal_id === p.proposal.id &&
        p.command.command_sha256 === p.proposal.command_sha256 &&
        p.command.operation_id !== p.proposal.operation_id)
  );
export type BookingLifecycleIntent = z.infer<typeof bookingLifecycleIntent>;
export const isLifecycleReview = (
  p: BookingLifecycleIntent
): p is Extract<BookingLifecycleIntent, { format: 'family.booking-lifecycle-review-intent.v1' }> =>
  p.format === 'family.booking-lifecycle-review-intent.v1';
export const bookingLifecycleReceipt = z
  .object({
    format: z.literal('family.booking-lifecycle-receipt.v1'),
    operation_id: locationId,
    trip_id: locationId,
    reservation_id: locationId,
    action: z.enum(['trash', 'restore']),
    status: z.enum(['committed', 'proposed', 'rejected', 'cancelled']),
    changed: z.boolean(),
    lifecycle_revision: generation.nullable(),
    proposal_id: locationId.nullable(),
    read_current_required: z.literal(true),
  })
  .strict()
  .refine((a) =>
    a.status === 'committed'
      ? a.lifecycle_revision !== null
      : !a.changed &&
        a.lifecycle_revision === null &&
        (!['proposed', 'rejected'].includes(a.status) || a.proposal_id !== null)
  );
export const bookingLifecycleReviewReceipt = z
  .object({
    format: z.literal('family.booking-lifecycle-review-receipt.v1'),
    operation_id: locationId,
    proposal_id: locationId,
    decision: z.enum(['approved', 'rejected']),
    result: bookingLifecycleReceipt,
    read_current_required: z.literal(true),
  })
  .strict()
  .refine(
    (a) =>
      a.result.proposal_id === a.proposal_id &&
      a.result.status === (a.decision === 'approved' ? 'committed' : 'rejected')
  );
const lifecycleOutcome = z
  .object({
    format: z.literal('family.booking-lifecycle-outcome.v1'),
    current_scope: bookingCreationScope,
    operation_id: locationId,
    reservation_id: locationId,
    status: z.enum(['unknown', 'committed', 'proposed', 'rejected', 'cancelled']),
    acknowledgement: bookingLifecycleReceipt.nullable(),
  })
  .strict()
  .refine((o) =>
    o.status === 'unknown'
      ? o.acknowledgement === null
      : o.acknowledgement === null
        ? o.status === 'cancelled'
        : o.acknowledgement.status === o.status
  );
const reviewOutcome = z
  .object({
    format: z.literal('family.booking-lifecycle-review-outcome.v1'),
    current_scope: bookingCreationScope,
    operation_id: locationId,
    proposal_id: locationId,
    status: z.enum(['unknown', 'committed', 'cancelled', 'superseded']),
    acknowledgement: bookingLifecycleReviewReceipt.nullable(),
  })
  .strict()
  .refine((o) => (o.status === 'committed') === (o.acknowledgement !== null));
export type BookingLifecycleOutcome = z.infer<typeof lifecycleOutcome> | z.infer<typeof reviewOutcome>;
export const bookingLifecycleUrl = (trip: string | number) => `/trips/${trip}/family/booking-lifecycle`;
export const lifecycleIdentity = (v: unknown) => dependencyIdentity(v, true);
export const sameLifecycle = (a: unknown, b: unknown) => lifecycleIdentity(a) === lifecycleIdentity(b);
export function lifecycleFailure(message: string): never {
  throw new FamilyApiError(409, 'booking_lifecycle_original_changed', message);
}
export function boundLifecycle(v: unknown, max = 65536) {
  const text = JSON.stringify(v);
  if (typeof text !== 'string' || new TextEncoder().encode(text).length > max)
    lifecycleFailure('The complete booking Trash or review original exceeds its bound.');
  lifecycleIdentity(v);
}
function boundReviewReceipt(
  p: Extract<BookingLifecycleIntent, { format: 'family.booking-lifecycle-review-intent.v1' }>,
  raw: unknown
) {
  const a = bookingLifecycleReviewReceipt.parse(raw),
    c = p.command,
    target = p.proposal;
  if (
    a.operation_id !== c.operation_id ||
    a.proposal_id !== c.proposal_id ||
    a.decision !== (c.accept ? 'approved' : 'rejected') ||
    a.result.trip_id !== c.scope.trip_id ||
    a.result.operation_id !== target.operation_id ||
    a.result.reservation_id !== target.reservation_id ||
    a.result.action !== target.action
  )
    lifecycleFailure('The review reply differs from the original proposal or decision.');
  return a;
}
function boundReceipt(p: BookingLifecycleIntent, raw: unknown) {
  if (isLifecycleReview(p)) return boundReviewReceipt(p, raw);
  const a = bookingLifecycleReceipt.parse(raw),
    c = p.command;
  if (
    a.operation_id !== c.operation_id ||
    a.trip_id !== c.scope.trip_id ||
    a.reservation_id !== c.reservation_id ||
    a.action !== c.action ||
    (a.status === 'committed' && a.lifecycle_revision !== c.observation.lifecycle_revision + (a.changed ? 1 : 0)) ||
    (c.publication === 'direct' && (a.proposal_id !== null || ['proposed', 'rejected'].includes(a.status))) ||
    (c.publication === 'propose' && a.status !== 'cancelled' && a.proposal_id === null)
  )
    lifecycleFailure('The Trash or restore reply differs from the exact original.');
  return a;
}
export function checkedLifecycleReceipt(p: BookingLifecycleIntent, raw: unknown) {
  boundLifecycle(raw);
  const a = boundReceipt(p, raw);
  if (
    !isLifecycleReview(p) &&
    'status' in a &&
    a.status !== (p.command.publication === 'direct' ? 'committed' : 'proposed')
  )
    lifecycleFailure('The dispatch reply differs from the original publication choice.');
  return a;
}
export function checkedLifecycleOutcome(p: BookingLifecycleIntent, raw: unknown): BookingLifecycleOutcome {
  boundLifecycle(raw);
  const o = isLifecycleReview(p) ? reviewOutcome.parse(raw) : lifecycleOutcome.parse(raw),
    c = p.command;
  if (
    o.operation_id !== c.operation_id ||
    ['trip_id', 'family_id', 'user_id', 'person_id'].some(
      (k) => o.current_scope[k as keyof typeof o.current_scope] !== c.scope[k as keyof typeof c.scope]
    ) ||
    ('proposal_id' in o
      ? !isLifecycleReview(p) || o.proposal_id !== p.command.proposal_id
      : isLifecycleReview(p) || o.reservation_id !== p.command.reservation_id) ||
    (!isLifecycleReview(p) && p.command.publication === 'direct' && ['proposed', 'rejected'].includes(o.status))
  )
    lifecycleFailure('The recovered decision belongs to another original, Trip or account. Nothing was removed.');
  if (o.acknowledgement) boundReceipt(p, o.acknowledgement);
  return o;
}
