import { z } from 'zod';
import { bookingCreationScope } from './bookingCreationContract';
import { bookingLifecycleObservation, lifecycleFailure } from './bookingLifecycleContract';
import { bookingLifecycleState } from './bookingLifecycleReadContract';
import { locationId } from './planLocationContract';

const blocker = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('active_stay'), id: locationId }).strict(),
  z.object({ kind: z.literal('current_day'), id: locationId }).strict(),
  z.object({ kind: z.literal('active_visit'), id: locationId }).strict(),
  z.object({ kind: z.literal('unsupported_reference'), id: z.null() }).strict(),
]);
const count = z.number().int().nonnegative().safe().max(2000);
/** Public context intentionally has no database catalog, private histories or foreign sessions. */
const contextBase = z
  .object({
    scope: bookingCreationScope,
    state: bookingLifecycleState,
    observation: bookingLifecycleObservation,
    authority: z.object({ direct: z.boolean(), propose: z.boolean() }).strict(),
    blockers: z.array(blocker).max(6001),
    dependency_blocks: z.object({ trash: z.boolean(), restore: z.boolean() }).strict(),
    preserved_counts: z.object({ expenses: count, files: count, travelers: count }).strict(),
  })
  .strict();
const contextConsistent = (c: z.infer<typeof contextBase>) => {
  const keys = c.blockers.map((b) => b.kind + ':' + (b.id ?? ''));
  return (
    c.scope.trip_id === c.state.trip_id &&
    c.state.revision === c.observation.lifecycle_revision &&
    c.dependency_blocks.trash === keys.length > 0 &&
    c.dependency_blocks.restore === c.blockers.some((b) => b.kind === 'unsupported_reference') &&
    keys.every((key, i) => key === key.toLowerCase() && (i === 0 || keys[i - 1] < key))
  );
};
export const bookingLifecycleContext = contextBase
  .extend({
    format: z.literal('family.booking-lifecycle-api-context.v1'),
    admission: z.object({ dispatch: z.literal(false), native_controls: z.literal(false) }).strict(),
  })
  .refine(contextConsistent, 'The complete lifecycle state, dependency blocks and observation must agree');
export const nativeBookingLifecycleContext = contextBase
  .extend({
    format: z.literal('family.booking-lifecycle-api-context.v2'),
    admission: z.object({ dispatch: z.literal(true), native_controls: z.literal(true) }).strict(),
  })
  .refine(contextConsistent, 'The complete lifecycle state, dependency blocks and observation must agree');
export type BookingLifecycleContext =
  z.infer<typeof bookingLifecycleContext> | z.infer<typeof nativeBookingLifecycleContext>;
export const bookingLifecycleContextRequest = z.object({ reservation_id: locationId }).strict();
const proposal = z
  .object({
    id: locationId,
    operation_id: locationId,
    reservation_id: locationId,
    action: z.enum(['trash', 'restore']),
    author_person_id: locationId,
    command_sha256: z.string().regex(/^[a-f0-9]{64}$/),
    can_review: z.boolean(),
  })
  .strict();
const proposalsBase = z
  .object({
    scope: bookingCreationScope,
    proposals: z.array(proposal).max(2000),
  })
  .strict();
const proposalsConsistent = (p: z.infer<typeof proposalsBase>) =>
  new Set(p.proposals.map((q) => q.id)).size === p.proposals.length &&
  new Set(p.proposals.map((q) => q.author_person_id + ':' + q.operation_id)).size === p.proposals.length;
export const bookingLifecycleProposals = proposalsBase
  .extend({
    format: z.literal('family.booking-lifecycle-proposals.v1'),
    native_controls: z.literal(false),
  })
  .refine(proposalsConsistent, 'Proposal identities and submission operation IDs must be distinct');
export const nativeBookingLifecycleProposals = proposalsBase
  .extend({
    format: z.literal('family.booking-lifecycle-proposals.v2'),
    native_controls: z.literal(true),
  })
  .refine(proposalsConsistent, 'Proposal identities and submission operation IDs must be distinct');
export function checkedLifecycleProposals(raw: unknown, native = false) {
  return (native ? nativeBookingLifecycleProposals : bookingLifecycleProposals).parse(raw);
}
export function checkedLifecycleContext(raw: unknown, trip: string, reservation: string, native = false) {
  const c = (native ? nativeBookingLifecycleContext : bookingLifecycleContext).parse(raw);
  if (c.scope.trip_id !== trip || c.state.reservation_id !== reservation)
    lifecycleFailure('The lifecycle context belongs to another original booking or Trip.');
  return c;
}
