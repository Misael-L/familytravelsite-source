import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { allowsCompleteCostsRpc } from './costsSdkBoundary';
const gate = vi.hoisted(() => ({ selected: true, qualified: true, profile: true }));
vi.mock('./tripLifecycleQualification', () => ({
  tripLifecycleControlsSelected: () => gate.selected,
  tripLifecycleCommandsQualified: () => gate.qualified,
}));
vi.mock('./completeCostsProfile', () => ({ completeCostsProfileEnabled: () => gate.profile }));
const id = (n: number) => `fd308000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const command = {
  format: 'family.trip-lifecycle-command.v1',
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
  action: 'archive',
  expected_revision: 1,
};
const admit = (name: string, body: unknown) => allowsCompleteCostsRpc(name, JSON.stringify(body));
beforeEach(() => {
  gate.selected = true;
  gate.qualified = true;
  gate.profile = true;
});
afterEach(() => vi.restoreAllMocks());
it('admits only the three exact typed lifecycle requests in the selected web cohort', () => {
  expect(admit('get_family_trip_lifecycle_context_v1', { p_trip_id: id(2) })).toBe(true);
  expect(admit('save_family_trip_lifecycle_v1', { p_command: command })).toBe(true);
  expect(admit('get_family_trip_lifecycle_outcome_v1', { p_command: command, p_cancel: false })).toBe(true);
  expect(admit('get_family_trip_lifecycle_outcome_v1', { p_command: command, p_cancel: true })).toBe(true);
});
it('permits read recovery while new command admission is closed', () => {
  gate.qualified = false;
  expect(admit('get_family_trip_lifecycle_context_v1', { p_trip_id: id(2) })).toBe(true);
  expect(admit('get_family_trip_lifecycle_outcome_v1', { p_command: command, p_cancel: false })).toBe(true);
  expect(admit('save_family_trip_lifecycle_v1', { p_command: command })).toBe(false);
  expect(admit('get_family_trip_lifecycle_outcome_v1', { p_command: command, p_cancel: true })).toBe(false);
});
it.each(['profile', 'selected'] as const)('refuses lifecycle continuation without %s', (key) => {
  gate[key] = false;
  expect(admit('save_family_trip_lifecycle_v1', { p_command: command })).toBe(false);
  expect(admit('get_family_trip_lifecycle_outcome_v1', { p_command: command, p_cancel: false })).toBe(false);
});
it.each([
  ['get_family_trip_lifecycle_context_v1', { p_trip_id: id(2), extra: true }],
  ['get_family_trip_lifecycle_context_v1', { p_trip_id: 'invalid' }],
  ['save_family_trip_lifecycle_v1', { p_command: { ...command, expected_revision: 0 } }],
  ['save_family_trip_lifecycle_v1', { p_command: { ...command, extra: true } }],
  ['save_family_trip_lifecycle_v1', { p_command: command, p_cancel: false }],
  ['get_family_trip_lifecycle_outcome_v1', { p_command: command, p_cancel: 'true' }],
  ['get_family_trip_lifecycle_outcome_v1', { p_command: command }],
] as const)('refuses malformed %s %#', (name, body) => expect(admit(name, body)).toBe(false));
