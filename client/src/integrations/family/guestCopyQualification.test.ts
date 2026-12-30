import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { guestCopyQualified, guestCopySelected } from './guestCopyQualification';
const state = vi.hoisted(() => ({ source: 'http://127.0.0.1:58071', native: false }));
vi.mock('./legacy/data/supabase/env', () => ({ getSupabaseUrl: () => state.source }));
vi.mock('../../native/platform', () => ({ isNativeApp: () => state.native }));
const flags = {
  VITE_FAMILY_TRIP_PEOPLE_QUALIFICATION: 'local-read-v1',
  VITE_FAMILY_GUEST_COPY_QUALIFICATION: 'local-original-v3',
  VITE_FAMILY_EXPENSE_READ_QUALIFICATION: 'local-v5',
  VITE_FAMILY_EXPENSE_COMMAND_QUALIFICATION: 'local-original-v1',
  VITE_FAMILY_EXPENSE_FX_RECOVERY_QUALIFICATION: 'local-original-v1',
  VITE_FAMILY_PLANNING_COPY_QUALIFICATION: 'local-original-v1',
  VITE_FAMILY_REMOVAL_COPY_JOURNAL_QUALIFICATION: 'local-journal-v2',
  VITE_FAMILY_REMOVAL_COPY_WORKSPACE_QUALIFICATION: 'local-workspace-v2',
};
beforeEach(() => {
  state.source = 'http://127.0.0.1:58071';
  state.native = false;
  for (const [key, value] of Object.entries(flags)) vi.stubEnv(key, value);
});
afterEach(() => vi.unstubAllEnvs());
it('requires the complete owned local web cohort', () => {
  expect(guestCopyQualified()).toBe(true);
  expect(guestCopySelected()).toBe(true);
});
it.each(Object.keys(flags))('remains closed when %s is absent', (key) => {
  vi.stubEnv(key, '');
  expect(guestCopyQualified()).toBe(false);
});
it('retains selected-but-unqualified state without implicit admission', () => {
  vi.stubEnv('VITE_FAMILY_GUEST_COPY_QUALIFICATION', 'unexpected');
  expect(guestCopySelected()).toBe(true);
  expect(guestCopyQualified()).toBe(false);
});
it.each(['https://hosted.invalid', 'http://127.0.0.1:58072', 'http://127.0.0.1:58071/'])(
  'refuses a different source %s',
  (source) => {
    state.source = source;
    expect(guestCopyQualified()).toBe(false);
  }
);
it('does not admit native controls', () => {
  state.native = true;
  expect(guestCopyQualified()).toBe(false);
});
