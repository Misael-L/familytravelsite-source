import { afterEach, expect, it, vi } from 'vitest';
import {
  parseTripPeopleAck,
  parseTripPeopleCommand,
  parseTripPeopleContext,
  parseTripPeopleOutcome,
  prepareTripPeopleCommand,
  type TripPeopleCommand,
} from './tripPeopleCommandContract';
import { tripPeopleCommandsQualified } from './tripPeopleCommandQualification';
import { tripPeopleRpcNames, tripPeopleRpcRequest } from './tripPeopleRpcContract';
import { allowsTripPeopleRpc } from './tripPeopleSdkBoundary';
const gate = vi.hoisted(() => ({ read: true }));
vi.mock('./tripPeopleReadQualification', () => ({ tripPeopleReadQualified: () => gate.read }));
const id = (n: number) => `fd321000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const scope = {
  version: 1 as const,
  layer: 'published' as const,
  trip_id: id(1),
  family_id: id(2),
  user_id: id(3),
  person_id: id(4),
  session_id: id(5),
};
const b = { operation_id: id(6), scope, expected_revision: 1 },
  hash = 'a'.repeat(64);
const commands = [
  { ...b, format: 'family.trip-membership-command.v1', person_id: id(7), is_active: true, subject_sha256: hash },
  {
    ...b,
    format: 'family.trip-guest-command.v1',
    action: 'create',
    guest_person_id: null,
    name: 'Álex 👋',
    subject_sha256: null,
  },
  { ...b, format: 'family.trip-owner-command.v1', target_person_id: id(8), observation_sha256: hash },
].map(parseTripPeopleCommand);
const kind = ['membership', 'guest', 'owner'] as const;
function ack(c: TripPeopleCommand, status: 'committed' | 'cancelled' = 'committed') {
  const common = {
    operation_id: c.operation_id,
    trip_id: scope.trip_id,
    status,
    changed: status === 'committed' ? true : null,
    revision_before: 1,
    revision_after: status === 'committed' ? 2 : null,
    original_session_id: scope.session_id,
    read_current_required: true,
  };
  if (c.format === 'family.trip-membership-command.v1')
    return {
      ...common,
      format: 'family.trip-membership-ack.v1',
      person_id: c.person_id,
      is_active: c.is_active,
      roster_id: status === 'committed' ? id(9) : null,
    };
  if (c.format === 'family.trip-guest-command.v1')
    return {
      ...common,
      format: 'family.trip-guest-ack.v1',
      action: c.action,
      name: c.name,
      guest_person_id: status === 'committed' ? id(7) : null,
      roster_id: status === 'committed' ? id(9) : null,
    };
  return {
    ...common,
    format: 'family.trip-owner-ack.v1',
    target_person_id: c.target_person_id,
    previous_owner_person_id: status === 'committed' ? id(4) : null,
    previous_owner_source: status === 'committed' ? 'creator_default' : null,
    owner_person_id: status === 'committed' ? c.target_person_id : null,
    owner_source: status === 'committed' ? 'explicit' : null,
  };
}
afterEach(() => {
  vi.unstubAllEnvs();
  gate.read = true;
});
for (const [i, c] of commands.entries()) {
  it('validates exact ' + kind[i] + ' commands and historical terminal evidence', () => {
    expect(parseTripPeopleCommand(c)).toEqual(c);
    expect(parseTripPeopleAck(ack(c), c).status).toBe('committed');
    expect(parseTripPeopleAck(ack(c, 'cancelled'), c).status).toBe('cancelled');
    for (const bad of [
      { ...c, extra: true },
      { ...c, expected_revision: 0 },
      { ...c, expected_revision: 9007199254740992 },
      { ...c, scope: { ...scope, session_id: 'invalid' } },
    ])
      expect(() => parseTripPeopleCommand(bad)).toThrow();
    for (const bad of [
      { ...ack(c), operation_id: id(90) },
      { ...ack(c), original_session_id: id(90) },
      { ...ack(c), revision_after: 3 },
      { ...ack(c), read_current_required: false },
      { ...ack(c), format: 'other' },
      { ...ack(c), extra: true },
    ])
      expect(() => parseTripPeopleAck(bad, c)).toThrow();
  });
  it('correlates ' + kind[i] + ' outcome and permits only a successor session change', () => {
    const p = {
      format: `family.trip-${kind[i]}-outcome.v1`,
      operation_id: c.operation_id,
      current_scope: { ...scope, session_id: id(90) },
      status: 'committed',
      acknowledgement: ack(c),
    };
    expect(parseTripPeopleOutcome(p, c).status).toBe('committed');
    expect(parseTripPeopleOutcome({ ...p, status: 'unknown', acknowledgement: null }, c).status).toBe('unknown');
    for (const bad of [
      { ...p, status: 'unknown' },
      { ...p, acknowledgement: null },
      { ...p, current_scope: { ...scope, person_id: id(90) } },
      { ...p, current_scope: { ...scope, family_id: id(90) } },
    ])
      expect(() => parseTripPeopleOutcome(bad, c)).toThrow();
  });
  it('admits only exact ' + kind[i] + ' RPC arguments in the local cohort', () => {
    vi.stubEnv('VITE_FAMILY_TRIP_PEOPLE_COMMAND_QUALIFICATION', 'local-original-v1');
    const names = tripPeopleRpcNames[kind[i]],
      field = i === 0 ? 'p_person_id' : i === 1 ? 'p_guest_person_id' : 'p_target_person_id';
    expect(allowsTripPeopleRpc(names[0], JSON.stringify({ p_trip_id: id(1), [field]: i === 1 ? null : id(7) }))).toBe(
      true
    );
    expect(allowsTripPeopleRpc(names[1], JSON.stringify({ p_command: c }))).toBe(true);
    expect(allowsTripPeopleRpc(names[2], JSON.stringify({ p_command: c, p_cancel: false }))).toBe(true);
    expect(() => tripPeopleRpcRequest(names[1], { p_command: c, extra: true })).toThrow();
    expect(() => tripPeopleRpcRequest(names[2], { p_command: c, p_cancel: 'true' })).toThrow();
    expect(() => tripPeopleRpcRequest(tripPeopleRpcNames[kind[(i + 1) % 3]][1], { p_command: c })).toThrow();
    gate.read = false;
    expect(allowsTripPeopleRpc(names[1], JSON.stringify({ p_command: c }))).toBe(false);
  });
}
it.each(['', 'unknown', 'hosted-original-v1'])('does not admit unqualified profile %s', (value) => {
  vi.stubEnv('VITE_FAMILY_TRIP_PEOPLE_COMMAND_QUALIFICATION', value);
  expect(tripPeopleCommandsQualified()).toBe(false);
});
it('guest creation never accepts a supplied Person or a guessed existing name', () => {
  const c = commands[1];
  for (const bad of [
    { ...c, guest_person_id: id(7) },
    { ...c, subject_sha256: hash },
    { ...c, name: ' Padded' },
    { ...c, name: 'bad\nname' },
    { ...c, name: '😀'.repeat(51) },
  ])
    expect(() => parseTripPeopleCommand(bad)).toThrow();
  expect(parseTripPeopleCommand({ ...c, name: '😀'.repeat(50) })).toBeTruthy();
});
it('requires reviewed identity and authority when preparing participation', () => {
  const subject = {
    person_id: id(7),
    display_name: 'Child',
    user_id: null,
    archived_at: null,
    guest_trip_id: null,
    roster_id: null,
    is_active: false,
  };
  const c = {
    format: 'family.trip-membership-context.v1',
    scope,
    expected_revision: 1,
    subject,
    subject_sha256: hash,
    admission: { manage: true, website_controls: false },
  };
  expect(prepareTripPeopleCommand(c, { kind: 'membership', person_id: id(7), is_active: true }, id(6), scope)).toEqual(
    commands[0]
  );
  expect(() =>
    prepareTripPeopleCommand(
      { ...c, admission: { ...c.admission, manage: false } },
      { kind: 'membership', person_id: id(7), is_active: true },
      id(6),
      scope
    )
  ).toThrow();
  expect(() => parseTripPeopleContext(c, 'membership', scope, id(8))).toThrow();
  expect(() =>
    parseTripPeopleContext({ ...c, subject: { ...subject, is_active: true } }, 'membership', scope, id(7))
  ).toThrow();
});
