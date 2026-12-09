import { minorToDecimal } from '@family/backend/lib/costs/exactMoney';
import { parseExpenseFxSnapshot } from '@family/backend/lib/costs/expenseFxSnapshot';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import wire from '../../../../family-backend/tests/settlementBatchesSqlFixture.json';
import { costsExpenseEditingQualified } from './costsExpenseEditingQualification';
import { checkedExpenseEditBaseline, expenseEditDesired, snapshotExpenseEditInput } from './existingExpenseForm';
import { createSelectedFxExpenseEditSession } from './selectedFxExpenseEditSession';
const config = vi.hoisted(() => ({ source: 'http://127.0.0.1:58071', native: false }));
vi.mock('./legacy/data/supabase/env', () => ({ getSupabaseUrl: () => config.source }));
vi.mock('../../native/platform', () => ({ isNativeApp: () => config.native }));
const ws = { observe: vi.fn(), prepare: vi.fn(), command: vi.fn() },
  controls = { trip: '', ready: vi.fn(), check: vi.fn(), submit: vi.fn() };
function fixture(key: 'after_quick' | 'wide_minor' | 'three_decimal' = 'after_quick') {
  const snapshot = parseExpenseFxSnapshot(wire.cohorts[key].snapshot.expenses),
    baseline = checkedExpenseEditBaseline({ snapshot, expense_id: snapshot.entries[0].state.id });
  const input = {
    expense_id: baseline.expense_id,
    desired: expenseEditDesired(baseline),
    selection: { format: 'family.expense-fx-selection.v1', mode: 'preserve' } as const,
    publication: 'direct' as const,
    file_ids: baseline.receipts.map((r) => r.file_id),
    files: [],
  };
  const access = {
    payload: {
      money: { scope: snapshot.scope, expense_id: baseline.expense_id, state: baseline.entry.state },
      fx_state: baseline.entry.fx,
      receipts: baseline.receipts,
    },
  };
  controls.trip = snapshot.scope.trip_id;
  ws.observe.mockResolvedValue(access);
  return { baseline, input, access };
}
beforeEach(() => {
  vi.resetAllMocks();
  config.source = 'http://127.0.0.1:58071';
  config.native = false;
  for (const [k, v] of Object.entries({
    VITE_FAMILY_EXPENSE_READ_QUALIFICATION: 'local-v5',
    VITE_FAMILY_EXPENSE_COMMAND_QUALIFICATION: 'local-original-v1',
    VITE_FAMILY_EXPENSE_FX_RECOVERY_QUALIFICATION: 'local-original-v1',
    VITE_FAMILY_PAYMENT_RECOVERY_QUALIFICATION: 'local-original-v1',
    VITE_FAMILY_SETTLEMENT_READ_QUALIFICATION: 'local-complete-v1',
    VITE_FAMILY_COSTS_EXPENSE_EDIT_QUALIFICATION: 'local-exact-v1',
  }))
    vi.stubEnv(k, v);
  controls.submit.mockImplementation((work) => work());
  ws.prepare.mockReturnValue({ exact: 'original' });
  ws.command.mockResolvedValue({ status: 'committed' });
});
afterEach(() => vi.unstubAllEnvs());
it.each(Object.keys(wire.cohorts))('seeds exact existing %s values, split semantics, payers and receipt IDs', (key) => {
  const snapshot = parseExpenseFxSnapshot(wire.cohorts[key as keyof typeof wire.cohorts].snapshot.expenses);
  for (const entry of snapshot.entries) {
    const baseline = { snapshot, expense_id: entry.state.id },
      d = expenseEditDesired(baseline),
      s = entry.state;
    expect(d.total).toBe(minorToDecimal(s.total_minor, s.currency_minor_unit));
    expect(d.exchange_rate).toBe(s.exchange_rate);
    expect(d.payers.map((p) => p.amount)).toEqual(
      s.payers.map((p) => minorToDecimal(p.amount_minor, s.currency_minor_unit))
    );
    if (s.split_mode === 'equal') expect(d.shares.every((p) => p.amount === null)).toBe(true);
    if (s.split_mode === 'ticket') expect(d.shares).toEqual([]);
    const input = {
      expense_id: s.id,
      desired: d,
      selection: { format: 'family.expense-fx-selection.v1', mode: 'preserve' } as const,
      publication: 'direct' as const,
      file_ids: snapshot.receipts.filter((r) => r.expense_id === s.id).map((r) => r.file_id),
      files: [],
    };
    expect(snapshotExpenseEditInput(input, baseline).desired).toEqual(d);
  }
});
it.each(['direct', 'propose'] as const)(
  'observes an existing record and retains one immutable %s edit attempt',
  async (publication) => {
    const { baseline, input, access } = fixture('wide_minor');
    input.desired.note = 'Edited note';
    ws.command.mockResolvedValue({ status: publication === 'direct' ? 'committed' : 'proposed' });
    const f = createSelectedFxExpenseEditSession(ws as never, controls, baseline),
      raw = { ...input, publication },
      p = f.submit(raw);
    expect(f.submit(raw)).toBe(p);
    await p;
    expect(ws.observe).toHaveBeenCalledExactlyOnceWith({
      expense_id: input.expense_id,
      desired: input.desired,
      selection: input.selection,
      file_ids: input.file_ids,
    });
    expect(ws.prepare).toHaveBeenCalledExactlyOnceWith(access, { operation_id: expect.any(String), publication });
    expect(ws.command).toHaveBeenCalledExactlyOnceWith({ exact: 'original' }, 'submit');
    expect(f.state()).toBe('complete');
  }
);
it.each(['expense', 'FX', 'receipts', 'scope', 'id'] as const)(
  'refuses a changed %s observation before preparing an edit',
  async (kind) => {
    const { baseline, input, access } = fixture(),
      wrong: any = structuredClone(access);
    if (kind === 'expense') wrong.payload.money.state.note = 'Other edit';
    if (kind === 'FX') wrong.payload.fx_state.revision = '999';
    if (kind === 'receipts') wrong.payload.receipts = [{ wrong: 'link' }];
    if (kind === 'scope') wrong.payload.money.scope.session_id = crypto.randomUUID();
    if (kind === 'id') wrong.payload.money.expense_id = crypto.randomUUID();
    ws.observe.mockResolvedValue(wrong);
    await expect(createSelectedFxExpenseEditSession(ws as never, controls, baseline).submit(input)).rejects.toThrow(
      /changed/
    );
    expect(ws.prepare).not.toHaveBeenCalled();
    expect(ws.command).not.toHaveBeenCalled();
  }
);
it.each(['observe', 'prepare', 'command'] as const)(
  'holds a failed %s without rebuilding or resending',
  async (step) => {
    const { baseline, input } = fixture();
    ws[step].mockImplementation(() => {
      throw Error('Lost attempt');
    });
    const f = createSelectedFxExpenseEditSession(ws as never, controls, baseline),
      p = f.submit(input);
    await expect(p).rejects.toThrow('Lost attempt');
    expect(f.submit(input)).toBe(p);
    await expect(f.submit({ ...input, desired: { ...input.desired, note: 'Changed' } })).rejects.toThrow();
    expect(ws[step]).toHaveBeenCalledOnce();
  }
);
it('holds an unknown result for explicit recovery', async () => {
  const { baseline, input } = fixture('three_decimal');
  ws.command.mockResolvedValue({ status: 'unknown' });
  const f = createSelectedFxExpenseEditSession(ws as never, controls, baseline);
  await f.submit(input);
  expect(f.state()).toBe('held');
});
it.each(['currency', 'rate', 'new-files', 'wrong-id'] as const)(
  'refuses %s input before opening command admission',
  async (kind) => {
    const { baseline, input } = fixture();
    const raw: any = structuredClone(input);
    if (kind === 'currency') raw.desired.currency_code = 'JPY';
    if (kind === 'rate') raw.desired.exchange_rate = '9';
    if (kind === 'new-files') raw.files = [new File(['receipt'], 'r.pdf')];
    if (kind === 'wrong-id') raw.expense_id = crypto.randomUUID();
    await expect(createSelectedFxExpenseEditSession(ws as never, controls, baseline).submit(raw)).rejects.toThrow();
    expect(controls.submit).not.toHaveBeenCalled();
  }
);
it('allows an explicit replacement selection but never infers it from a changed rate', () => {
  const { baseline, input } = fixture();
  const desired = { ...input.desired, currency_code: 'EUR', exchange_rate: '1.25' },
    selection = {
      format: 'family.expense-fx-selection.v1',
      mode: 'replace',
      source: { currency_code: 'EUR', minor_unit: 2 },
      target: { currency_code: 'USD', minor_unit: 2 },
      rate: '1.25000000',
      provenance: { kind: 'manual', effective_at: null },
    } as const;
  expect(snapshotExpenseEditInput({ ...input, desired, selection }, baseline).selection).toEqual(selection);
});
it.each(['read', 'write', 'FX', 'edit', 'source', 'native'] as const)('refuses closed %s qualification', (kind) => {
  const { baseline } = fixture();
  if (kind === 'source') config.source = 'https://production.invalid';
  else if (kind === 'native') config.native = true;
  else
    vi.stubEnv(
      {
        read: 'VITE_FAMILY_SETTLEMENT_READ_QUALIFICATION',
        write: 'VITE_FAMILY_EXPENSE_COMMAND_QUALIFICATION',
        FX: 'VITE_FAMILY_EXPENSE_FX_RECOVERY_QUALIFICATION',
        edit: 'VITE_FAMILY_COSTS_EXPENSE_EDIT_QUALIFICATION',
      }[kind],
      ''
    );
  expect(costsExpenseEditingQualified()).toBe(false);
  expect(() => createSelectedFxExpenseEditSession(ws as never, controls, baseline)).toThrow();
  expect(ws.observe).not.toHaveBeenCalled();
});
it('rechecks the view after an asynchronous observation', async () => {
  const { baseline, input, access } = fixture();
  ws.observe.mockImplementation(async () => {
    controls.check.mockImplementation(() => {
      throw Error('View ended');
    });
    return access;
  });
  await expect(createSelectedFxExpenseEditSession(ws as never, controls, baseline).submit(input)).rejects.toThrow(
    'View ended'
  );
  expect(ws.prepare).not.toHaveBeenCalled();
});
