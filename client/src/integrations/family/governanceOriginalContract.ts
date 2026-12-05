import { z } from 'zod';
import { bookingUnitIntent } from './bookingUnitContract';
import {
  checkedGovernance,
  governanceGroup,
  governanceReceipt,
  governanceScope,
  governanceView,
} from './governanceContract';
import { dependencyIdentity } from './packingBagDependencyContract';
import { locationId } from './planLocationContract';
const uuid = locationId.refine((v) => v === v.toLowerCase(), 'Use a canonical UUID');
const note = z
  .string()
  .refine((v) => new TextEncoder().encode(v).length <= 20000, 'Governance note exceeds its UTF-8 bound')
  .nullable()
  .optional();
const submit = z.object({ summary: note }).strict(),
  review = z.object({ accept: z.boolean(), note }).strict();
const same = (a: unknown, b: unknown) => dependencyIdentity(a, true) === dependencyIdentity(b, true);
function bounded(v: unknown) {
  try {
    return new TextEncoder().encode(JSON.stringify(v)).length <= 8388608;
  } catch {
    return false;
  }
}
export const governanceOriginalScope = z
  .object({
    ...governanceScope.shape,
    version: z.literal(2),
    trip_id: uuid,
    family_id: uuid,
    user_id: uuid,
    person_id: uuid,
    session_id: uuid,
  })
  .strict();
export const governanceOriginalCommand = z
  .object({
    format: z.literal('family.plan-governance.v2'),
    operation_id: uuid,
    scope: governanceOriginalScope,
    action: z.enum(['submit', 'review_op', 'review_request']),
    target_id: uuid,
    observation: governanceGroup,
    parameters: z.record(z.string(), z.unknown()),
  })
  .strict()
  .superRefine((p, ctx) => {
    const { scope: s, observation: g } = p;
    if (
      !bounded(p) ||
      (p.action === 'submit') !== (s.layer === 'myDraft') ||
      g.record.trip_id !== s.trip_id ||
      !g.operations.length ||
      new Set(g.operations.map((o) => o.id)).size !== g.operations.length ||
      g.operations.some((o) => (p.action === 'submit' ? o.draft_id : o.request_id) !== g.record.id) ||
      (p.action === 'submit' && g.record.owner_person_id !== s.person_id) ||
      (p.action === 'review_op'
        ? g.operations.length !== 1 || g.operations[0].id !== p.target_id
        : g.record.id !== p.target_id) ||
      !(p.action === 'submit' ? submit : review).safeParse(p.parameters).success ||
      (p.action === 'review_request' && typeof p.parameters.note === 'string' && p.parameters.note !== '')
    )
      ctx.addIssue({
        code: 'custom',
        message:
          'The complete governance original must bind its current layer, actor, observed group, decision and bounds.',
      });
  });
export const governanceOriginalIntent = z
  .object({
    format: z.literal('family.plan-governance-intent.v2'),
    source_url: bookingUnitIntent.shape.source_url,
    command: governanceOriginalCommand,
  })
  .strict();
/** Availability qualification; opaque legacy proposals remain readable, never silently upgraded. */
export function governanceOriginalSupported(p: z.infer<typeof governanceOriginalCommand>) {
  return p.observation.operations.every((o) => {
    if (!o.payload || typeof o.payload !== 'object' || Array.isArray(o.payload)) return false;
    const v = o.payload as Record<string, unknown>;
    return (
      v.schema_version === 2 &&
      v.contract === 'family.plan_change.v2' &&
      ['location', 'visit'].includes(String(v.domain)) &&
      o.module === (v.domain === 'location' ? 'trip_place' : 'plan_item')
    );
  });
}
export const governanceOriginalContext = z
  .object({
    format: z.literal('family.plan-governance-context.v2'),
    scope: governanceOriginalScope,
    trip_revision: z.number().int().positive().safe(),
    view: governanceView,
    native_controls: z.literal(false),
  })
  .strict()
  .superRefine((v, ctx) => {
    const { session_id: _session, ...scope } = v.scope;
    try {
      checkedGovernance(v.view, { ...scope, version: 1 });
      if (!bounded(v)) throw new Error('Bound');
    } catch {
      ctx.addIssue({
        code: 'custom',
        message: 'The governance view must belong to the same complete current context.',
      });
    }
  });
const outcome = z
  .object({
    format: z.literal('family.plan-governance-outcome.v2'),
    current_scope: governanceOriginalScope,
    operation_id: uuid,
    trip_id: uuid,
    status: z.enum(['unknown', 'committed', 'cancelled']),
    acknowledgement: governanceReceipt.nullable(),
  })
  .strict();
export function checkedGovernanceOriginalOutcome(original: z.infer<typeof governanceOriginalIntent>, raw: unknown) {
  const p = governanceOriginalIntent.parse(original),
    c = p.command,
    o = outcome.parse(raw),
    { session_id: _before, ...before } = c.scope,
    { session_id: _now, ...now } = o.current_scope,
    a = o.acknowledgement;
  if (
    !bounded(o) ||
    !same(before, now) ||
    o.operation_id !== c.operation_id ||
    o.trip_id !== c.scope.trip_id ||
    (o.status === 'committed') !== (a !== null) ||
    (a &&
      (a.operation_id !== c.operation_id ||
        a.trip_id !== c.scope.trip_id ||
        a.target_id !== c.target_id ||
        a.action !== c.action))
  )
    throw new Error('Another governance original outcome was returned. Preserve the exact original.');
  return o;
}
export type GovernanceOriginalIntent = z.infer<typeof governanceOriginalIntent>;
