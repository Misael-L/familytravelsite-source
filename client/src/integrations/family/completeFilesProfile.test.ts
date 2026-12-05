import { createClient } from '@supabase/supabase-js';
import { afterEach, expect, it, vi } from 'vitest';
import policy from '../../../corePrimaryProfiles.json';
import { completeFilesProfileEnabled } from './completeFilesProfile';
import { coreHttpsPlannerPackingFetch } from './coreHttpsPlannerPackingBoundary';
import * as writer from './coreHttpsWriterProfile';
import { installFamilyPlanner } from './plannerBootstrap';
import type { FamilyFrontendRepository } from './repository';
const cohort = vi.hoisted(() => ({
  install: vi.fn(),
  dispose: vi.fn(),
  release: vi.fn(),
  handle: vi.fn(),
  options: [] as Record<string, unknown>[],
}));
vi.mock('./plannerCohort', () => ({
  createFamilyPlannerCohort: (_r: unknown, o: Record<string, unknown>) => {
    cohort.options.push(o);
    return cohort;
  },
}));
const source = 'https://source.example.invalid',
  site = 'https://site.example.invalid';
const family = '11111111-1111-4111-8111-111111111111',
  trip = '22222222-2222-4222-8222-222222222222',
  file = '33333333-3333-4333-8333-333333333333';
const path = `${family}/${trip}/${file}_original.pdf`;
function configure(profile = policy.filesCandidate) {
  vi.spyOn(writer, 'coreHttpsWriterProfileEnabled').mockImplementation(
    (p, e) =>
      e.VITE_DATA_PLANE === 'supabase' &&
      e.VITE_SUPABASE_URL === source &&
      e[p.field] === p.value &&
      Object.entries(e).every(([k, v]) => !/^VITE_FAMILY_.*_QUALIFICATION$/.test(k) || !v)
  );
  vi.spyOn(writer, 'writerOriginHash').mockImplementation((origin) =>
    origin === site || origin === window.location.origin ? policy.productionSiteSha256 : 'wrong-origin'
  );
  for (const [k, v] of Object.entries({
    VITE_DATA_PLANE: 'supabase',
    VITE_SUPABASE_URL: source,
    [policy.field]: profile,
  }))
    vi.stubEnv(k, v);
  cohort.install.mockReturnValue(cohort.release);
}
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.clearAllMocks();
  cohort.options.length = 0;
});
it.each([policy.filesCandidate, policy.filesProduction])(
  'composes complete Files through normal startup only for its bound profile: %s',
  (profile) => {
    configure(profile);
    const binding = installFamilyPlanner({} as FamilyFrontendRepository, vi.fn());
    for (const k of [
      'completePlanner',
      'fileUploadRecovery',
      'fileCommands',
      'fileLifecycle',
      'nativeLifecycle',
      'bookingConversions',
      'bookingLifecycleControls',
    ])
      expect(cohort.options[0][k], k).toBe(true);
    for (const k of ['governanceOriginals', 'transportRouteOriginals', 'transportProposalUnits'])
      expect(cohort.options[0][k], k).not.toBe(true);
    binding.dispose();
    expect(cohort.release).toHaveBeenCalledOnce();
  }
);
it.each([
  policy.production,
  policy.preview,
  policy.fallback,
  policy.plannerCandidate,
  policy.plannerProduction,
  policy.bookingCandidate,
  policy.bookingProduction,
  policy.lifecycleCandidate,
  policy.lifecycleProduction,
  'unknown',
])('keeps %s on its previous Files admission', (profile) => {
  configure(profile);
  const binding = installFamilyPlanner({} as FamilyFrontendRepository, vi.fn());
  for (const k of ['fileUploadRecovery', 'fileCommands', 'fileLifecycle']) expect(cohort.options[0][k]).toBe(false);
  binding.dispose();
});
it('requires the exact source/site and rejects mixed qualification markers', () => {
  configure();
  const env = { VITE_DATA_PLANE: 'supabase', VITE_SUPABASE_URL: source, [policy.field]: policy.filesCandidate };
  expect(completeFilesProfileEnabled(env, site)).toBe(true);
  for (const change of [
    { VITE_SUPABASE_URL: 'https://other.invalid' },
    { VITE_DATA_PLANE: 'other' },
    { VITE_FAMILY_COMPLETE_PLANNER_QUALIFICATION: 'local-complete-v1' },
  ])
    expect(completeFilesProfileEnabled({ ...env, ...change }, site)).toBe(false);
  expect(completeFilesProfileEnabled(env, 'https://other.invalid')).toBe(false);
});
it('admits only the exact observed Files RPC dialects and current/cancel recovery', async () => {
  configure();
  const next = vi.fn<typeof fetch>().mockResolvedValue(new Response('{}')),
    call = coreHttpsPlannerPackingFetch(next);
  const reads = [
    'get_family_trip_files_view_v2',
    'get_family_trip_files_workspace_v1',
    'can_mutate_trip',
    'list_trip_action_outcomes',
  ];
  const contexts = [
    'get_family_trip_file_context_v1',
    'get_family_trip_file_context_v2',
    'get_family_trip_file_lifecycle_v1',
    'get_family_trip_file_recovery_v1',
  ];
  const commands = [
    'execute_family_trip_file_command_v1',
    'execute_family_trip_file_command_v2',
    'execute_family_trip_file_lifecycle_v1',
    'execute_family_trip_file_selection_v1',
    'get_family_trip_file_selection_current_v1',
  ];
  const outcomes = [
    'get_family_trip_file_command_outcome_v1',
    'get_family_trip_file_command_outcome_v2',
    'get_family_trip_file_lifecycle_outcome_v1',
    'get_family_trip_file_selection_outcome_v1',
  ];
  const send = (name: string, body: unknown) =>
    call(source + '/rest/v1/rpc/' + name, { method: 'POST', body: JSON.stringify(body) });
  for (const n of reads) await send(n, { p_trip_id: trip });
  for (const n of contexts) await send(n, { p_trip_id: trip, p_file_id: file });
  for (const n of commands) await send(n, { p_command: {} });
  for (const n of outcomes) for (const p_cancel of [true, false]) await send(n, { p_command: {}, p_cancel });
  await send('get_family_trip_files_lifecycle_view_v1', { p_trip_id: trip, p_trash: true });
  const count = next.mock.calls.length;
  for (const [n, b] of [
    [reads[0], {}],
    ['can_mutate_trip', { p_trip_id: [trip] }],
    [contexts[0], { p_trip_id: trip, p_file_id: file, extra: true }],
    [commands[0], { p_command: [] }],
    [outcomes[0], { p_command: {}, p_cancel: 'false' }],
    ['get_family_trip_files_workspace_v2', { p_trip_id: trip }],
    ['claim_storage_cleanup_jobs', {}],
    ['get_family_plan_governance_workspace_v1', { p_trip_id: trip }],
  ])
    expect(() => send(String(n), b)).toThrow();
  expect(next).toHaveBeenCalledTimes(count);
});
it('permits the installed SDK write-once upload, finalizer and short observed preview signing', async () => {
  configure();
  const next = vi
    .fn<typeof fetch>()
    .mockImplementation(
      async () =>
        new Response('{"ok":true,"data":{}}', { status: 200, headers: { 'content-type': 'application/json' } })
    );
  const sdk = createClient(source, 'synthetic-public-key', {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: coreHttpsPlannerPackingFetch(next) },
  });
  const result = await sdk.storage
    .from('trip-files')
    .upload(path, new Blob(['%PDF-synthetic'], { type: 'application/pdf' }), {
      upsert: false,
      contentType: 'application/pdf',
    });
  expect(result.error).toBeNull();
  expect(next).toHaveBeenCalledOnce();
  const finalized = await sdk.functions.invoke('finalize-private-upload', {
    body: { kind: 'trip_file', path, trip_id: trip, original_name: 'original.pdf' },
  });
  expect(finalized.error).toBeNull();
  const call = coreHttpsPlannerPackingFetch(next);
  await call(source + '/functions/v1/finalize-private-upload', {
    method: 'POST',
    body: JSON.stringify({ kind: 'trip_file', path, trip_id: trip, original_name: 'original.pdf' }),
  });
  await call(source + '/storage/v1/object/sign/trip-files/' + path, { method: 'POST', body: '{"expiresIn":120}' });
  expect(next).toHaveBeenCalledTimes(4);
});
it.each([policy.filesCandidate, policy.lifecycleProduction, policy.fallback])(
  'refuses overwrite, deletion, unrelated finalization and malformed Files SDK writes under %s',
  (profile) => {
    configure(profile);
    const next = vi.fn<typeof fetch>(),
      call = coreHttpsPlannerPackingFetch(next);
    for (const [pathname, method, body] of [
      ['/storage/v1/object/trip-files/' + path, 'PUT', 'bad'],
      ['/storage/v1/object/trip-files', 'DELETE', '{}'],
      ['/rest/v1/trip_files', 'POST', '{}'],
      [
        '/functions/v1/finalize-private-upload',
        'POST',
        JSON.stringify({ kind: 'person_avatar', path, trip_id: trip, original_name: 'a' }),
      ],
      [
        '/functions/v1/finalize-private-upload',
        'POST',
        JSON.stringify({ kind: 'trip_file', path, trip_id: family, original_name: 'a' }),
      ],
      ['/storage/v1/object/sign/trip-files/' + path, 'POST', '{"expiresIn":999999}'],
      ['/storage/v1/object/trip-files/' + path, 'POST', 'arbitrary body'],
    ])
      expect(() => call(source + pathname, { method, body })).toThrow();
    const body = new FormData();
    body.append('cacheControl', '3600');
    body.append('', new Blob(['x'], { type: 'application/pdf' }));
    expect(() =>
      call(source + '/storage/v1/object/trip-files/' + path, { method: 'POST', body, headers: { 'x-upsert': 'true' } })
    ).toThrow();
    expect(next).not.toHaveBeenCalled();
  }
);
