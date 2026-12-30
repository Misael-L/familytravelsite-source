import { tripLifecycleCommandsQualified, tripLifecycleControlsSelected } from './tripLifecycleQualification';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { allowsCompleteCostsRpc } from './costsSdkBoundary';
import { tripLifecycleExportQualified } from './tripLifecycleExportQualification';
const s = vi.hoisted(() => ({ profile: true, native: false }));
vi.mock('./completeCostsProfile', () => ({
  completeCostsProfileEnabled: () => s.profile,
  costsQualificationEnabled: () => s.profile,
}));
vi.mock('../../native/platform', () => ({ isNativeApp: () => s.native }));
const name = 'request_family_trip_lifecycle_export_v1',
  family = 'fe308000-0000-4000-8000-000000000001';
beforeEach(() => {
  s.profile = true;
  s.native = false;
  vi.stubEnv('VITE_FAMILY_TRIP_LIFECYCLE_EXPORT_QUALIFICATION', '');
});
afterEach(() => vi.unstubAllEnvs());
it('keeps the existing qualified production profile from implicitly enabling export18', () => {
  expect(tripLifecycleExportQualified()).toBe(false);
  expect(allowsCompleteCostsRpc(name, JSON.stringify({ p_family_id: family }))).toBe(false);
});
it('admits only the explicitly qualified fixed request', () => {
  vi.stubEnv('VITE_FAMILY_TRIP_LIFECYCLE_EXPORT_QUALIFICATION', 'local-preserve-v18');
  expect(tripLifecycleExportQualified()).toBe(true);
  expect(allowsCompleteCostsRpc(name, JSON.stringify({ p_family_id: family }))).toBe(true);
});
it.each([{ p_family_id: null }, { p_family_id: 'foreign' }, { p_family_id: family, p_command: {} }, {}])(
  'refuses malformed request values',
  (body) => {
    vi.stubEnv('VITE_FAMILY_TRIP_LIFECYCLE_EXPORT_QUALIFICATION', 'local-preserve-v18');
    expect(allowsCompleteCostsRpc(name, JSON.stringify(body))).toBe(false);
  }
);
it.each(['profile', 'native'] as const)('refuses unsupported %s even with the opt-in', (mode) => {
  vi.stubEnv('VITE_FAMILY_TRIP_LIFECYCLE_EXPORT_QUALIFICATION', 'local-preserve-v18');
  if (mode === 'profile') s.profile = false;
  else s.native = true;
  expect(tripLifecycleExportQualified()).toBe(false);
  expect(allowsCompleteCostsRpc(name, JSON.stringify({ p_family_id: family }))).toBe(false);
});

it('retains selected recovery controls when the export prerequisite is closed',()=>{
 vi.stubEnv('VITE_FAMILY_TRIP_LIFECYCLE_QUALIFICATION','local-original-v1');
 expect(tripLifecycleControlsSelected()).toBe(true);expect(tripLifecycleCommandsQualified()).toBe(false);
});
it('keeps a malformed selected cohort from falling back to predecessor controls',()=>{
 vi.stubEnv('VITE_FAMILY_TRIP_LIFECYCLE_QUALIFICATION','unreviewed');
 expect(tripLifecycleControlsSelected()).toBe(true);expect(tripLifecycleCommandsQualified()).toBe(false);
 s.native=true;expect(tripLifecycleControlsSelected()).toBe(false);
});
