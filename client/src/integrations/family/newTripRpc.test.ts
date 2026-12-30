import { withFamilyOperationContext } from '@family/backend/supabase/operationContext';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ack, command, coverAck, id, image, scope } from '../../../../supabase/tests/new_trip_protocol338_corpus.mjs';
import { parseNewTripCommand } from './newTripCommandContract';
import { createNewTripPort } from './newTripRpc';
import { parseNewTripUploadFrame } from './newTripUploadFrame';
import { metadataBytesDigest } from './tripMetadataCommandContract';
const s = vi.hoisted(() => ({
  qualified: true,
  uploads: true,
  offline: false,
  source: 'http://127.0.0.1:58071',
  auth: vi.fn(),
  rpc: vi.fn(),
  upload: vi.fn(),
  client: {} as any,
}));
vi.mock('./newTripCommandQualification', () => ({
  newTripCommandsQualified: () => s.qualified,
  newTripUploadsQualified: () => s.uploads,
}));
vi.mock('./legacy/data/supabase/client', () => ({ getSupabaseBrowserClient: () => s.client }));
vi.mock('./legacy/data/supabase/env', () => ({ getSupabaseUrl: () => s.source }));
vi.mock('@family/backend/supabase/stayRpc', () => ({ stayAuthIdentity: () => s.auth() }));
vi.mock('../../sync/networkMode', () => ({ isEffectivelyOffline: () => s.offline }));
beforeEach(() => {
  s.qualified = s.uploads = true;
  s.offline = false;
  s.source = 'http://127.0.0.1:58071';
  s.auth.mockReset().mockResolvedValue({ user_id: scope.user_id, session_id: scope.session_id });
  s.rpc.mockReset().mockResolvedValue({ data: ack(), error: null });
  s.upload.mockReset();
  s.client = { rpc: s.rpc, functions: { invoke: s.upload } };
});
afterEach(() => vi.restoreAllMocks());
it('sends one exact creation original and accepts its matching receipt', async () => {
  const c = parseNewTripCommand(command());
  expect(await createNewTripPort(scope).create(c)).toEqual(ack(c));
  expect(s.rpc).toHaveBeenCalledExactlyOnceWith('create_family_new_trip_v1', { p_command: c });
});
for (const kind of ['source', 'SDK', 'profile', 'offline', 'identity'])
  it('refuses ' + kind + ' drift before create', async () => {
    const p = createNewTripPort(scope);
    if (kind === 'source') s.source = 'https://invalid.test';
    if (kind === 'SDK') s.client = {};
    if (kind === 'profile') s.qualified = false;
    if (kind === 'offline') s.offline = true;
    if (kind === 'identity') s.auth.mockResolvedValue({ user_id: scope.user_id, session_id: id(99) });
    await expect(p.create(parseNewTripCommand(command()))).rejects.toThrow();
    expect(s.rpc).not.toHaveBeenCalled();
  });
for (const key of ['family_id', 'person_id', 'user_id', 'session_id'])
  it('refuses changed original ' + key + ' before Auth', async () => {
    const c = command();
    c.scope[key] = id(99);
    await expect(createNewTripPort(scope).create(c)).rejects.toThrow();
    expect(s.auth).not.toHaveBeenCalled();
    expect(s.rpc).not.toHaveBeenCalled();
  });
for (const kind of ['source', 'SDK', 'profile', 'offline', 'identity', 'owner'])
  it('withholds late ' + kind + ' replies after exactly one send', async () => {
    let current = true;
    s.rpc.mockImplementation(async () => {
      if (kind === 'source') s.source = 'https://invalid.test';
      if (kind === 'SDK') s.client = {};
      if (kind === 'profile') s.qualified = false;
      if (kind === 'offline') s.offline = true;
      if (kind === 'identity') s.auth.mockResolvedValue({ user_id: scope.user_id, session_id: id(99) });
      if (kind === 'owner') current = false;
      return { data: ack(), error: null };
    });
    await expect(
      withFamilyOperationContext(
        {
          assertCurrent() {
            if (!current) throw Error('Ended');
          },
        },
        () => createNewTripPort(scope).create(command())
      )
    ).rejects.toThrow();
    expect(s.rpc).toHaveBeenCalledOnce();
  });
for (const kind of ['lost', 'denied', 'malformed', 'wrong-session', 'wrong-cover', 'wrong-calendar'])
  it('does not retry or downgrade ' + kind, async () => {
    if (kind === 'lost') s.rpc.mockRejectedValue(Error('Lost reply'));
    if (kind === 'denied') s.rpc.mockResolvedValue({ error: { code: '42501' }, data: null });
    if (kind === 'malformed') s.rpc.mockResolvedValue({ error: null, data: {} });
    if (kind === 'wrong-session')
      s.rpc.mockResolvedValue({ error: null, data: { ...ack(), original_session_id: id(99) } });
    if (kind === 'wrong-cover')
      s.rpc.mockResolvedValue({
        error: null,
        data: { ...ack(), cover: { kind: 'external', fact_id: id(99), fact_sha256: 'a'.repeat(64) } },
      });
    if (kind === 'wrong-calendar')
      s.rpc.mockResolvedValue({ error: null, data: { ...ack(), calendar: { ...ack().calendar, day_count: 9 } } });
    await expect(createNewTripPort(scope).create(command())).rejects.toBeDefined();
    expect(s.rpc).toHaveBeenCalledOnce();
  });
it('permits successor outcome inspection/stop but cannot resend the old creation', async () => {
  const current = { ...scope, session_id: id(70) },
    c = command();
  s.auth.mockResolvedValue({ user_id: scope.user_id, session_id: current.session_id });
  s.rpc.mockResolvedValue({
    data: {
      format: 'family.new-trip-outcome.v1',
      operation_id: c.operation_id,
      current_scope: current,
      status: 'committed',
      acknowledgement: ack(c),
      cover_outcome: null,
    },
    error: null,
  });
  const p = createNewTripPort(current);
  await expect(p.create(c)).rejects.toThrow();
  expect(s.auth).not.toHaveBeenCalled();
  const result = await p.outcome(c, false);
  expect(result.status).toBe('committed');
  expect(s.rpc).toHaveBeenCalledExactlyOnceWith('get_family_new_trip_outcome_v1', { p_command: c, p_cancel: false });
});
it('copies image bytes before hashing and dispatches one receipt-bound frame', async () => {
  const b = image(),
    c = command({
      kind: 'upload',
      sha256: await metadataBytesDigest(b.buffer),
      mime_type: 'image/png',
      byte_size: b.length,
    }),
    p = ack(c);
  s.upload.mockResolvedValue({
    data: {
      format: 'family.new-trip-cover-upload-response.v1',
      status: 'applied',
      acknowledgement: coverAck(c),
      read_current_required: true,
    },
    error: null,
  });
  const pending = createNewTripPort(scope).upload(c, p, b.buffer);
  b.fill(0);
  expect(await pending).toEqual(coverAck(c));
  expect(s.upload).toHaveBeenCalledOnce();
  const [name, opts] = s.upload.mock.calls[0];
  expect(name).toBe('save-new-trip-cover');
  expect(parseNewTripUploadFrame(opts.body).creation_acknowledgement).toEqual(p);
  expect(s.rpc).not.toHaveBeenCalled();
});
for (const mode of ['hash', 'bytes', 'parent-op', 'parent-cover', 'profile', 'session'])
  it('refuses invalid upload ' + mode + ' before sending', async () => {
    const b = image(),
      c = command({
        kind: 'upload',
        sha256: await metadataBytesDigest(b.buffer),
        mime_type: 'image/png',
        byte_size: b.length,
      }),
      parent = ack(c),
      p = createNewTripPort(mode === 'session' ? { ...scope, session_id: id(70) } : scope);
    if (mode === 'hash') c.cover.sha256 = 'b'.repeat(64);
    if (mode === 'bytes') b[0] = 0;
    if (mode === 'parent-op') parent.operation_id = id(99);
    if (mode === 'parent-cover') parent.cover.sha256 = 'b'.repeat(64);
    if (mode === 'profile') s.uploads = false;
    await expect(async () => p.upload(c, parent, b.buffer)).rejects.toThrow();
    expect(s.upload).not.toHaveBeenCalled();
  });
for (const value of [null, undefined, 0, 'false'])
  it('requires explicit stop mode ' + value, async () => {
    await expect(createNewTripPort(scope).outcome(command(), value as any)).rejects.toThrow();
    expect(s.rpc).not.toHaveBeenCalled();
  });

it('refuses a retained source URL mismatch before client authentication or dispatch', () => {
  expect(() => createNewTripPort(scope, 'http://127.0.0.1:58072')).toThrow();
  expect(s.auth).not.toHaveBeenCalled();
  expect(s.rpc).not.toHaveBeenCalled();
});
