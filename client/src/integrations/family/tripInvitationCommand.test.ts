import { expect, it } from 'vitest';
import {
  parseTripInvitationAcknowledgement,
  parseTripInvitationCommand,
  parseTripInvitationOutcome,
} from './tripInvitationCommand';
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const command = () => ({
  format: 'family.trip-invitation-command.v1',
  operation_id: id(1),
  scope: {
    version: 1,
    layer: 'published',
    trip_id: id(2),
    family_id: id(3),
    user_id: id(4),
    person_id: id(5),
    session_id: id(6),
  },
  link_id: id(7),
  token_sha256: 'a'.repeat(64),
  expected_revision: 4,
  subject_sha256: 'b'.repeat(64),
});
const ack = (cancel = false, changed = true) => ({
  format: 'family.trip-invitation-ack.v1',
  operation_id: id(1),
  trip_id: id(2),
  person_id: id(5),
  link_id: id(7),
  original_session_id: id(6),
  status: cancel ? 'cancelled' : 'committed',
  changed: cancel ? null : changed,
  roster_id: cancel ? null : id(8),
  revision_before: 4,
  revision_after: cancel ? null : 4 + (changed ? 1 : 0),
  read_current_required: true,
});
it('freezes exact self-only original and changed/noop/cancelled acknowledgements', () => {
  const c = parseTripInvitationCommand(command());
  expect(Object.isFrozen(c.scope)).toBe(true);
  expect(parseTripInvitationAcknowledgement(ack(), c).changed).toBe(true);
  expect(parseTripInvitationAcknowledgement(ack(false, false), c).revision_after).toBe(4);
  expect(parseTripInvitationAcknowledgement(ack(true), c).roster_id).toBeNull();
});
it.each([
  'extra',
  'target',
  'raw-token',
  'scope-extra',
  'scope-session',
  'scope-layer',
  'scope-version',
  'unsafe',
  'float',
  'zero',
  'string-revision',
  'uppercase-hash',
  'bad-id',
])('rejects changed %s original', (kind) => {
  const c = command();
  if (kind === 'extra') Object.assign(c, { allow: true });
  if (kind === 'target') Object.assign(c, { person_id: id(99) });
  if (kind === 'raw-token') Object.assign(c, { token: 'ti1_secret' });
  if (kind === 'scope-extra') Object.assign(c.scope, { role: 'patriarch' });
  if (kind === 'scope-session') c.scope.session_id = 'invalid';
  if (kind === 'scope-layer') c.scope.layer = 'personal';
  if (kind === 'scope-version') c.scope.version = 2;
  if (kind === 'unsafe') c.expected_revision = Number.MAX_SAFE_INTEGER + 1;
  if (kind === 'float') c.expected_revision = 1.5;
  if (kind === 'zero') c.expected_revision = 0;
  if (kind === 'string-revision') Object.assign(c, { expected_revision: '4' });
  if (kind === 'uppercase-hash') c.token_sha256 = 'A'.repeat(64);
  if (kind === 'bad-id') c.link_id = 'invalid';
  expect(() => parseTripInvitationCommand(c)).toThrow();
});
it.each([
  'person_id',
  'trip_id',
  'link_id',
  'operation_id',
  'original_session_id',
  'revision_before',
  'revision_after',
  'roster_id',
  'read_current_required',
  'status',
  'extra',
])('rejects corrupt %s acknowledgement', (kind) => {
  const a = ack();
  if (kind === 'revision_before' || kind === 'revision_after') a[kind] = 99;
  else if (kind === 'roster_id') a.roster_id = null;
  else if (kind === 'read_current_required') a.read_current_required = false;
  else if (kind === 'status') a.status = 'cancelled';
  else if (kind === 'extra') Object.assign(a, { role: 'owner' });
  else Object.assign(a, { [kind]: id(99) });
  expect(() => parseTripInvitationAcknowledgement(a, parseTripInvitationCommand(command()))).toThrow();
});
it('permits same-actor successor outcome inspection without changing the original session', () => {
  const c = parseTripInvitationCommand(command()),
    scope = { ...c.scope, session_id: id(99) };
  const out = {
    format: 'family.trip-invitation-outcome.v1',
    operation_id: c.operation_id,
    current_scope: scope,
    status: 'committed',
    acknowledgement: ack(),
  };
  expect(parseTripInvitationOutcome(out, c, scope).acknowledgement?.original_session_id).toBe(id(6));
  expect(() =>
    parseTripInvitationOutcome({ ...out, current_scope: { ...scope, person_id: id(88) } }, c, scope)
  ).toThrow();
  expect(() => parseTripInvitationOutcome({ ...out, status: 'unknown' }, c, scope)).toThrow();
  expect(
    parseTripInvitationOutcome({ ...out, status: 'unknown', acknowledgement: null }, c, scope).acknowledgement
  ).toBeNull();
});
