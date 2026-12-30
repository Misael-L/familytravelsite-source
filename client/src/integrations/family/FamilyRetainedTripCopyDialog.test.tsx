import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '../../../tests/helpers/render';
import { FamilyRetainedTripCopyDialog } from './FamilyRetainedTripCopyDialog';
import { guestAwareCopyDialogPort } from './retainedCopyDialogPort';
const gate = vi.hoisted(() => ({ source: 'http://127.0.0.1:58071', native: false }));
vi.mock('../../native/platform', () => ({ isNativeApp: () => gate.native }));
vi.mock('./legacy/data/supabase/env', () => ({ getSupabaseUrl: () => gate.source }));
vi.mock('./FamilyTripFxCopyDialog', () => ({ FamilyTripFxCopyDialog: () => <p>Existing retained copy</p> }));
vi.mock('./FamilyTripPlanningCopyDialog', () => ({
  FamilyTripPlanningCopyDialog: ({ port }: { port?: unknown }) => (
    <button
      onClick={(e) => {
        e.currentTarget.textContent = 'Planning request refused';
      }}
    >
      {port === guestAwareCopyDialogPort
        ? 'Guest retained copy'
        : port
          ? 'Removal retained copy'
          : 'Planning retained copy'}
    </button>
  ),
}));
const show = () =>
  render(<FamilyRetainedTripCopyDialog tripId={1} tripTitle="Trip" onClose={() => {}} onCopied={() => {}} />);
beforeEach(() => {
  gate.source = 'http://127.0.0.1:58071';
  gate.native = false;
  vi.stubEnv('VITE_FAMILY_EXPENSE_READ_QUALIFICATION', 'local-v5');
  vi.stubEnv('VITE_FAMILY_EXPENSE_COMMAND_QUALIFICATION', 'local-original-v1');
  vi.stubEnv('VITE_FAMILY_EXPENSE_FX_RECOVERY_QUALIFICATION', 'local-original-v1');
  vi.stubEnv('VITE_FAMILY_PLANNING_COPY_QUALIFICATION', 'local-original-v1');
});
afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
});
it.each(['', 'unexpected'])('keeps the existing route for an unqualified planning flag %s', (v) => {
  vi.stubEnv('VITE_FAMILY_PLANNING_COPY_QUALIFICATION', v);
  show();
  expect(screen.getByText('Existing retained copy')).toBeInTheDocument();
});
it.each([
  'VITE_FAMILY_EXPENSE_READ_QUALIFICATION',
  'VITE_FAMILY_EXPENSE_COMMAND_QUALIFICATION',
  'VITE_FAMILY_EXPENSE_FX_RECOVERY_QUALIFICATION',
])('requires the existing qualification %s', (v) => {
  vi.stubEnv(v, '');
  show();
  expect(screen.getByText('Existing retained copy')).toBeInTheDocument();
});
it('does not enable planning copy against a hosted source', () => {
  gate.source = 'https://example.invalid';
  show();
  expect(screen.getByText('Existing retained copy')).toBeInTheDocument();
});
it('selects the qualified route without falling back on a refused request', () => {
  show();
  fireEvent.click(screen.getByRole('button', { name: 'Planning retained copy' }));
  expect(screen.getByRole('button', { name: 'Planning request refused' })).toBeInTheDocument();
  expect(screen.queryByText('Existing retained copy')).not.toBeInTheDocument();
});

it('selects removal-aware copying only for the complete newer qualification', () => {
  vi.stubEnv('VITE_FAMILY_REMOVAL_COPY_JOURNAL_QUALIFICATION', 'local-journal-v2');
  vi.stubEnv('VITE_FAMILY_REMOVAL_COPY_WORKSPACE_QUALIFICATION', 'local-workspace-v2');
  show();
  expect(screen.getByText('Removal retained copy')).toBeInTheDocument();
});
it.each(['VITE_FAMILY_REMOVAL_COPY_JOURNAL_QUALIFICATION', 'VITE_FAMILY_REMOVAL_COPY_WORKSPACE_QUALIFICATION'])(
  'does not widen old profiles without %s',
  (key) => {
    vi.stubEnv('VITE_FAMILY_REMOVAL_COPY_JOURNAL_QUALIFICATION', 'local-journal-v2');
    vi.stubEnv('VITE_FAMILY_REMOVAL_COPY_WORKSPACE_QUALIFICATION', 'local-workspace-v2');
    vi.stubEnv(key, 'unexpected');
    show();
    expect(screen.getByText('Planning retained copy')).toBeInTheDocument();
  }
);

it('keeps the existing native route even when all newer local flags are present', () => {
  gate.native = true;
  vi.stubEnv('VITE_FAMILY_REMOVAL_COPY_JOURNAL_QUALIFICATION', 'local-journal-v2');
  vi.stubEnv('VITE_FAMILY_REMOVAL_COPY_WORKSPACE_QUALIFICATION', 'local-workspace-v2');
  show();
  expect(screen.getByText('Existing retained copy')).toBeInTheDocument();
});

const enableGuests = () => {
  vi.stubEnv('VITE_FAMILY_TRIP_PEOPLE_QUALIFICATION', 'local-read-v1');
  vi.stubEnv('VITE_FAMILY_GUEST_COPY_QUALIFICATION', 'local-original-v3');
  vi.stubEnv('VITE_FAMILY_REMOVAL_COPY_JOURNAL_QUALIFICATION', 'local-journal-v2');
  vi.stubEnv('VITE_FAMILY_REMOVAL_COPY_WORKSPACE_QUALIFICATION', 'local-workspace-v2');
};
it('selects guest-aware copying only with truthful complete local admission', () => {
  enableGuests();
  show();
  expect(screen.getByText('Guest retained copy')).toBeInTheDocument();
  expect(guestAwareCopyDialogPort.enabled()).toBe(true);
});
it.each([
  'VITE_FAMILY_GUEST_COPY_QUALIFICATION',
  'VITE_FAMILY_TRIP_PEOPLE_QUALIFICATION',
  'VITE_FAMILY_REMOVAL_COPY_WORKSPACE_QUALIFICATION',
])('selected V3 with invalid %s never falls back to an older writer', (flag) => {
  enableGuests();
  vi.stubEnv(flag, 'unexpected');
  show();
  expect(screen.getByText('Guest retained copy')).toBeInTheDocument();
  expect(guestAwareCopyDialogPort.enabled()).toBe(false);
  expect(screen.queryByText('Removal retained copy')).not.toBeInTheDocument();
});
it('selected V3 remains closed for a hosted source', () => {
  enableGuests();
  gate.source = 'https://example.invalid';
  show();
  expect(screen.getByText('Guest retained copy')).toBeInTheDocument();
  expect(guestAwareCopyDialogPort.enabled()).toBe(false);
});
it('V3 does not widen the native route', () => {
  enableGuests();
  gate.native = true;
  show();
  expect(screen.getByText('Existing retained copy')).toBeInTheDocument();
});
