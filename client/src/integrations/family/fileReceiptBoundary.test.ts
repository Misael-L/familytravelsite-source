import { beforeEach, expect, it, vi } from 'vitest';
import { allowsCompleteFilesRpc } from './fileSdkBoundary';
const state = vi.hoisted(() => ({ qualified: true }));
vi.mock('./expenseReadQualification', async (original) => ({
  ...(await original<typeof import('./expenseReadQualification')>()),
  receiptRecoveryQualificationEnabled: () => state.qualified,
}));
vi.mock('./completeFilesProfile', () => ({ completeFilesProfileEnabled: () => false }));
const trip = '11111111-1111-4111-8111-111111111111',
  file = '22222222-2222-4222-8222-222222222222';
const name = 'get_family_trip_file_retention_v1',
  args = () => ({ p_trip_id: trip, p_file_id: file });
beforeEach(() => {
  state.qualified = true;
});
it('admits only the exact qualified two-identity retention read', () => {
  expect(allowsCompleteFilesRpc(name, JSON.stringify(args()))).toBe(true);
});
it('keeps the new route refused when local receipt qualification ends', () => {
  state.qualified = false;
  expect(allowsCompleteFilesRpc(name, JSON.stringify(args()))).toBe(false);
});
it.each(['actor', 'missing', 'extra', 'numeric', 'malformed', 'array'])('refuses %s argument dialects', (kind) => {
  const p: Record<string, unknown> = args();
  if (kind === 'actor') p.p_user_id = trip;
  if (kind === 'missing') delete p.p_file_id;
  if (kind === 'extra') p.cancel = false;
  if (kind === 'numeric') p.p_file_id = 1;
  if (kind === 'malformed') p.p_trip_id = 'other';
  expect(allowsCompleteFilesRpc(name, JSON.stringify(kind === 'array' ? [p] : p))).toBe(false);
});
it('does not admit unrelated commands or broader Files access', () => {
  expect(
    allowsCompleteFilesRpc('execute_family_trip_file_selection_v1', JSON.stringify({ p_command: {} }))
  ).toBeUndefined();
  expect(
    allowsCompleteFilesRpc('get_family_trip_files_workspace_v1', JSON.stringify({ p_trip_id: trip }))
  ).toBeUndefined();
});
