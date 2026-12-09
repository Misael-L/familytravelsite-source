import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import policy from '../../../corePrimaryProfiles.json';
import {
  completeCostsProfileEnabled,
  completeCostsSourceEnabled,
  costsQualificationEnabled,
  costsUploadSourceMatches,
} from './completeCostsProfile';
import { completeFilesProfileEnabled } from './completeFilesProfile';
import { completePlannerProfileEnabled } from './completePlannerProfile';
import { coreHttpsPlannerPackingFetch } from './coreHttpsPlannerPackingBoundary';
import { costsExpenseDeletionQualified } from './costsExpenseDeletionQualification';
import { costsExpenseEditingQualified } from './costsExpenseEditingQualification';
import { costsPaymentControlsQualified } from './costsPaymentControlsQualification';
import { costsPaymentGovernanceQualified } from './costsPaymentGovernanceQualification';
import { costsPlanningRemovalQualified } from './costsPlanningRemovalQualification';
import { costsReadControlsQualified } from './costsReadControlsQualification';
import { allowsCompleteCostsPost, allowsCompleteCostsRpc } from './costsSdkBoundary';
import { expenseBundleRecoveryQualificationEnabled } from './expenseBundleRecovery';
import { expenseFxAuthorQualificationEnabled } from './expenseFxAuthorQualification';
import { expenseFxRecoveryQualificationEnabled } from './expenseFxQualification';
import { expensePlanningDeleteQualificationEnabled } from './expensePlanningDeleteRecovery';
import { expensePlanningDeleteWorkspaceQualified } from './expensePlanningDeleteWorkspaceOwner';
import { expensePlanningQualificationEnabled } from './expensePlanningQualification';
import {
  expenseCommandQualificationEnabled,
  expenseReadQualificationEnabled,
  receiptRecoveryQualificationEnabled,
} from './expenseReadQualification';
import {
  familyBookingLifecycleExportRequestEnabled,
  familyRemovalCopyCancellationExportRequestEnabled,
  familyRemovalCopyExportRequestEnabled,
  familyRemovalExportRequestEnabled,
} from './familyRemovalExport';
import { localFinancialAppProfileEnabled } from './localFinancialAppProfile';
import { paymentRecoveryQualificationEnabled, paymentRetryQualificationEnabled } from './paymentQualification';
import { planningCopyQualificationEnabled } from './planningCopyQualification';
import { planningGovernanceQualificationEnabled } from './planningGovernanceQualification';
import { removalCopyQualificationEnabled } from './removalCopyRecovery';
import { removalCopyWorkspaceQualified } from './removalCopyWorkspaceQualification';
import { settlementReadQualificationEnabled } from './settlementRead';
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
const functions = {
  expenseReadQualificationEnabled,
  expenseCommandQualificationEnabled,
  receiptRecoveryQualificationEnabled,
  expenseFxRecoveryQualificationEnabled,
  expenseFxAuthorQualificationEnabled,
  expenseBundleRecoveryQualificationEnabled,
  paymentRecoveryQualificationEnabled,
  paymentRetryQualificationEnabled,
  settlementReadQualificationEnabled,
  costsReadControlsQualified,
  costsPaymentControlsQualified,
  costsPaymentGovernanceQualified,
  costsExpenseEditingQualified,
  costsExpenseDeletionQualified,
  expensePlanningQualificationEnabled,
  planningGovernanceQualificationEnabled,
  planningCopyQualificationEnabled,
  expensePlanningDeleteQualificationEnabled,
  expensePlanningDeleteWorkspaceQualified,
  costsPlanningRemovalQualified,
  removalCopyQualificationEnabled,
  removalCopyWorkspaceQualified,
  familyBookingLifecycleExportRequestEnabled,
  familyRemovalCopyCancellationExportRequestEnabled,
};
describe.each([
  {
    profile: policy.costsCandidate,
    site: 'https://costs-profile.example.invalid',
    otherSite: 'https://costs-production.example.invalid',
  },
  {
    profile: policy.costsProduction,
    site: 'https://costs-production.example.invalid',
    otherSite: 'https://costs-profile.example.invalid',
  },
])('$profile', ({ profile, site, otherSite }) => {
  const env = { VITE_DATA_PLANE: 'supabase', VITE_SUPABASE_URL: source, [policy.field]: profile };
  function configure(values: Record<string, unknown> = env, origin = site) {
    for (const [name, value] of Object.entries(values)) vi.stubEnv(name, value as string);
    vi.stubGlobal('location', { origin });
  }
  beforeEach(() => {
    platform.native = false;
    configure();
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });
  it('selects one source/site-bound web cohort and inherits the existing planner, booking and Files path', () => {
    expect(completeCostsProfileEnabled(env, site)).toBe(true);
    expect(completePlannerProfileEnabled(env, site)).toBe(true);
    expect(completeFilesProfileEnabled(env, site)).toBe(true);
    expect(localFinancialAppProfileEnabled(env, site)).toBe(false);
    for (const [name, gate] of Object.entries(functions)) expect(gate(), name).toBe(true);
    expect(familyRemovalExportRequestEnabled()).toBe(false);
    expect(familyRemovalCopyExportRequestEnabled()).toBe(false);
  });
  it.each(Object.entries(functions))('keeps native financial admission closed: %s', (_name, gate) => {
    platform.native = true;
    expect(gate()).toBe(false);
    expect(completeCostsProfileEnabled(env, site)).toBe(false);
  });
  it.each([
    policy.production,
    policy.preview,
    policy.fallback,
    policy.mexicoPreview,
    policy.plannerCandidate,
    policy.plannerProduction,
    policy.bookingCandidate,
    policy.bookingProduction,
    policy.lifecycleCandidate,
    policy.lifecycleProduction,
    policy.filesCandidate,
    policy.filesProduction,
    '',
    'primary-complete-costs-production-v2',
  ])('does not open financial controls in an existing or unqualified profile: %s', (profile) => {
    vi.stubEnv(policy.field, profile);
    for (const [name, gate] of Object.entries(functions)) expect(gate(), name).toBe(false);
  });
  it.each([
    { VITE_DATA_PLANE: 'node' },
    { VITE_SUPABASE_URL: '' },
    { VITE_SUPABASE_URL: source + '/' },
    { VITE_SUPABASE_URL: source + '?x=1' },
    { VITE_SUPABASE_URL: 'http://127.0.0.1:58071' },
    { VITE_FAMILY_LOCAL_APP_PROFILE: 'costs303-history-v1' },
    { VITE_FAMILY_RANDOM_QUALIFICATION: 'local-v1' },
    { VITE_FAMILY_EXPENSE_FX_RECOVERY_QUALIFICATION: 'local-original-v1' },
  ])('rejects a changed backend or mixed local qualifications: %j', (change) => {
    configure({ ...env, ...change });
    expect(completeCostsProfileEnabled({ ...env, ...change }, site)).toBe(false);
    for (const [name, gate] of Object.entries(functions)) expect(gate(), name).toBe(false);
  });
  it.each(['http://costs-profile.example.invalid', 'https://other.example.invalid', site + ':444', site + '/path'])(
    'rejects another website origin: %s',
    (origin) => {
      configure(env, origin);
      for (const [name, gate] of Object.entries(functions)) expect(gate(), name).toBe(false);
    }
  );
  it('binds uploads to the current hosted source without accepting retained loopback work', () => {
    expect(completeCostsSourceEnabled(source, env, site)).toBe(true);
    expect(costsUploadSourceMatches(source, env, site)).toBe(true);
    for (const other of ['http://127.0.0.1:58071', source + '/', 'https://other.example.invalid', undefined]) {
      expect(completeCostsSourceEnabled(other, env, site)).toBe(false);
      expect(costsUploadSourceMatches(other, env, site)).toBe(false);
    }
    expect(costsUploadSourceMatches('http://127.0.0.1:58071', {}, 'http://127.0.0.1:45678')).toBe(true);
  });

  it('refuses a full local flag set mixed into the HTTPS candidate, including native', async () => {
    const { default: local } = await import('./localCostsApp303HistoryProfile.json');
    configure({
      ...env,
      VITE_SUPABASE_URL: local.api,
      VITE_FAMILY_LOCAL_APP_PROFILE: local.profile,
      ...local.qualifications,
    });
    for (const [name, gate] of Object.entries(functions)) expect(gate(), name).toBe(false);
    platform.native = true;
    for (const [name, gate] of Object.entries(functions)) expect(gate(), name).toBe(false);
  });

  it.each([
    'authorize_family_export_download',
    'get_family_settlement_snapshot_v1',
    'get_family_expense_fx_context_v1',
    'save_family_expense_fx_command_v1',
    'get_family_expense_fx_author_command_v1',
    'save_family_planning_governance_v1',
    'copy_family_trip_with_removal_history_v2',
    'get_family_trip_removal_copy_outcome_v3',
    'list_family_export_jobs',
    'request_family_removal_copy_cancellation_export_v2',
    'request_family_booking_lifecycle_export_v1',
  ])('admits reviewed %s through the real fetch fence only in the exact cohort', async (name) => {
    configure(env);
    const next = vi.fn().mockResolvedValue(new Response('{}'));
    const send = coreHttpsPlannerPackingFetch(next),
      body = JSON.stringify({ p_trip_id: '00000000-0000-4000-8000-000000000001' });
    await send(source + '/rest/v1/rpc/' + name, { method: 'POST', body });
    expect(next).toHaveBeenCalledTimes(1);
    configure({ ...env, [policy.field]: policy.filesProduction });
    expect(allowsCompleteCostsRpc(name, body)).toBeUndefined();
  });
  it('refuses legacy export requests, malformed bodies, source variations and the browser dispatcher', async () => {
    configure(env);
    for (const name of [
      'request_family_export',
      'request_family_removal_copy_export_v2',
      'request_family_expense_removal_export_v2',
      'request_family_fx_export_v1',
      'unreviewed_costs_rpc',
    ])
      expect(allowsCompleteCostsRpc(name, '{}')).toBeUndefined();
    for (const body of [undefined, 'no', '[]', '{"unexpected":1}'])
      expect(allowsCompleteCostsRpc('get_family_settlement_snapshot_v1', body)).toBe(false);
    const next = vi.fn(),
      send = coreHttpsPlannerPackingFetch(next);
    for (const suffix of [
      '/rest/v1/rpc/request_family_export',
      '/rest/v1/rpc/get_family_settlement_snapshot_v1?x=1',
      '/functions/v1/dispatch-family-exports',
    ])
      expect(() => send(source + suffix, { method: 'POST', body: '{}' })).toThrow();
    expect(next).not.toHaveBeenCalled();
    const url = new URL(source + '/functions/v1/get-family-export-download'),
      body = JSON.stringify({
        family_id: '00000000-0000-4000-8000-000000000001',
        job_id: '00000000-0000-4000-8000-000000000002',
      });
    expect(allowsCompleteCostsPost(url, body)).toBe(true);
    url.search = '?x=1';
    expect(allowsCompleteCostsPost(url, body)).toBe(false);
  });

  it('keeps the production and preview website origins separate', () => {
    const other = profile === policy.costsCandidate ? policy.costsProduction : policy.costsCandidate;
    configure({ ...env, [policy.field]: other });
    expect(completeCostsProfileEnabled({ ...env, [policy.field]: other }, site)).toBe(false);
    for (const [name, gate] of Object.entries(functions)) expect(gate(), name).toBe(false);
    configure(env, otherSite);
    for (const [name, gate] of Object.entries(functions)) expect(gate(), name).toBe(false);
  });
  it('never falls back to a local qualification for invalid web-profile settings', () => {
    const local = vi.fn(() => true);
    expect(costsQualificationEnabled(local)).toBe(true);
    configure({ ...env, VITE_SUPABASE_URL: source + '/' });
    expect(costsQualificationEnabled(local)).toBe(false);
    expect(costsUploadSourceMatches('http://127.0.0.1:58071', { ...env, VITE_SUPABASE_URL: source + '/' }, site)).toBe(
      false
    );
    expect(local).not.toHaveBeenCalled();
  });
});
