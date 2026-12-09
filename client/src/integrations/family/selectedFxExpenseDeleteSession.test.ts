import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { deleteBaseline, expenseDeleteModel } from '../../../tests/helpers/expenseDeleteModel';
import { costsExpenseDeletionQualified } from './costsExpenseDeletionQualification';
import { assertExpenseDeleteObservation, createSelectedFxExpenseDeleteSession } from './selectedFxExpenseDeleteSession';
let m: ReturnType<typeof expenseDeleteModel>;
beforeEach(() => {
  for (const [k, v] of Object.entries({
    VITE_SUPABASE_URL: 'http://127.0.0.1:58071',
    VITE_FAMILY_EXPENSE_READ_QUALIFICATION: 'local-v5',
    VITE_FAMILY_EXPENSE_COMMAND_QUALIFICATION: 'local-original-v1',
    VITE_FAMILY_EXPENSE_FX_RECOVERY_QUALIFICATION: 'local-original-v1',
    VITE_FAMILY_PAYMENT_RECOVERY_QUALIFICATION: 'local-original-v1',
    VITE_FAMILY_SETTLEMENT_READ_QUALIFICATION: 'local-complete-v1',
    VITE_FAMILY_COSTS_EXPENSE_DELETE_QUALIFICATION: 'local-exact-v1',
  }))
    vi.stubEnv(k, v);
  m = expenseDeleteModel();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});
it.each(['direct', 'propose'] as const)(
  'reviews %s without dispatch and confirms one frozen original',
  async (publication) => {
    const draft = m.draft(),
      review = draft.review(publication);
    expect(draft.review(publication)).toBe(review);
    const original = await review;
    expect(m.model().attempts).toHaveLength(0);
    expect(Object.isFrozen(original.command.context)).toBe(true);
    const promise = draft.submit();
    expect(draft.submit()).toBe(promise);
    const result = await promise;
    expect(result.status).toBe(publication === 'direct' ? 'committed' : 'proposed');
    expect(draft.state()).toBe('complete');
    expect(m.model().attempts).toEqual([original]);
    expect(original.command.action).toBe('delete');
  }
);
it('cannot dispatch before review', async () => {
  await expect(m.draft().submit()).rejects.toThrow();
  expect(m.model().attempts).toHaveLength(0);
});
it('refuses changing publication after a captured review', async () => {
  const draft = m.draft();
  await draft.review('direct');
  await expect(draft.review('propose')).rejects.toThrow();
  expect(m.model().reviews).toHaveLength(1);
});
it.each(['unknown', 'none', 'cancelled', 'rejected'] as const)(
  'handles %s without rebuilding or sending again',
  async (status) => {
    m = expenseDeleteModel({ status });
    const draft = m.draft();
    await draft.review('direct');
    const result = draft.submit();
    await result;
    expect(draft.state()).toBe(status === 'unknown' || status === 'none' ? 'held' : 'complete');
    expect(draft.submit()).toBe(result);
    expect(m.model().attempts).toHaveLength(1);
  }
);
it('holds a failed confirmation and preserves its first promise', async () => {
  m = expenseDeleteModel({ fail: true });
  const draft = m.draft();
  await draft.review('direct');
  const promise = draft.submit();
  await expect(promise).rejects.toThrow();
  expect(draft.submit()).toBe(promise);
  expect(m.model().attempts).toHaveLength(1);
});
it.each(['scope', 'trip', 'money', 'fx', 'receipts'] as const)(
  'refuses changed %s before preparing or dispatching',
  async (kind) => {
    const raw = structuredClone(m.access.payload);
    if (kind === 'scope') raw.money.scope.session_id = crypto.randomUUID();
    if (kind === 'trip') raw.money.observation.trip_revision++;
    if (kind === 'money' && raw.money.state) raw.money.state.name = 'Changed expense';
    if (kind === 'fx') raw.fx_state = { ...raw.fx_state, rate: '2' };
    if (kind === 'receipts')
      raw.receipts.push({
        expense_id: m.baseline.expense_id,
        file_id: crypto.randomUUID(),
        attached_at: '2026-01-01T00:00:00.000000Z',
      });
    expect(() => assertExpenseDeleteObservation(raw, m.baseline)).toThrow();
    vi.spyOn(m.workspace.deletion, 'observe').mockResolvedValue({ ...m.access, payload: raw });
    const prepare = vi.spyOn(m.workspace.deletion, 'prepare'),
      draft = m.draft();
    await expect(draft.review('direct')).rejects.toThrow();
    expect(prepare).not.toHaveBeenCalled();
    expect(m.model().attempts).toHaveLength(0);
  }
);
it.each(['review', 'confirmation'] as const)('refuses a retired owner before %s', async (stage) => {
  const draft = m.draft();
  if (stage === 'confirmation') await draft.review('direct');
  m.close();
  await expect(stage === 'review' ? draft.review('direct') : draft.submit()).rejects.toThrow();
  expect(m.model().attempts).toHaveLength(0);
});
it('rejects direct removal when only proposal authority is observed', async () => {
  m = expenseDeleteModel({ proposeOnly: true });
  const draft = m.draft();
  await expect(draft.review('direct')).rejects.toThrow();
  expect(m.model().attempts).toHaveLength(0);
});
it('does not replace a failed review', async () => {
  const observe = vi.spyOn(m.workspace.deletion, 'observe').mockRejectedValue(Error('No read'));
  const draft = m.draft(),
    p = draft.review('direct');
  await expect(p).rejects.toThrow();
  expect(draft.review('direct')).toBe(p);
  expect(observe).toHaveBeenCalledOnce();
  await expect(draft.submit()).rejects.toThrow();
});
it.each([
  'VITE_FAMILY_COSTS_EXPENSE_DELETE_QUALIFICATION',
  'VITE_FAMILY_SETTLEMENT_READ_QUALIFICATION',
  'VITE_FAMILY_EXPENSE_FX_RECOVERY_QUALIFICATION',
] as const)('keeps deletion closed without %s', (key) => {
  vi.stubEnv(key, '');
  expect(costsExpenseDeletionQualified()).toBe(false);
  expect(() => m.draft()).toThrow();
});
it('does not accept an empty or another-Trip baseline', () => {
  expect(() =>
    createSelectedFxExpenseDeleteSession(m.workspace, { ...m.controls, trip: crypto.randomUUID() }, m.baseline)
  ).toThrow();
  expect(() =>
    createSelectedFxExpenseDeleteSession(m.workspace, m.controls, { ...m.baseline, expense_id: crypto.randomUUID() })
  ).toThrow();
});
it('refuses a mismatched prepared operation', async () => {
  const prepare = m.workspace.deletion.prepare;
  vi.spyOn(m.workspace.deletion, 'prepare').mockImplementation((a, args) =>
    prepare(a, { ...args, operation_id: crypto.randomUUID() })
  );
  const draft = m.draft();
  await expect(draft.review('direct')).rejects.toThrow();
  await expect(draft.submit()).rejects.toThrow();
});
it('preserves exact wide baseline facts without repricing', () => {
  const raw = structuredClone(m.access.payload),
    s = raw.money.state;
  if (!s) throw Error('Fixture');
  s.total_minor = '9007199254740993';
  s.shares[0].effective_minor = s.total_minor;
  s.payers[0].amount_minor = s.total_minor;
  const baseline = deleteBaseline(raw);
  expect(baseline.snapshot.entries[0].state.total_minor).toBe('9007199254740993');
  expect(() => assertExpenseDeleteObservation(raw, baseline)).not.toThrow();
});

it.each(['before-confirm', 'after-click'] as const)(
  'refuses a changed financial head %s before dispatch',
  async (timing) => {
    let changed = false;
    const draft = createSelectedFxExpenseDeleteSession(
      m.workspace,
      {
        ...m.controls,
        ready: () => {
          if (changed) throw Error('Financial head changed');
        },
      },
      m.baseline
    );
    await draft.review('direct');
    if (timing === 'before-confirm') {
      changed = true;
      await expect(draft.submit()).rejects.toThrow('Financial head changed');
    } else {
      const result = draft.submit();
      changed = true;
      await expect(result).rejects.toThrow('Financial head changed');
    }
    expect(m.model().attempts).toHaveLength(0);
  }
);
