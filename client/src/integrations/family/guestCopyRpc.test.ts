import { withFamilyOperationContext } from '@family/backend/supabase/operationContext';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import sql from '../../../tests/fixtures/familyGuestCopy322.json';
import { parseGuestCopyOriginal } from './guestCopyContract';
import { createGuestCopyRpc } from './guestCopyRpc';
import { guestCopyRpcNames } from './guestCopyRpcContract';
import { allowsGuestCopyRpc } from './guestCopySdkBoundary';
const state = vi.hoisted(() => ({
  qualified: true,
  source: 'http://127.0.0.1:58071',
  auth: vi.fn(),
  rpc: vi.fn(),
  client: {} as { rpc: ReturnType<typeof vi.fn> },
}));
vi.mock('./guestCopyQualification', () => ({ guestCopyQualified: () => state.qualified }));
vi.mock('./legacy/data/supabase/client', () => ({ getSupabaseBrowserClient: () => state.client }));
vi.mock('./legacy/data/supabase/env', () => ({ getSupabaseUrl: () => state.source }));
vi.mock('@family/backend/supabase/stayRpc', () => ({ stayAuthIdentity: () => state.auth() }));
const p = () => parseGuestCopyOriginal(sql.records.original).command;
const identity = () => ({ user_id: p().scope.user_id, session_id: p().scope.session_id });
beforeEach(() => {
  state.qualified = true;
  state.source = 'http://127.0.0.1:58071';
  state.auth.mockReset().mockResolvedValue(identity());
  state.rpc.mockReset().mockResolvedValue({ data: { ok: true }, error: null });
  state.client = { rpc: state.rpc };
});
afterEach(() => vi.restoreAllMocks());
it('sends the exact V3 original only through its dedicated endpoint', async () => {
  await createGuestCopyRpc(identity())(guestCopyRpcNames[1], { p_command: p() });
  expect(state.rpc).toHaveBeenCalledExactlyOnceWith(guestCopyRpcNames[1], { p_command: p() });
});
it.each([
  undefined,
  null,
  {},
  [],
  { p_command: null },
  { p_command: { ...sql.records.original.command, title: '' } },
  { p_command: sql.records.original.command, extra: true },
])('refuses malformed args before authenticated RPC', async (body) => {
  await expect(createGuestCopyRpc(identity())(guestCopyRpcNames[1], body)).rejects.toThrow();
  expect(state.rpc).not.toHaveBeenCalled();
});
it.each([{}, { p_cancel: null }, { p_cancel: 'false' }])('requires an explicit boolean outcome mode', async (mode) => {
  await expect(createGuestCopyRpc(identity())(guestCopyRpcNames[2], { p_command: p(), ...mode })).rejects.toThrow();
  expect(state.rpc).not.toHaveBeenCalled();
});
it.each(['source', 'SDK', 'qualification'])('refuses changed %s before authentication dispatch', async (kind) => {
  const call = createGuestCopyRpc(identity());
  if (kind === 'source') state.source = 'https://foreign.invalid';
  if (kind === 'SDK') state.client = { rpc: vi.fn() };
  if (kind === 'qualification') state.qualified = false;
  await expect(call(guestCopyRpcNames[1], { p_command: p() })).rejects.toThrow();
  expect(state.rpc).not.toHaveBeenCalled();
});
it('permits successor inspection/cancellation but never successor send', async () => {
  const next = { ...identity(), session_id: crypto.randomUUID() };
  state.auth.mockResolvedValue(next);
  const call = createGuestCopyRpc(next);
  await expect(call(guestCopyRpcNames[1], { p_command: p() })).rejects.toThrow();
  for (const cancel of [false, true]) await call(guestCopyRpcNames[2], { p_command: p(), p_cancel: cancel });
  expect(state.rpc).toHaveBeenCalledTimes(2);
});
it.each(['success', 'rejection'])('fences a late %s reply after sign-in changes', async (mode) => {
  state.rpc.mockImplementation(async () => {
    state.auth.mockResolvedValue({ ...identity(), session_id: crypto.randomUUID() });
    if (mode === 'rejection') throw Error('Private backend error');
    return { data: { ok: true }, error: null };
  });
  await expect(createGuestCopyRpc(identity())(guestCopyRpcNames[1], { p_command: p() })).rejects.toThrow(
    'sign-in changed'
  );
});
it('fences the enclosing owner after dispatch', async () => {
  let current = true;
  state.rpc.mockImplementation(async () => {
    current = false;
    return { data: { ok: true }, error: null };
  });
  await expect(
    withFamilyOperationContext(
      {
        assertCurrent: () => {
          if (!current) throw Error('Owner ended');
        },
      },
      () => createGuestCopyRpc(identity())(guestCopyRpcNames[1], { p_command: p() })
    )
  ).rejects.toThrow('Owner ended');
});
it('boundary admits only exact qualified V3 RPC shapes', () => {
  for (const name of guestCopyRpcNames) {
    const args =
      name === guestCopyRpcNames[0]
        ? { p_trip_id: p().source_trip_id }
        : name === guestCopyRpcNames[1]
          ? { p_command: p() }
          : { p_command: p(), p_cancel: false };
    expect(allowsGuestCopyRpc(name, JSON.stringify(args))).toBe(true);
  }
  for (const name of [
    'copy_family_trip_with_removal_history_v2',
    'copy_family_trip_with_guest_identities_v3_extra',
    undefined,
  ])
    expect(allowsGuestCopyRpc(name, JSON.stringify({ p_command: p() }))).toBe(false);
  state.qualified = false;
  expect(allowsGuestCopyRpc(guestCopyRpcNames[1], JSON.stringify({ p_command: p() }))).toBe(false);
});
