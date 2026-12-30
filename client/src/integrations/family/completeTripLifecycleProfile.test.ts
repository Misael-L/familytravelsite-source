import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import policy from '../../../corePrimaryProfiles.json';
import { bookingLifecycleProfileEnabled } from './bookingLifecycleProfile';
import { completeBookingProfileEnabled } from './completeBookingProfile';
import { completeCostsProfileEnabled } from './completeCostsProfile';
import { completeFilesProfileEnabled } from './completeFilesProfile';
import { completePlannerProfileEnabled } from './completePlannerProfile';
import { completeTripLifecycleProfileEnabled } from './completeTripLifecycleProfile';
import { allowsCompleteCostsRpc } from './costsSdkBoundary';
import { tripLifecycleExportQualified } from './tripLifecycleExportQualification';
import { tripLifecycleCommandsQualified, tripLifecycleControlsSelected } from './tripLifecycleQualification';
const platform = vi.hoisted(() => ({ native: false }));
vi.mock('../../native/platform', () => ({ isNativeApp: () => platform.native }));
vi.mock('../../../corePrimaryProfiles.json', async (original) => {
  const { default: actual } = await original<{ default: Record<string, string> }>();
  return {
    default: {
      ...actual,
      originSha256: 'a1540b191966ecfda795d4b45fb8b14bb01b2129ca977afdc8062d365b07c4ad',
      previewSiteSha256: '981b6ce1fae9c1e3cc462f8c90a080651f4368f050473bbf4256685d63329fde',
      productionSiteSha256: 'b9c77cb813ca8d1ea1fa06a1fdfa3c55e1dee40349089d413bb0c0a1572988d6',
    },
  };
});

const source = ['https://costs-profile-fixture', '.supabase', '.co'].join('');
const id = (n: number) => `fc308000-0000-4000-8000-${String(n).padStart(12, '0')}`;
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
describe.each([
  [policy.tripLifecycleCandidate, 'https://costs-profile.example.invalid', 'https://costs-production.example.invalid'],
  [policy.tripLifecycleProduction, 'https://costs-production.example.invalid', 'https://costs-profile.example.invalid'],
])('%s', (profile, site, otherSite) => {
  const base = { VITE_DATA_PLANE: 'supabase', VITE_SUPABASE_URL: source, [policy.field]: profile };
  const configure = (extra: Record<string, string> = {}, origin = site) => {
    for (const [k, v] of Object.entries({ ...base, ...extra })) vi.stubEnv(k, v);
    vi.stubGlobal('location', { origin });
  };
  beforeEach(() => {
    platform.native = false;
    configure();
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });
  it('coordinates lifecycle/export18 without local qualifications and inherits existing complete flows', () => {
    expect(completeTripLifecycleProfileEnabled()).toBe(true);
    expect(tripLifecycleControlsSelected()).toBe(true);
    expect(tripLifecycleCommandsQualified()).toBe(true);
    expect(tripLifecycleExportQualified()).toBe(true);
    for (const gate of [
      completeCostsProfileEnabled,
      completeFilesProfileEnabled,
      completePlannerProfileEnabled,
      completeBookingProfileEnabled,
      bookingLifecycleProfileEnabled,
    ])
      expect(gate()).toBe(true);
    expect(allowsCompleteCostsRpc('save_family_trip_lifecycle_v1', JSON.stringify({ p_command: command }))).toBe(true);
    expect(allowsCompleteCostsRpc('get_family_trip_lifecycle_context_v1', JSON.stringify({ p_trip_id: id(2) }))).toBe(
      true
    );
    expect(
      allowsCompleteCostsRpc(
        'get_family_trip_lifecycle_outcome_v1',
        JSON.stringify({ p_command: command, p_cancel: false })
      )
    ).toBe(true);
    expect(
      allowsCompleteCostsRpc('request_family_trip_lifecycle_export_v1', JSON.stringify({ p_family_id: id(3) }))
    ).toBe(true);
  });
  it.each([
    { VITE_SUPABASE_URL: 'http://127.0.0.1:58071' },
    { VITE_SUPABASE_URL: source.replace('costs-profile-fixture', 'other-profile-fixture') },
    { VITE_DATA_PLANE: 'nest' },
    { VITE_FAMILY_LOCAL_APP_PROFILE: 'expense-fx-v1' },
    { VITE_FAMILY_TRIP_LIFECYCLE_QUALIFICATION: 'local-original-v1' },
    { VITE_FAMILY_TRIP_LIFECYCLE_EXPORT_QUALIFICATION: 'local-preserve-v18' },
  ])('refuses mixed or changed configuration %j', (extra) => {
    configure(extra);
    expect(completeTripLifecycleProfileEnabled()).toBe(false);
    expect(tripLifecycleCommandsQualified()).toBe(false);
    expect(tripLifecycleExportQualified()).toBe(false);
    expect(tripLifecycleControlsSelected()).toBe(true);
    expect(allowsCompleteCostsRpc('save_family_trip_lifecycle_v1', JSON.stringify({ p_command: command }))).toBe(false);
  });
  it('rejects the other site, insecure site and native app', () => {
    configure({}, otherSite);
    expect(completeTripLifecycleProfileEnabled()).toBe(false);
    configure({}, site.replace('https:', 'http:'));
    expect(completeTripLifecycleProfileEnabled()).toBe(false);
    configure();
    platform.native = true;
    expect(completeTripLifecycleProfileEnabled()).toBe(false);
    expect(tripLifecycleCommandsQualified()).toBe(false);
    expect(tripLifecycleControlsSelected()).toBe(false);
  });
  it('keeps the prior Costs release from enabling new lifecycle/export admission', () => {
    configure({
      [policy.field]: profile === policy.tripLifecycleCandidate ? policy.costsCandidate : policy.costsProduction,
    });
    expect(completeCostsProfileEnabled()).toBe(true);
    expect(tripLifecycleCommandsQualified()).toBe(false);
    expect(tripLifecycleExportQualified()).toBe(false);
    expect(allowsCompleteCostsRpc('save_family_trip_lifecycle_v1', JSON.stringify({ p_command: command }))).toBe(false);
  });
});
