import { z } from 'zod';
import { dependencyIdentity } from './packingBagDependencyContract';
import { locationId } from './planLocationContract';
import { FamilyApiError } from './repository';
import {
  stayChangeCommand,
  stayChangeContext,
  stayChangeOutcome,
  stayChangeReceipt,
  stayChangeReview,
  stayChangeReviewDispatchOutcome,
  stayChangeReviewOutcome,
  stayChangeSelection,
  stayCreationReviewDispatchOutcome,
  stayCreationReviewOutcome,
  stayManagementView,
} from './stayChangeContract';
import {
  stayCreationCommand,
  stayCreationContext,
  stayCreationOutcome,
  stayCreationReceipt,
  stayCreationReview,
} from './stayCreationContract';

const original = {
  format: z.literal('family.stay-website-original.v1'),
  source_url: z
    .string()
    .url()
    .max(2048)
    .refine((s) => ['http:', 'https:'].includes(new URL(s).protocol)),
};
/** A new namespace, never an extension of the older civil-only stay commands. */
export const stayManagementOriginal = z.discriminatedUnion('kind', [
  z.object({ ...original, kind: z.literal('create'), command: stayCreationCommand }).strict(),
  z.object({ ...original, kind: z.literal('change'), command: stayChangeCommand }).strict(),
  z.object({ ...original, kind: z.literal('review_creation'), command: stayCreationReview }).strict(),
  z.object({ ...original, kind: z.literal('review_change'), command: stayChangeReview }).strict(),
]);
export type StayManagementOriginal = z.infer<typeof stayManagementOriginal>;
export const stayManagementContextRequest = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('create'), location_id: locationId, with_booking: z.boolean() }).strict(),
  z.object({ kind: z.literal('change'), stay_id: locationId, selection: stayChangeSelection }).strict(),
]);
export const stayManagementPageRequest = z
  .object({
    after: stayManagementView.shape.trash.shape.next_cursor.default(null),
    limit: z.number().int().min(1).max(50).default(25),
  })
  .strict();
export const stayManagementRpc = {
  create: ['create_family_stay_companions_v1', 'get_family_stay_creation_outcome_v1'],
  change: ['change_family_stay_v1', 'get_family_stay_change_outcome_v1'],
  review_creation: ['review_family_stay_creation_v1', 'get_family_stay_creation_review_outcome_v2'],
  review_change: ['review_family_stay_change_v1', 'get_family_stay_change_review_outcome_v2'],
} as const;
export const stayOriginalIdentity = (v: unknown) => dependencyIdentity(v, true);
export const isStayReview = (p: StayManagementOriginal) => p.kind === 'review_creation' || p.kind === 'review_change';
export const stayManagementUrl = (trip: string | number) => `/trips/${trip}/family/stay-management`;
export function stayProtocolFailure(message: string): never {
  throw new FamilyApiError(409, 'stay_management_original_changed', message);
}
export function boundStayValue(value: unknown, bytes = 139264) {
  const text = JSON.stringify(value);
  if (typeof text !== 'string' || new TextEncoder().encode(text).length > bytes)
    throw new FamilyApiError(400, 'stay_management_bound', 'The complete lodging request exceeds its bound.');
}
type StayReceipt = ReturnType<typeof stayCreationReceipt.parse> | ReturnType<typeof stayChangeReceipt.parse>;
function matchesCreation(p: Extract<StayManagementOriginal, { kind: 'create' }>, a: StayReceipt) {
  return (
    a.operation_id === p.command.operation_id &&
    a.stay_id === p.command.stay.id &&
    'reservation_id' in a &&
    a.reservation_id === (p.command.booking?.id ?? null) &&
    a.arrival_visit_id === (p.command.arrival?.id ?? null)
  );
}
export function checkedStayReceipt(p: StayManagementOriginal, raw: unknown) {
  const a = (p.kind === 'create' || p.kind === 'review_creation' ? stayCreationReceipt : stayChangeReceipt).parse(raw);
  if (a.trip_id !== p.command.scope.trip_id) stayProtocolFailure('The lodging receipt belongs to another Trip.');
  if (p.kind === 'create' && !matchesCreation(p, a))
    stayProtocolFailure('The lodging receipt differs from the original companions.');
  if (
    p.kind === 'change' &&
    (a.operation_id !== p.command.operation_id ||
      a.stay_id !== p.command.stay_id ||
      !('action' in a) ||
      a.action !== p.command.action)
  )
    stayProtocolFailure('The lodging receipt differs from the original change.');
  if (
    (p.kind === 'review_creation' || p.kind === 'review_change') &&
    a.status !== (p.command.accept ? 'committed' : 'rejected')
  )
    stayProtocolFailure('The lodging review receipt differs from the original decision.');
  return a;
}
export function checkedStayOutcome(p: StayManagementOriginal, raw: unknown) {
  const o =
    p.kind === 'create'
      ? stayCreationOutcome.parse(raw)
      : p.kind === 'change'
        ? stayChangeOutcome.parse(raw)
        : p.kind === 'review_creation'
          ? z.union([stayCreationReviewDispatchOutcome, stayCreationReviewOutcome]).parse(raw)
          : z.union([stayChangeReviewDispatchOutcome, stayChangeReviewOutcome]).parse(raw);
  const s = o.current_scope,
    expected = p.command.scope;
  if (
    o.operation_id !== p.command.operation_id ||
    s.trip_id !== expected.trip_id ||
    s.family_id !== expected.family_id ||
    s.user_id !== expected.user_id ||
    s.person_id !== expected.person_id
  )
    stayProtocolFailure('The lodging outcome belongs to another original or account.');
  if (
    (p.kind === 'review_creation' || p.kind === 'review_change') &&
    (!('proposal_id' in o) || o.proposal_id !== p.command.proposal_id)
  )
    stayProtocolFailure('The lodging outcome belongs to another proposal.');
  if (p.kind === 'create' || p.kind === 'change') {
    const id = p.kind === 'create' ? p.command.stay.id : p.command.stay_id;
    if (!('stay_id' in o) || o.stay_id !== id || o.trip_id !== expected.trip_id)
      stayProtocolFailure('The lodging outcome belongs to another stay.');
  }
  if (o.acknowledgement) checkedStayReceipt(p, o.acknowledgement);
  return o;
}
export function checkedStayContext(request: z.infer<typeof stayManagementContextRequest>, raw: unknown) {
  if (request.kind === 'create') return stayCreationContext.parse(raw);
  const c = stayChangeContext.parse(raw);
  if (
    c.state.calendar.stay_id !== request.stay_id ||
    c.state.calendar.trip_id !== c.scope.trip_id ||
    c.state.calendar.trip_revision !== c.observation.trip_revision ||
    stayOriginalIdentity(c.selection) !== stayOriginalIdentity(request.selection)
  )
    stayProtocolFailure('The lodging context differs from the selected stay or companions.');
  return c;
}
