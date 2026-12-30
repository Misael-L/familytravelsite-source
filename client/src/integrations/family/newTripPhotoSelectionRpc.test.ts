import { withFamilyOperationContext } from '@family/backend/supabase/operationContext';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { importOwner } from '../../../tests/helpers/familyImportIdentity';
import { newTripPhoto } from '../../../tests/helpers/newTripPhoto';
import { metadataId as id } from '../../../tests/helpers/tripMetadataCommand';
import { createNewTripPhotoSelectionPort } from './newTripPhotoSelectionRpc';
import { allowsNewTripPhotoSelection } from './newTripPhotoSelectionSdkBoundary';
const s = vi.hoisted(() => ({
  source: 'http://127.0.0.1:58071',
  photos: true,
  commands: true,
  offline: false,
  auth: vi.fn(),
  rpc: vi.fn(),
  invoke: vi.fn(),
  client: {} as { rpc: unknown; functions: { invoke: unknown } },
}));
vi.mock('./legacy/data/supabase/env', () => ({ getSupabaseUrl: () => s.source }));
vi.mock('./legacy/data/supabase/client', () => ({ getSupabaseBrowserClient: () => s.client }));
vi.mock('@family/backend/supabase/stayRpc', () => ({ stayAuthIdentity: () => s.auth() }));
vi.mock('./newTripCommandQualification', () => ({
  newTripPhotosQualified: () => s.photos && s.commands,
  newTripCommandsQualified: () => s.commands,
  newTripUploadsQualified: () => false,
}));
vi.mock('../../sync/networkMode', () => ({ isEffectivelyOffline: () => s.offline }));
const scope = {
    version: 1 as const,
    layer: 'proposal' as const,
    user_id: importOwner.user_id,
    family_id: importOwner.family_id,
    person_id: importOwner.person_id,
    session_id: id(1),
  },
  draft = id(92),
  query = { family_id: scope.family_id, draft_id: draft, photo_id: 'SyntheticPhoto1' };
beforeEach(() => {
  s.source = 'http://127.0.0.1:58071';
  s.photos = s.commands = true;
  s.offline = false;
  s.auth.mockReset().mockResolvedValue({ user_id: scope.user_id, session_id: scope.session_id });
  s.rpc.mockReset().mockResolvedValue({
    data: {
      format: 'family.new-trip-cover-context.v1',
      scope,
      admission: { propose: true, website_controls: false },
    },
    error: null,
  });
  s.invoke.mockReset().mockResolvedValue({ data: newTripPhoto(scope, draft), error: null });
  s.client = { rpc: s.rpc, functions: { invoke: s.invoke } };
});
afterEach(() => vi.restoreAllMocks());
it('dispatches one draft/family-bound metadata request and rechecks proposal admission', async () => {
  const p = await createNewTripPhotoSelectionPort(scope, draft, s.source).select(query.photo_id);
  expect(p.fact_id).toBe(id(83));
  expect(s.invoke).toHaveBeenCalledExactlyOnceWith(
    'verify-new-trip-cover-photo',
    expect.objectContaining({ body: query, headers: { 'Content-Type': 'application/json' } })
  );
  expect(s.rpc).toHaveBeenCalledTimes(2);
});
it.each(['profile', 'source', 'identity', 'offline', 'admission'] as const)(
  'refuses %s before selection dispatch',
  async (kind) => {
    const port = createNewTripPhotoSelectionPort(scope, draft, s.source);
    if (kind === 'profile') s.photos = false;
    if (kind === 'source') s.source = 'http://127.0.0.1:58072';
    if (kind === 'identity') s.auth.mockResolvedValue({ user_id: scope.user_id, session_id: id(99) });
    if (kind === 'offline') s.offline = true;
    if (kind === 'admission')
      s.rpc.mockResolvedValue({
        data: {
          format: 'family.new-trip-cover-context.v1',
          scope,
          admission: { propose: false, website_controls: false },
        },
        error: null,
      });
    await expect(port.select(query.photo_id)).rejects.toThrow();
    expect(s.invoke).not.toHaveBeenCalled();
  }
);
it.each(['owner', 'session', 'source', 'malformed', 'denied'] as const)(
  'withholds a late %s reply without retry or legacy fallback',
  async (kind) => {
    let current = true;
    s.invoke.mockImplementation(async () => {
      if (kind === 'owner') current = false;
      if (kind === 'session') s.auth.mockResolvedValue({ user_id: scope.user_id, session_id: id(99) });
      if (kind === 'source') s.source = 'http://127.0.0.1:58072';
      return {
        data: kind === 'malformed' ? { ...newTripPhoto(scope, draft), draft_id: id(99) } : newTripPhoto(scope, draft),
        error: kind === 'denied' ? { code: '403' } : null,
      };
    });
    await expect(
      withFamilyOperationContext(
        {
          assertCurrent: () => {
            if (!current) throw Error('Ended');
          },
        },
        () => createNewTripPhotoSelectionPort(scope, draft, s.source).select(query.photo_id)
      )
    ).rejects.toBeDefined();
    expect(s.invoke).toHaveBeenCalledOnce();
  }
);
it('the SDK grammar admits only bounded exact JSON and the independent local photo cohort', () => {
  const headers = { 'Content-Type': 'application/json' },
    body = JSON.stringify(query);
  expect(allowsNewTripPhotoSelection(body, headers)).toBe(true);
  for (const raw of [
    JSON.stringify({ ...query, trip_id: id(1) }),
    JSON.stringify({ ...query, extra: true }),
    'x'.repeat(1025),
    JSON.stringify({ ...query, photo_id: '../download' }),
  ])
    expect(allowsNewTripPhotoSelection(raw, headers)).toBe(false);
  expect(allowsNewTripPhotoSelection(body, { 'Content-Type': 'text/plain' })).toBe(false);
  s.photos = false;
  expect(allowsNewTripPhotoSelection(body, headers)).toBe(false);
});
