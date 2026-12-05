import { z } from 'zod';
import { bookingCreationScope } from './bookingCreationContract';
import { locationId } from './planLocationContract';
import { timedBookingDays } from './timedBookingUnitContract';
import {
  transportProposalCommand,
  transportProposalContext,
  transportProposalReviewView,
} from './transportProposalContract';

const common = {
  scope: bookingCreationScope,
  revision: z.number().int().positive().safe(),
  days: z.array(timedBookingDays.element.extend({ title: z.string().nullable() }).strict()).max(3660),
  people: z
    .array(
      z
        .object({
          person_id: locationId,
          display_name: z.string(),
          available: z.boolean(),
          is_guest: z.boolean().nullable(),
          active: z.boolean(),
          on_trip: z.boolean(),
        })
        .strict()
    )
    .max(10000),
  native_controls: z.literal(false),
};
type Labels = {
  scope: z.infer<typeof bookingCreationScope>;
  days: z.infer<typeof common.days>;
  people: z.infer<typeof common.people>;
};
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
function labelsValid(v: Labels) {
  return (
    new Set(v.days.map((d) => d.id)).size === v.days.length &&
    v.days.every((d, i) => d.trip_id === v.scope.trip_id && d.day_index === i + 1) &&
    v.people.every(
      (p, i) =>
        (i === 0 || v.people[i - 1].person_id < p.person_id) &&
        (p.available ? p.is_guest !== null : !p.active && p.is_guest === null)
    )
  );
}
export const transportFormWorkspace = z
  .object({
    ...common,
    format: z.literal('family.transport-form-workspace.v1'),
    context: transportProposalContext,
  })
  .strict()
  .superRefine((v, ctx) => {
    if (
      !labelsValid(v) ||
      !same(v.scope, v.context.scope) ||
      v.revision !== v.context.observation.trip_revision ||
      !same(
        v.days.map(({ title: _title, ...day }) => day),
        v.context.days
      ) ||
      !same(
        v.people.filter((p) => p.available && p.active && p.on_trip).map((p) => p.person_id),
        v.context.roster
      ) ||
      v.context.state?.travelers.some((id) => !v.people.some((p) => p.person_id === id))
    )
      ctx.addIssue({
        code: 'custom',
        message: 'The complete transport context and display metadata must share one observation.',
      });
  });
export const transportReviewWorkspace = z
  .object({
    ...common,
    format: z.literal('family.transport-review-workspace.v1'),
    view: transportProposalReviewView,
    own_originals: z.array(z.object({ proposal_id: locationId, command: transportProposalCommand }).strict()).max(2000),
  })
  .strict()
  .superRefine((v, ctx) => {
    const required = v.view.proposals
      .flatMap((q) => [q.author_person_id, ...q.intent.travelers])
      .concat(v.view.current.flatMap((c) => c.state?.travelers ?? []));
    const ownValid =
      new Set(v.own_originals.map((o) => o.proposal_id)).size === v.own_originals.length &&
      v.own_originals.every((o) => {
        const q = v.view.proposals.find((p) => p.id === o.proposal_id),
          c = o.command;
        const { format: _f, scope: s, observation: _obs, operation_id: op, ...intent } = c;
        return (
          q &&
          s.trip_id === v.scope.trip_id &&
          s.family_id === v.scope.family_id &&
          s.user_id === v.scope.user_id &&
          s.person_id === v.scope.person_id &&
          q.author_person_id === s.person_id &&
          q.operation_id === op &&
          c.observation.trip_revision <= v.revision &&
          same(intent, q.intent)
        );
      });
    if (
      !labelsValid(v) ||
      !ownValid ||
      !same(v.scope, v.view.scope) ||
      required.some((id) => !v.people.some((p) => p.person_id === id))
    )
      ctx.addIssue({
        code: 'custom',
        message: 'Every proposed/current transport and Person label must belong to the same review snapshot.',
      });
  });
export type TransportFormWorkspace = z.infer<typeof transportFormWorkspace>;
export type TransportReviewWorkspace = z.infer<typeof transportReviewWorkspace>;

export function transportPersonName(labels: Pick<TransportReviewWorkspace, 'days' | 'people'>, id: string) {
  const p = labels.people.find((p) => p.person_id === id);
  return p
    ? p.display_name +
        (!p.available ? ' (unavailable)' : !p.active ? ' (archived)' : !p.on_trip ? ' (no longer on this trip)' : '')
    : 'Unavailable traveler';
}
