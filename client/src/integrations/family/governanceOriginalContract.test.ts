import { expect, it } from 'vitest';
import wire from '../../../tests/helpers/fixtures/governanceOriginalRecovery.json';
import { governanceCommand } from './governanceContract';
import {
  checkedGovernanceOriginalOutcome,
  governanceOriginalCommand,
  governanceOriginalContext,
  governanceOriginalIntent,
  governanceOriginalSupported,
} from './governanceOriginalContract';
const id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const original = (command: unknown) =>
  governanceOriginalIntent.parse({
    format: 'family.plan-governance-intent.v2',
    source_url: 'http://127.0.0.1:55331',
    command,
  });
it('preserves the real closed v2 context without widening historical grammar', () => {
  expect(governanceOriginalContext.parse(wire.context)).toEqual(wire.context);
  expect(governanceOriginalContext.parse(wire.context).native_controls).toBe(false);
  expect(governanceCommand.safeParse(wire.submit_command).success).toBe(false);
});
it.each(['submit', 'review', 'rejected', 'cancelled'] as const)(
  'preserves exact %s original and actual SQL outcome',
  (kind) => {
    const p = original(wire[(kind + '_command') as keyof typeof wire]);
    expect(p.command).toEqual(wire[(kind + '_command') as keyof typeof wire]);
    expect(checkedGovernanceOriginalOutcome(p, wire[(kind + '_outcome') as keyof typeof wire])).toEqual(
      wire[(kind + '_outcome') as keyof typeof wire]
    );
  }
);
it('unknown result remains unknown, with no acknowledgement', () => {
  const out = checkedGovernanceOriginalOutcome(original(wire.cancelled_command), wire.unknown_outcome);
  expect(out.status).toBe('unknown');
  expect(out.acknowledgement).toBeNull();
});
it.each(['layer', 'owner', 'parent', 'target', 'duplicates', 'empty', 'extra', 'parameters', 'note_utf8'] as const)(
  'refuses malformed original %s before dispatch',
  (kind) => {
    const p = structuredClone(wire.submit_command);
    if (kind === 'layer') p.scope.layer = 'published';
    if (kind === 'owner') p.observation.record.owner_person_id = id;
    if (kind === 'parent') p.observation.operations[0].draft_id = id;
    if (kind === 'target') p.target_id = id;
    if (kind === 'duplicates') p.observation.operations.push(p.observation.operations[0]);
    if (kind === 'empty') p.observation.operations = [];
    if (kind === 'extra') Object.assign(p, { unexpected: true });
    if (kind === 'parameters') Object.assign(p.parameters, { accept: true });
    if (kind === 'note_utf8') p.parameters.summary = '😀'.repeat(5001);
    expect(governanceOriginalCommand.safeParse(p).success).toBe(false);
  }
);
it.each(['scope', 'operation', 'trip', 'target', 'action', 'acknowledgement', 'status'] as const)(
  'refuses another or inconsistent outcome %s',
  (kind) => {
    const out = structuredClone(wire.submit_outcome);
    if (kind === 'scope') out.current_scope.person_id = id;
    if (kind === 'operation') out.operation_id = id;
    if (kind === 'trip') out.trip_id = id;
    if (kind === 'target') out.acknowledgement.target_id = id;
    if (kind === 'action') out.acknowledgement.action = 'review_request';
    if (kind === 'acknowledgement') out.acknowledgement = null;
    if (kind === 'status') out.status = 'unknown';
    expect(() => checkedGovernanceOriginalOutcome(original(wire.submit_command), out)).toThrow();
  }
);
it('allows another current sign-in only in outcome inspection without changing the original', () => {
  const p = original(wire.submit_command),
    before = structuredClone(p),
    out = structuredClone(wire.submit_outcome);
  out.current_scope.session_id = id;
  expect(checkedGovernanceOriginalOutcome(p, out).current_scope.session_id).toBe(id);
  expect(p).toEqual(before);
});
it('keeps opaque legacy content inspectable while refusing its availability for the new writer', () => {
  const p = governanceOriginalCommand.parse(wire.submit_command);
  expect(governanceOriginalSupported(p)).toBe(true);
  p.observation.operations[0].payload = { schema_version: 1, body: 'Preserve old personal proposal' };
  const old = governanceOriginalCommand.parse(p);
  expect(old.observation.operations[0].payload).toEqual(p.observation.operations[0].payload);
  expect(governanceOriginalSupported(old)).toBe(false);
});
it.each(['scope', 'owner', 'parent'] as const)('refuses mismatched private context %s', (kind) => {
  const w = structuredClone(wire.context);
  if (kind === 'scope') w.view.scope.user_id = id;
  if (kind === 'owner') w.view.draft.record.owner_person_id = id;
  if (kind === 'parent') w.view.draft.operations[0].draft_id = id;
  expect(governanceOriginalContext.safeParse(w).success).toBe(false);
});
