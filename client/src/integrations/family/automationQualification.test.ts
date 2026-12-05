import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { familyImportFixture, importTrip } from '../../../tests/helpers/familyImport';
import { createFamilyApplicationHandler } from './applicationHandler';
import * as jobs from './bookingImportJobs';
import { assertFamilyImportMode } from './bookingImportJobs';
import type { FamilyRequest } from './transport';
let f: Awaited<ReturnType<typeof familyImportFixture>>;
const request = (pathname: string, method = 'GET', body?: unknown): FamilyRequest => ({
  pathname,
  method,
  body,
  query: new URLSearchParams(),
});
beforeEach(async () => {
  f = await familyImportFixture();
});
afterEach(async () => {
  await f.close();
  vi.restoreAllMocks();
});
it.each([
  ['/health/features', { bookingImport: false, aiParsing: false }],
  ['/plugins', { plugins: [] }],
  ['/llm/capabilities', { images: false }],
  ['/place-details/' + importTrip, { providers: [] }],
  ['/trip-warnings/' + importTrip, { warnings: [] }],
])('Family discovery %s does not advertise an unconfigured provider', async (path, wanted) => {
  const handle = createFamilyApplicationHandler(f.repo);
  expect(await handle(request(path as string))).toEqual(wanted);
});
it.each(['/transit/plan', '/transit/geocode', '/plugins/unknown/api', '/llm/chat'])(
  'unconfigured %s does not dispatch to a provider or parser',
  async (path) => {
    const start = vi.spyOn(jobs, 'startFamilyImport').mockRejectedValue(new Error('Parser must not start'));
    await expect(createFamilyApplicationHandler(f.repo)(request(path))).rejects.toMatchObject({
      status: 501,
      code: 'adapter_not_connected',
    });
    expect(start).not.toHaveBeenCalled();
  }
);
it.each(['force-ai', 'fallback-on-empty'])(
  'requested %s refuses before retaining documents or allocating a parse job',
  async (mode) => {
    const start = vi.spyOn(jobs, 'startFamilyImport').mockRejectedValue(new Error('Parser must not start')),
      body = new FormData();
    body.append('mode', mode);
    await expect(
      createFamilyApplicationHandler(f.repo)(
        request(`/trips/${importTrip}/reservations/import/booking/async`, 'POST', body)
      )
    ).rejects.toMatchObject({ status: 422, code: 'family_action_unavailable' });
    expect(start).not.toHaveBeenCalled();
  }
);
it.each(['invented', 'auto', 'force-ai ', 'NO-AI'])(
  'unknown extraction mode %s is refused before a parse job is created',
  async (mode) => {
    const start = vi.spyOn(jobs, 'startFamilyImport').mockRejectedValue(new Error('Parser must not start')),
      body = new FormData();
    body.append('mode', mode);
    await expect(
      createFamilyApplicationHandler(f.repo)(
        request(`/trips/${importTrip}/reservations/import/booking/async`, 'POST', body)
      )
    ).rejects.toMatchObject({ status: 422, code: 'invalid_import_mode' });
    expect(start).not.toHaveBeenCalled();
  }
);
it('ambiguous extraction modes are refused instead of selecting the first one', () => {
  const body = new FormData();
  body.append('mode', 'no-ai');
  body.append('mode', 'force-ai');
  expect(() => assertFamilyImportMode(body)).toThrow('one supported');
});
it.each([null, 'no-ai'])(
  'the explicit local-parser route accepts %s without widening native admission',
  async (mode) => {
    const start = vi.spyOn(jobs, 'startFamilyImport').mockResolvedValue({ jobId: 'family-local-controlled' }),
      body = new FormData();
    if (mode !== null) body.append('mode', mode);
    expect(
      await createFamilyApplicationHandler(f.repo)(
        request(`/trips/${importTrip}/reservations/import/booking/async`, 'POST', body)
      )
    ).toEqual({ jobId: 'family-local-controlled' });
    expect(start).toHaveBeenCalledWith(expect.anything(), importTrip, []);
    expect(await createFamilyApplicationHandler(f.repo)(request('/health/features'))).toEqual({
      bookingImport: false,
      aiParsing: false,
    });
  }
);
