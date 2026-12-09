import type { ExactExpenseDesired } from '@family/backend/lib/costs/expenseContract';
import { beforeEach, expect, it, vi } from 'vitest';
import { createSelectedNewExpenseFormSession, type SelectedExpenseFormInput } from './selectedNewExpenseFormSession';
const expense = '00000000-0000-4000-8000-000000000001',
  receipt = '00000000-0000-4000-8000-000000000002';
const desired: ExactExpenseDesired = {
  format: 'family.expense-aggregate.v1',
  name: 'Lunch',
  category: 'food',
  currency_code: 'USD',
  total: '0.30',
  expense_date: null,
  note: null,
  reservation_id: null,
  exchange_rate: '1',
  split_mode: 'unallocated',
  shares: [],
  payers: [],
  items: [],
};
const bundle = {
  observe: vi.fn(),
  prepare: vi.fn(),
  command: vi.fn(),
  retainedUploads: { retain: vi.fn(), register: vi.fn(), prepare: vi.fn(), submit: vi.fn() },
};
const plain = { observe: vi.fn(), prepare: vi.fn(), command: vi.fn() };
const controls = {
  plain,
  trip: crypto.randomUUID(),
  ready: vi.fn(),
  check: vi.fn(),
  beforeRetain: vi.fn(),
  submit: vi.fn(),
};
const input = (extra: Partial<SelectedExpenseFormInput> = {}): SelectedExpenseFormInput => ({
  expense_id: expense,
  desired: structuredClone(desired),
  file_ids: [],
  files: [],
  publication: 'direct',
  ...extra,
});
const form = () => createSelectedNewExpenseFormSession(bundle as never, controls as never);
beforeEach(() => {
  vi.resetAllMocks();
  controls.submit.mockImplementation((work) => work());
  plain.observe.mockResolvedValue({ state: null });
  plain.prepare.mockReturnValue({ original: 'plain' });
  plain.command.mockResolvedValue({ status: 'committed' });
  bundle.observe.mockResolvedValue({ state: null });
  bundle.prepare.mockReturnValue({ original: 'bundle' });
  bundle.command.mockResolvedValue({ status: 'proposed' });
  bundle.retainedUploads.submit.mockResolvedValue({ status: 'committed' });
});
it('uses the plain exact create command when there are no receipts', async () => {
  const f = form(),
    i = input();
  expect(await f.submit(i)).toEqual({ status: 'committed' });
  expect(plain.prepare).toHaveBeenCalledWith(
    { state: null },
    expect.objectContaining({
      action: 'create',
      desired: i.desired,
      publication: 'direct',
      operation_id: expect.any(String),
    })
  );
  expect(bundle.observe).not.toHaveBeenCalled();
  expect(bundle.retainedUploads.retain).not.toHaveBeenCalled();
  expect(f.state()).toBe('complete');
});
it('uses registered receipts without uploading bytes', async () => {
  const f = form();
  await f.submit(input({ file_ids: [receipt], publication: 'propose' }));
  expect(bundle.observe).toHaveBeenCalledWith(expect.objectContaining({ file_ids: [receipt], expense_id: expense }));
  expect(bundle.prepare).toHaveBeenCalledWith({ state: null }, expect.objectContaining({ publication: 'propose' }));
  expect(plain.command).not.toHaveBeenCalled();
  expect(bundle.retainedUploads.retain).not.toHaveBeenCalled();
});
it('retains the frozen original before registration, preparation and one submit', async () => {
  const events: string[] = [];
  controls.beforeRetain.mockImplementation(async () => {
    events.push('fence');
  });
  for (const action of ['retain', 'register', 'prepare', 'submit'] as const)
    bundle.retainedUploads[action].mockImplementation(async () => {
      events.push(action);
      return { status: 'committed' };
    });
  const f = form(),
    file = new File(['receipt'], 'receipt.png', { type: 'image/png' }),
    i = input({ files: [file] });
  const a = f.submit(i),
    b = f.submit(i);
  expect(a).toBe(b);
  i.desired.total = '900';
  i.files.length = 0;
  await a;
  expect(events).toEqual(['fence', 'retain', 'register', 'prepare', 'submit']);
  const saved = bundle.retainedUploads.retain.mock.calls[0][0];
  expect(saved.desired.total).toBe('0.30');
  expect(saved.files).toEqual([file]);
  for (const action of ['register', 'prepare', 'submit'] as const)
    expect(bundle.retainedUploads[action]).toHaveBeenCalledExactlyOnceWith(saved.selection_id);
  expect(saved.query).toEqual(expect.objectContaining({ expense_id: expense, publication: 'direct' }));
});
it.each(['plain', 'registered'] as const)('refuses overwriting an existing expense through %s', async (kind) => {
  (kind === 'plain' ? plain : bundle).observe.mockResolvedValue({ state: { id: expense } });
  await expect(form().submit(input({ file_ids: kind === 'plain' ? [] : [receipt] }))).rejects.toThrow();
  expect(plain.prepare).not.toHaveBeenCalled();
  expect(bundle.prepare).not.toHaveBeenCalled();
});
it.each(['retain', 'register', 'prepare', 'submit'] as const)(
  'holds a failed %s attempt without replay or changed replacement',
  async (action) => {
    bundle.retainedUploads[action].mockRejectedValue(new Error('Lost reply'));
    const f = form(),
      i = input({ files: [new File(['x'], 'r.pdf')] });
    const a = f.submit(i);
    await expect(a).rejects.toThrow('Lost reply');
    expect(f.state()).toBe('held');
    expect(f.submit(i)).toBe(a);
    await expect(f.submit(i)).rejects.toThrow('Lost reply');
    await expect(f.submit({ ...i, desired: { ...i.desired, total: '1.00' } })).rejects.toThrow();
    expect(bundle.retainedUploads[action]).toHaveBeenCalledOnce();
  }
);
it('refuses mixing existing receipt IDs with new bytes before retaining either', async () => {
  await expect(form().submit(input({ file_ids: [receipt], files: [new File(['x'], 'r.pdf')] }))).rejects.toThrow();
  expect(bundle.retainedUploads.retain).not.toHaveBeenCalled();
  expect(bundle.command).not.toHaveBeenCalled();
});
it('refuses a changed File object even if its displayed name and bytes match', async () => {
  const f = form(),
    i = input({ files: [new File(['x'], 'r.pdf')] });
  await f.submit(i);
  await expect(f.submit({ ...i, files: [new File(['x'], 'r.pdf')] })).rejects.toThrow();
  expect(bundle.retainedUploads.submit).toHaveBeenCalledOnce();
});
it('checks the current lifetime before entering any command or upload', async () => {
  const f = form();
  controls.check.mockImplementation(() => {
    throw Error('Retired');
  });
  await expect(f.submit(input())).rejects.toThrow('Retired');
  expect(controls.submit).not.toHaveBeenCalled();
});
it('keeps an unknown result held rather than treating it as saved', async () => {
  plain.command.mockResolvedValue({ status: 'unknown' });
  const f = form();
  await f.submit(input());
  expect(f.state()).toBe('held');
});
