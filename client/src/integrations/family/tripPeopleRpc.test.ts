import { withFamilyOperationContext } from '@family/backend/supabase/operationContext';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createTripPeopleRpc } from './tripPeopleRpc';

vi.mock('./tripPeopleCommandQualification', () => ({ tripPeopleCommandsQualified: () => s.qualified }));
const s = vi.hoisted(() => ({
  qualified: true,
  source: 'https://fixture.invalid',
  auth: vi.fn(),
  rpc: vi.fn(),
  client: {} as { rpc: ReturnType<typeof vi.fn> },
}));
vi.mock('./legacy/data/supabase/client', () => ({ getSupabaseBrowserClient: () => s.client }));
vi.mock('./legacy/data/supabase/env', () => ({ getSupabaseUrl: () => s.source }));
vi.mock('@family/backend/supabase/stayRpc', () => ({ stayAuthIdentity: () => s.auth() }));
const id = (n: number) => `fc308000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const identity = { user_id: id(3), session_id: id(5) };
const command = () => ({
  format: 'family.trip-membership-command.v1',
  operation_id: id(6),
  scope: { version: 1, layer: 'published', trip_id: id(1), family_id: id(2), person_id: id(4), ...identity },
  person_id: id(7),
  is_active: true,
  subject_sha256: 'a'.repeat(64),
  expected_revision: 1,
});
beforeEach(() => {
  s.qualified = true;
  s.source = 'https://fixture.invalid';
  s.client = { rpc: s.rpc };
  s.auth.mockReset().mockResolvedValue(identity);
  s.rpc.mockReset().mockResolvedValue({ data: { ok: true }, error: null });
});
afterEach(() => vi.restoreAllMocks());
it('sends only the exact original through its named endpoint', async () => {
  const p = command();
  await createTripPeopleRpc(identity)('save_family_trip_membership_v1', {
    p_command: p,
  });
  expect(s.rpc).toHaveBeenCalledExactlyOnceWith('save_family_trip_membership_v1', { p_command: p });
});
it.each([
  { p_command: null },
  { p_command: { ...command(), expected_revision: 0 } },
  { p_command: command(), extra: true },
])('refuses malformed originals before RPC', async (body) => {
  await expect(createTripPeopleRpc(identity)('save_family_trip_membership_v1', body as never)).rejects.toThrow();
  expect(s.rpc).not.toHaveBeenCalled();
});
it('does not accept an omitted or coerced cancellation mode', async () => {
  await expect(
    createTripPeopleRpc(identity)('get_family_trip_membership_outcome_v1', {
      p_command: command(),
      p_cancel: null,
    } as never)
  ).rejects.toThrow();
  expect(s.rpc).not.toHaveBeenCalled();
});
it('allows successor inspection while refusing successor send', async () => {
  const next = { ...identity, session_id: id(9) };
  s.auth.mockResolvedValue(next);
  const call = createTripPeopleRpc(next);
  await expect(call('save_family_trip_membership_v1', { p_command: command() })).rejects.toThrow();
  await call('get_family_trip_membership_outcome_v1', {
    p_command: command(),
    p_cancel: false,
  });
  expect(s.rpc).toHaveBeenCalledOnce();
});
it.each(['source', 'SDK'] as const)('refuses a changed %s before any authenticated RPC', async (kind) => {
  const call = createTripPeopleRpc(identity);
  if (kind === 'source') s.source = 'https://other.invalid';
  else s.client = { rpc: vi.fn() };
  await expect(call('save_family_trip_membership_v1', { p_command: command() })).rejects.toThrow();
  expect(s.rpc).not.toHaveBeenCalled();
  expect(s.auth).not.toHaveBeenCalled();
});
it('does not return a result after the host session ends during the request', async () => {
  let current = true;
  const owner = {
    assertCurrent() {
      if (!current) throw Error('ended');
    },
  };
  s.rpc.mockImplementation(async () => {
    current = false;
    return { data: { ok: true }, error: null };
  });
  await expect(
    withFamilyOperationContext(owner, () =>
      createTripPeopleRpc(identity)('save_family_trip_membership_v1', {
        p_command: command(),
      })
    )
  ).rejects.toThrow('ended');
});
it('preserves an authorization refusal without a legacy fallback', async () => {
  const error = { code: '42501', message: 'Current permission required' };
  s.rpc.mockResolvedValue({ data: null, error });
  await expect(
    createTripPeopleRpc(identity)('save_family_trip_membership_v1', {
      p_command: command(),
    })
  ).rejects.toEqual(error);
  expect(s.rpc).toHaveBeenCalledOnce();
});

it('refuses profile loss before authentication', async () => {
  const call = createTripPeopleRpc(identity);
  s.qualified = false;
  await expect(call('save_family_trip_membership_v1', { p_command: command() })).rejects.toThrow();
  expect(s.rpc).not.toHaveBeenCalled();
  expect(s.auth).not.toHaveBeenCalled();
});
it.each(['source', 'SDK', 'identity', 'profile'] as const)(
  'refuses %s drift while authentication is pending',
  async (kind) => {
    const call = createTripPeopleRpc(identity);
    s.auth.mockImplementationOnce(async () => {
      if (kind === 'source') s.source = 'https://other.invalid';
      if (kind === 'SDK') s.client = { rpc: vi.fn() };
      if (kind === 'profile') s.qualified = false;
      return kind === 'identity' ? { ...identity, session_id: id(9) } : identity;
    });
    await expect(call('save_family_trip_membership_v1', { p_command: command() })).rejects.toThrow();
    expect(s.rpc).not.toHaveBeenCalled();
  }
);
