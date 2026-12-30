import { withFamilyOperationContext } from '@family/backend/supabase/operationContext';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { metadataId as id, metadataGolden } from '../../../tests/helpers/tripMetadataCommand';
import { parseTripCoverCommandV2 } from './tripCoverCommandContract';
import { createTripCoverPortV2 } from './tripCoverRpc';
import { tripCoverRpcRequestV2 } from './tripCoverRpcContract';
const s = vi.hoisted(() => ({
  qualified: true,
  offline: false,
  source: 'http://127.0.0.1:58071',
  auth: vi.fn(),
  rpc: vi.fn(),
  client: {} as any,
}));
vi.mock('./tripCoverCommandQualification', () => ({
  tripCoverCommandsV2Qualified: () => s.qualified,
  tripCoverUploadsV2Qualified: () => false,
}));
vi.mock('./legacy/data/supabase/client', () => ({ getSupabaseBrowserClient: () => s.client }));
vi.mock('./legacy/data/supabase/env', () => ({ getSupabaseUrl: () => s.source }));
vi.mock('@family/backend/supabase/stayRpc', () => ({ stayAuthIdentity: () => s.auth() }));
vi.mock('../../sync/networkMode', () => ({ isEffectivelyOffline: () => s.offline }));
const scope = metadataGolden[0].command.scope,
  c = parseTripCoverCommandV2({
    format: 'family.trip-cover-command.v2',
    operation_id: id(51),
    scope,
    expected_revision: 4,
    cover_sha256: 'a'.repeat(64),
    desired: { kind: 'external', fact_id: id(52), fact_sha256: 'b'.repeat(64) },
  }),
  identity = { user_id: scope.user_id, session_id: scope.session_id },
  ack = {
    format: 'family.trip-cover-ack.v2',
    operation_id: c.operation_id,
    trip_id: scope.trip_id,
    status: 'committed',
    changed: true,
    revision_before: 4,
    revision_after: 5,
    file_id: null,
    fact_id: id(52),
    original_session_id: scope.session_id,
    read_current_required: true,
  };
beforeEach(() => {
  s.qualified = true;
  s.offline = false;
  s.source = 'http://127.0.0.1:58071';
  s.auth.mockReset().mockResolvedValue(identity);
  s.rpc.mockReset().mockResolvedValue({ data: ack, error: null });
  s.client = { rpc: s.rpc };
});
afterEach(() => vi.restoreAllMocks());
it('sends the original v2 command once and accepts only a committed matching acknowledgement', async () => {
  expect(await createTripCoverPortV2(scope).save(c)).toEqual(ack);
  expect(s.rpc).toHaveBeenCalledExactlyOnceWith('save_family_trip_cover_v2', { p_command: c });
  s.rpc.mockResolvedValue({ data: { ...ack, status: 'cancelled', changed: null, revision_after: null }, error: null });
  await expect(createTripCoverPortV2(scope).save(c)).rejects.toThrow();
});
it.each(['source', 'SDK', 'profile', 'offline', 'identity'])('refuses %s drift before dispatch', async (kind) => {
  const port = createTripCoverPortV2(scope);
  if (kind === 'source') s.source = 'https://other.invalid';
  if (kind === 'SDK') s.client = { rpc: vi.fn() };
  if (kind === 'profile') s.qualified = false;
  if (kind === 'offline') s.offline = true;
  if (kind === 'identity') s.auth.mockResolvedValue({ ...identity, session_id: id(99) });
  await expect(port.save(c)).rejects.toThrow();
  expect(s.rpc).not.toHaveBeenCalled();
  if (kind !== 'identity') expect(s.auth).not.toHaveBeenCalled();
});
it.each(['trip_id', 'family_id', 'person_id', 'user_id', 'session_id'])(
  'rejects changed %s before Auth',
  async (key) => {
    const altered = parseTripCoverCommandV2({ ...c, scope: { ...scope, [key]: id(99) } });
    await expect(createTripCoverPortV2(scope).save(altered)).rejects.toThrow();
    expect(s.auth).not.toHaveBeenCalled();
    expect(s.rpc).not.toHaveBeenCalled();
  }
);
it.each(['source', 'SDK', 'profile', 'offline', 'identity'])('rejects %s drift while authenticating', async (kind) => {
  s.auth.mockImplementationOnce(async () => {
    if (kind === 'source') s.source = 'https://other.invalid';
    if (kind === 'SDK') s.client = { rpc: vi.fn() };
    if (kind === 'profile') s.qualified = false;
    if (kind === 'offline') s.offline = true;
    return kind === 'identity' ? { ...identity, session_id: id(99) } : identity;
  });
  await expect(createTripCoverPortV2(scope).save(c)).rejects.toThrow();
  expect(s.rpc).not.toHaveBeenCalled();
});
it.each(['source', 'SDK', 'profile', 'offline', 'identity', 'owner'])(
  'rejects late %s drift after one send',
  async (kind) => {
    let live = true;
    s.rpc.mockImplementation(async () => {
      if (kind === 'source') s.source = 'https://other.invalid';
      if (kind === 'SDK') s.client = { rpc: vi.fn() };
      if (kind === 'profile') s.qualified = false;
      if (kind === 'offline') s.offline = true;
      if (kind === 'identity') s.auth.mockResolvedValue({ ...identity, session_id: id(99) });
      if (kind === 'owner') live = false;
      return { data: ack, error: null };
    });
    await expect(
      withFamilyOperationContext(
        {
          assertCurrent() {
            if (!live) throw Error('Owner ended');
          },
        },
        () => createTripCoverPortV2(scope).save(c)
      )
    ).rejects.toThrow();
    expect(s.rpc).toHaveBeenCalledOnce();
  }
);
it('permits successor recovery and cancellation without allowing a rebased save', async () => {
  const next = { ...scope, session_id: id(71) },
    outcome = {
      format: 'family.trip-cover-outcome.v2',
      operation_id: c.operation_id,
      current_scope: next,
      status: 'committed',
      acknowledgement: ack,
    };
  s.auth.mockResolvedValue({ user_id: next.user_id, session_id: next.session_id });
  s.rpc.mockResolvedValue({ data: outcome, error: null });
  const p = createTripCoverPortV2(next);
  await expect(p.save(c)).rejects.toThrow();
  expect(s.auth).not.toHaveBeenCalled();
  expect(await p.outcome(c, false)).toEqual(outcome);
  expect(s.rpc).toHaveBeenCalledExactlyOnceWith('get_family_trip_cover_outcome_v2', { p_command: c, p_cancel: false });
});
it.each(['reject', 'throw', 'malformed', 'wrong-fact'])('does not retry or downgrade on %s', async (kind) => {
  if (kind === 'reject') s.rpc.mockResolvedValue({ data: null, error: { code: '42501' } });
  if (kind === 'throw') s.rpc.mockRejectedValue(Error('Lost reply'));
  if (kind === 'malformed') s.rpc.mockResolvedValue({ data: {}, error: null });
  if (kind === 'wrong-fact') s.rpc.mockResolvedValue({ data: { ...ack, fact_id: id(99) }, error: null });
  await expect(createTripCoverPortV2(scope).save(c)).rejects.toBeDefined();
  expect(s.rpc).toHaveBeenCalledOnce();
});
it.each([null, undefined, 'false', 0])('requires explicit boolean cancellation mode %#', async (value) => {
  await expect(createTripCoverPortV2(scope).outcome(c, value as unknown as boolean)).rejects.toThrow();
  expect(s.auth).not.toHaveBeenCalled();
  expect(s.rpc).not.toHaveBeenCalled();
});
it('keeps v1, upload targets and direct upload selection outside the v2 save surface', async () => {
  const upload = parseTripCoverCommandV2({
    ...c,
    desired: { kind: 'upload', sha256: 'c'.repeat(64), mime_type: 'image/png', byte_size: 8 },
  });
  await expect(createTripCoverPortV2(scope).save(upload)).rejects.toThrow();
  await expect(createTripCoverPortV2(scope).save(metadataGolden[0].command as any)).rejects.toThrow();
  expect(() => tripCoverRpcRequestV2('get_family_trip_cover_upload_target_v2', { p_command: upload })).toThrow();
  expect(s.auth).not.toHaveBeenCalled();
  expect(s.rpc).not.toHaveBeenCalled();
});
