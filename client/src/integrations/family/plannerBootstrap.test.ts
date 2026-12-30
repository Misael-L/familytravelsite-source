import { afterEach, describe, expect, it, vi } from 'vitest';
import { installFamilyPlanner, isPlannerRequest } from './plannerBootstrap';
import type { FamilyFrontendRepository } from './repository';
import type { FamilyRequest } from './transport';

const cohort = vi.hoisted(() => ({
  handle: vi.fn(),
  install: vi.fn(),
  dispose: vi.fn(),
  release: vi.fn(),
  expense: false,
  complete: false,
  files: false,
  receipt: false,
  bundle: false,
  fx: false,
  payments: false,
  paymentControls: false,
  paymentGovernance: false,
  mode: undefined as 'write' | 'read' | 'blocked' | undefined,
  options: [] as Array<{
    bookingCreation?: boolean | 'native';
    expenseCommands?: boolean;
    receiptCommands?: boolean;
    expenseBundles?: boolean;
    expenseFx?: boolean;
    payments?: boolean;
    paymentControls?: boolean;
    paymentGovernance?: boolean;
  }>,
}));
vi.mock('./plannerCohort', () => ({
  createFamilyPlannerCohort: (_repo: unknown, options: { bookingCreation?: boolean | 'native' }) => {
    cohort.options.push(options);
    return cohort;
  },
}));
vi.mock('./expenseReadQualification', () => ({
  expenseReadQualificationEnabled: () => false,
  expenseCommandQualificationEnabled: () => cohort.expense,
  receiptRecoveryQualificationEnabled: () => false,
}));
vi.mock('./corePrimaryProfile', () => ({ primaryCoreMode: () => cohort.mode }));
vi.mock('./completePlannerQualification', () => ({ completePlannerQualificationEnabled: () => cohort.complete }));
vi.mock('./completeFilesProfile', () => ({ completeFilesProfileEnabled: () => cohort.files }));
vi.mock('./receiptRecoverySession', () => ({ receiptRecoveryQualificationEnabled: () => cohort.receipt }));
vi.mock('./expenseFxQualification', () => ({ expenseFxRecoveryQualificationEnabled: () => cohort.fx }));
vi.mock('./settlementRead', () => ({ settlementReadQualificationEnabled: () => cohort.payments }));
vi.mock('./costsPaymentControlsQualification', () => ({ costsPaymentControlsQualified: () => cohort.paymentControls }));
vi.mock('./costsPaymentGovernanceQualification', () => ({
  costsPaymentGovernanceQualified: () => cohort.paymentGovernance,
}));
vi.mock('./expenseBundleRecovery', () => ({ expenseBundleRecoveryQualificationEnabled: () => cohort.bundle }));
const repository = {} as FamilyFrontendRepository;
const request = (pathname: string): FamilyRequest => ({
  method: 'GET',
  pathname,
  query: new URLSearchParams(),
  body: undefined,
});
afterEach(() => {
  vi.resetAllMocks();
  cohort.mode = undefined;
  cohort.expense = false;
  cohort.complete = false;
  cohort.files = false;
  cohort.receipt = false;
  cohort.bundle = false;
  cohort.fx = false;
  cohort.payments = false;
  cohort.paymentControls = false;
  cohort.paymentGovernance = false;
  cohort.options.length = 0;
});

describe('ordinary Family planner composition', () => {
  it.each(['write', 'read', 'blocked', undefined] as const)(
    'only the bound primary writer selects native booking admission: %s',
    (mode) => {
      cohort.mode = mode;
      cohort.install.mockReturnValue(cohort.release);
      const binding = installFamilyPlanner(repository, vi.fn());
      expect(cohort.options[0].bookingCreation).toBe(mode === 'write' ? 'native' : false);
      binding.dispose();
    }
  );
  it('keeps auth/public/account startup outside the private planner session', async () => {
    const app = vi.fn().mockResolvedValue({ account: true });
    cohort.install.mockReturnValue(cohort.release);
    const binding = installFamilyPlanner(repository, app);
    for (const path of [
      '/auth/app-config',
      '/auth/me',
      '/auth/login',
      '/auth/mfa/verify-login',
      '/auth/logout',
      '/config',
      '/addons',
      '/plugins',
      '/settings',
      '/trips',
      '/trips/search',
      '/trips/active',
      '/trips/recovery',
      '/trips/cover-images/search',
      '/tags',
      '/categories',
      '/public/trips/demo',
      '/shared/demo',
    ]) {
      const r = request(path);
      expect(isPlannerRequest(path)).toBe(false);
      await expect(binding.handle(r)).resolves.toEqual({ account: true });
      expect(app).toHaveBeenLastCalledWith(r);
    }
    expect(cohort.handle).not.toHaveBeenCalled();
    binding.dispose();
  });
  it('sends every Trip and ancillary planner route through the owned handler', async () => {
    const app = vi.fn();
    cohort.install.mockReturnValue(cohort.release);
    cohort.handle.mockResolvedValue({ owned: true });
    const binding = installFamilyPlanner(repository, app);
    for (const path of [
      '/trips/abc',
      '/trips/abc/bundle',
      '/trips/abc/family/task-commands',
      '/day-schedule/abc',
      '/day-tints/abc',
      '/map-markers/abc',
      '/map-layers/abc',
      '/trip-warnings/abc',
      '/view-contributions/person/abc',
    ]) {
      const r = request(path);
      expect(isPlannerRequest(path)).toBe(true);
      await expect(binding.handle(r)).resolves.toEqual({ owned: true });
      expect(cohort.handle).toHaveBeenLastCalledWith(r);
    }
    expect(app).not.toHaveBeenCalled();
    binding.dispose();
  });
  it('retains the exact command, original headers and abort signal', async () => {
    cohort.install.mockReturnValue(cohort.release);
    cohort.handle.mockResolvedValue({ committed: true });
    const app = vi.fn(),
      binding = installFamilyPlanner(repository, app);
    const r = {
      ...request('/trips/abc/family/planner-editor-command'),
      method: 'POST',
      body: { operation_id: 'original', revision: 7 },
      headers: { 'x-idempotency-key': 'original' },
      signal: new AbortController().signal,
    };
    await binding.handle(r);
    expect(cohort.handle.mock.calls[0][0]).toBe(r);
    expect(app).not.toHaveBeenCalled();
    binding.dispose();
  });
  it('routes receipt-based copy and Trash listing and restore to the application', async () => {
    cohort.install.mockReturnValue(cohort.release);
    cohort.handle.mockResolvedValue({ owned: true });
    const app = vi.fn().mockResolvedValue({ trip: 'saved' });
    const binding = installFamilyPlanner(repository, app);
    const copy = {
      ...request('/trips/abc/copy'),
      method: 'POST',
      body: { operation_id: 'original', title: 'Copy' },
    };
    const restore = {
      ...request('/trips/abc/restore'),
      method: 'POST',
      body: { expected_revision: 7 },
    };

    for (const command of [copy, request('/trips/recovery'), restore]) {
      await expect(binding.handle(command)).resolves.toEqual({ trip: 'saved' });
      expect(app.mock.lastCall?.[0]).toBe(command);
    }
    const legacyCopy = { ...copy, body: { title: 'Copy' } };
    await expect(binding.handle(legacyCopy)).resolves.toEqual({ owned: true });
    expect(cohort.handle.mock.lastCall?.[0]).toBe(legacyCopy);
    expect(app).toHaveBeenCalledTimes(3);
    binding.dispose();
  });
  it('refuses all dispatch after release instead of falling back to legacy', async () => {
    cohort.install.mockReturnValue(cohort.release);
    const app = vi.fn(),
      binding = installFamilyPlanner(repository, app);
    binding.dispose();
    binding.dispose();
    expect(cohort.release).toHaveBeenCalledTimes(1);
    for (const path of ['/trips/abc', '/auth/me'])
      await expect(binding.handle(request(path))).rejects.toMatchObject({
        status: 409,
        code: 'planner_cohort_disposed',
      });
    expect(app).not.toHaveBeenCalled();
    expect(cohort.handle).not.toHaveBeenCalled();
  });
  it('disposes an uninstalled reader on exclusive-port installation failure', () => {
    const error = new Error('another planner owns the ports');
    cohort.install.mockImplementation(() => {
      throw error;
    });
    expect(() => installFamilyPlanner(repository, vi.fn())).toThrow(error);
    expect(cohort.dispose).toHaveBeenCalledTimes(1);
    expect(cohort.release).not.toHaveBeenCalled();
  });
});

it.each([false, true])(
  'ordinary startup binds expense recovery only to the explicit qualification result: %s',
  (enabled) => {
    cohort.complete = true;
    cohort.expense = enabled;
    cohort.install.mockReturnValue(cohort.release);
    const binding = installFamilyPlanner(repository, vi.fn());
    expect(cohort.options[0].expenseCommands).toBe(enabled);
    binding.dispose();
  }
);

it.each([
  { complete: false, files: false, expense: true, receipt: true, bundle: true, expected: [false, false, false] },
  { complete: false, files: true, expense: true, receipt: true, bundle: true, expected: [false, false, false] },
  { complete: true, files: false, expense: true, receipt: true, bundle: true, expected: [true, false, false] },
  { complete: true, files: true, expense: false, receipt: true, bundle: true, expected: [false, false, false] },
  { complete: true, files: true, expense: true, receipt: false, bundle: true, expected: [true, false, false] },
  { complete: true, files: true, expense: true, receipt: true, bundle: false, expected: [true, true, false] },
  { complete: true, files: true, expense: true, receipt: true, bundle: true, expected: [true, true, true] },
])('partial financial profiles preserve ordinary auth startup: %j', async (config) => {
  Object.assign(cohort, config);
  cohort.install.mockReturnValue(cohort.release);
  const app = vi.fn().mockResolvedValue({ sign_in: true }),
    binding = installFamilyPlanner(repository, app),
    options = cohort.options[0];
  expect([options.expenseCommands, options.receiptCommands, options.expenseBundles]).toEqual(config.expected);
  await expect(binding.handle(request('/auth/app-config'))).resolves.toEqual({ sign_in: true });
  expect(cohort.handle).not.toHaveBeenCalled();
  binding.dispose();
});

it('selects the FX reader and form only after every complete receipt/bundle prerequisite', () => {
  for (const key of ['complete', 'expense', 'files', 'receipt', 'bundle', 'fx'] as const) {
    for (const flag of ['complete', 'expense', 'files', 'receipt', 'bundle', 'fx'] as const) cohort[flag] = true;
    cohort[key] = false;
    cohort.install.mockReturnValue(cohort.release);
    const binding = installFamilyPlanner(repository, vi.fn());
    expect(cohort.options[cohort.options.length - 1]?.expenseFx).toBe(false);
    binding.dispose();
  }
  for (const key of ['complete', 'expense', 'files', 'receipt', 'bundle', 'fx'] as const) cohort[key] = true;
  const binding = installFamilyPlanner(repository, vi.fn());
  expect(cohort.options[cohort.options.length - 1]?.expenseFx).toBe(true);
  binding.dispose();
});

it.each([
  [false, true, true, false],
  [true, false, true, false],
  [true, true, false, false],
  [true, true, true, true],
])(
  'complete Costs read composition requires planner=%s files=%s qualification=%s',
  (complete, files, qualified, expected) => {
    cohort.complete = complete;
    cohort.files = files;
    cohort.payments = qualified;
    cohort.expense = false;
    cohort.install.mockReturnValue(cohort.release);
    const binding = installFamilyPlanner(repository, vi.fn());
    expect(cohort.options[cohort.options.length - 1]?.payments).toBe(expected);
    expect(cohort.options[cohort.options.length - 1]?.expenseCommands).toBe(false);
    binding.dispose();
  }
);

it.each([
  [false, false],
  [true, false],
  [false, true],
  [true, true],
])('startup attaches independently qualified payment authoring=%s governance=%s', (direct, governance) => {
  Object.assign(cohort, {
    complete: true,
    files: true,
    expense: true,
    payments: true,
    paymentControls: direct,
    paymentGovernance: governance,
  });
  cohort.install.mockReturnValue(cohort.release);
  const binding = installFamilyPlanner(repository, vi.fn());
  expect(cohort.options[cohort.options.length - 1]).toMatchObject({
    payments: true,
    paymentControls: direct,
    paymentGovernance: governance,
  });
  binding.dispose();
});
it.each(['complete', 'files', 'expense', 'payments'] as const)(
  'partial %s profile never attaches payment authoring or governance',
  (missing) => {
    Object.assign(cohort, {
      complete: true,
      files: true,
      expense: true,
      payments: true,
      paymentControls: true,
      paymentGovernance: true,
    });
    cohort[missing] = false;
    cohort.install.mockReturnValue(cohort.release);
    const app = vi.fn(),
      binding = installFamilyPlanner(repository, app);
    expect(cohort.options[cohort.options.length - 1]).toMatchObject({
      paymentControls: false,
      paymentGovernance: false,
    });
    binding.dispose();
  }
);
