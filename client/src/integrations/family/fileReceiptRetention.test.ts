import { beforeEach, expect, it, vi } from 'vitest';
import wire from '../../../../family-backend/tests/receiptPortabilitySqlFixture.json';
import { fileReceiptRetention, readFileReceiptRetention, requireFileReceiptActions } from './fileReceiptRetention';
const state = vi.hoisted(() => ({ rpc: vi.fn(), qualified: true }));
vi.mock('./legacy/data/supabase/client', () => ({ getSupabaseBrowserClient: () => ({ rpc: state.rpc }) }));
vi.mock('./expenseReadQualification', async (original) => ({
  ...(await original<typeof import('./expenseReadQualification')>()),
  receiptRecoveryQualificationEnabled: () => state.qualified,
}));
beforeEach(() => {
  state.qualified = true;
  state.rpc.mockReset().mockResolvedValue({ data: wire.active_retention, error: null });
});
it.each(['active_retention', 'published_retention', 'pending_retention'] as const)(
  'reads the actual SQL %s without changing its v1 lifecycle hash',
  async (key) => {
    const r = fileReceiptRetention.parse(wire[key]);
    state.rpc.mockResolvedValue({ data: r, error: null });
    expect(await readFileReceiptRetention(r.lifecycle.scope.trip_id, r.lifecycle.file_id)).toEqual(wire[key]);
    expect(state.rpc).toHaveBeenCalledExactlyOnceWith('get_family_trip_file_retention_v1', {
      p_trip_id: r.lifecycle.scope.trip_id,
      p_file_id: r.lifecycle.file_id,
    });
  }
);
it.each(['published_retention', 'pending_retention'] as const)(
  'refuses %s before a destructive original is prepared',
  async (key) => {
    const r = fileReceiptRetention.parse(wire[key]);
    state.rpc.mockResolvedValue({ data: r, error: null });
    await expect(requireFileReceiptActions([r.lifecycle], 'trash', () => {})).rejects.toThrow(/retained|attached/);
    expect(state.rpc).toHaveBeenCalledOnce();
  }
);
it('allows the current unretained action without altering its original observation', async () => {
  const r = fileReceiptRetention.parse(wire.active_retention),
    before = structuredClone(r.lifecycle);
  await expect(requireFileReceiptActions([r.lifecycle], 'trash', () => {})).resolves.toBeUndefined();
  expect(r.lifecycle).toEqual(before);
});
it.each(['private-proposal', 'wrong-action', 'missing-flag', 'invented-permission', 'trashed-hold'])(
  'refuses %s facts',
  (kind) => {
    const r = structuredClone(wire.published_retention);
    if (kind === 'private-proposal') Object.assign(r.financial, { proposal_id: crypto.randomUUID() });
    if (kind === 'wrong-action') r.actions.trash = true;
    if (kind === 'missing-flag') Reflect.deleteProperty(r.financial, 'pending_receipt_proposal');
    if (kind === 'invented-permission') {
      r.lifecycle.admission.restore = false;
      r.actions.restore = true;
    }
    if (kind === 'trashed-hold') {
      r.lifecycle.state.phase = 'trashed';
      r.lifecycle.state.file.deleted_at = new Date().toISOString();
    }
    expect(() => fileReceiptRetention.parse(r)).toThrow();
  }
);
it('refuses another scope and a newer lifecycle instead of grafting its state onto an old selection', async () => {
  const r = fileReceiptRetention.parse(wire.active_retention);
  await expect(readFileReceiptRetention(crypto.randomUUID(), r.lifecycle.file_id)).rejects.toThrow();
  const newer = structuredClone(r);
  newer.lifecycle.observation.trip_revision++;
  state.rpc.mockResolvedValue({ data: newer, error: null });
  await expect(requireFileReceiptActions([r.lifecycle], 'trash', () => {})).rejects.toThrow('Reload');
});
it('requires explicit local qualification before any request', async () => {
  state.qualified = false;
  await expect(
    requireFileReceiptActions([fileReceiptRetention.parse(wire.active_retention).lifecycle], 'trash', () => {})
  ).rejects.toThrow();
  expect(state.rpc).not.toHaveBeenCalled();
});
it.each([false, true])('fences %s responses after owner drift', async (failed) => {
  let current = true;
  const check = () => {
    if (!current) throw Error('Owner changed');
  };
  state.rpc.mockImplementation(async () => {
    current = false;
    if (failed) throw Error('Old reply');
    return { data: wire.active_retention, error: null };
  });
  await expect(
    requireFileReceiptActions([fileReceiptRetention.parse(wire.active_retention).lifecycle], 'trash', check)
  ).rejects.toThrow('Owner changed');
});
