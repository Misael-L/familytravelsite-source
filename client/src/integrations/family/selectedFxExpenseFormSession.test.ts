import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fxExpenseFormDesired as fxDesired } from '../../../tests/helpers/familyExpenseFx';
import { fxExpenseFormInput } from './fxExpenseFormInput';
import { createSelectedFxExpenseFormSession, type SelectedFxExpenseFormInput } from './selectedFxExpenseFormSession';
vi.mock('./legacy/data/supabase/env', () => ({ getSupabaseUrl: () => 'http://127.0.0.1:58071' }));
const workspace = {
  observe: vi.fn(),
  prepare: vi.fn(),
  command: vi.fn(),
  retainedUploads: { retain: vi.fn(), register: vi.fn(), prepare: vi.fn(), submit: vi.fn() },
};
const controls = {
  trip: '11111111-1111-4111-8111-111111111111',
  beforeRetain: vi.fn(),
  ready: vi.fn(),
  check: vi.fn(),
  submit: vi.fn(),
};
const input = (): SelectedFxExpenseFormInput =>
  fxExpenseFormInput({
    expense_id: crypto.randomUUID(),
    desired: structuredClone(fxDesired),
    currencies: [
      { code: 'EUR', minorUnit: 2 },
      { code: 'USD', minorUnit: 2 },
    ],
    target: { code: 'USD', minorUnit: 2 },
    effectiveTime: '',
    publication: 'direct',
    file_ids: [],
    files: [],
  });
const form = () => createSelectedFxExpenseFormSession(workspace as never, controls);
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv('VITE_FAMILY_EXPENSE_READ_QUALIFICATION', 'local-v5');
  vi.stubEnv('VITE_FAMILY_EXPENSE_COMMAND_QUALIFICATION', 'local-original-v1');
  vi.stubEnv('VITE_FAMILY_EXPENSE_FX_RECOVERY_QUALIFICATION', 'local-original-v1');
  controls.submit.mockImplementation((work) => work());
  workspace.observe.mockResolvedValue({ payload: { money: { state: null } } });
  workspace.prepare.mockReturnValue({ exact: 'original' });
  workspace.command.mockResolvedValue({ status: 'committed' });
  controls.beforeRetain.mockResolvedValue(undefined);
  for (const f of Object.values(workspace.retainedUploads)) f.mockResolvedValue({ status: 'committed' });
});
afterEach(() => vi.unstubAllEnvs());
it.each(['direct', 'propose'] as const)(
  'observes and submits one exact %s FX intent through the owned lease',
  async (publication) => {
    const f = form(),
      raw = { ...input(), publication };
    workspace.command.mockResolvedValue({ status: publication === 'direct' ? 'committed' : 'proposed' });
    raw.file_ids = [crypto.randomUUID()];
    const pending = f.submit(raw);
    expect(f.submit(raw)).toBe(pending);
    expect((await pending).status).toBe(publication === 'direct' ? 'committed' : 'proposed');
    expect(workspace.observe).toHaveBeenCalledExactlyOnceWith({
      expense_id: raw.expense_id,
      desired: raw.desired,
      selection: raw.selection,
      file_ids: raw.file_ids,
    });
    expect(workspace.prepare).toHaveBeenCalledWith(
      { payload: { money: { state: null } } },
      { operation_id: expect.any(String), publication }
    );
    expect(workspace.command).toHaveBeenCalledExactlyOnceWith({ exact: 'original' }, 'submit');
    expect(f.state()).toBe('complete');
  }
);
it('snapshots the entire draft before an asynchronous observation', async () => {
  const f = form(),
    raw = input();
  const pending = f.submit(raw);
  raw.desired.total = '900';
  if (raw.selection.mode === 'replace') raw.selection = { ...raw.selection, rate: '9' };
  await pending;
  expect(workspace.observe.mock.calls[0][0].desired.total).toBe('10.01');
  expect(workspace.observe.mock.calls[0][0].selection.rate).toBe('1.25');
});
it.each(['observe', 'prepare', 'command'] as const)(
  'holds a failed %s without rebuilding or retrying its original',
  async (step) => {
    workspace[step].mockImplementation(() => {
      throw Error('Lost FX result');
    });
    const f = form(),
      raw = input(),
      pending = f.submit(raw);
    await expect(pending).rejects.toThrow('Lost FX result');
    expect(f.state()).toBe('held');
    expect(f.submit(raw)).toBe(pending);
    await expect(f.submit({ ...raw, publication: 'propose' })).rejects.toThrow();
    expect(workspace[step]).toHaveBeenCalledOnce();
  }
);
it('keeps an unknown result held rather than reporting a saved expense', async () => {
  workspace.command.mockResolvedValue({ status: 'unknown' });
  const f = form();
  await f.submit(input());
  expect(f.state()).toBe('held');
});
it('refuses overwriting an existing expense through the new-expense form', async () => {
  workspace.observe.mockResolvedValue({ payload: { money: { state: { id: 'existing' } } } });
  await expect(form().submit(input())).rejects.toThrow();
  expect(workspace.prepare).not.toHaveBeenCalled();
});
it('refuses mixed receipts and closed qualification before command admission', async () => {
  const f = form(),
    raw = input();
  await expect(
    f.submit({ ...raw, files: [new File(['x'], 'r.pdf')], file_ids: [crypto.randomUUID()] })
  ).rejects.toThrow();
  expect(controls.submit).not.toHaveBeenCalled();
  vi.stubEnv('VITE_FAMILY_EXPENSE_FX_RECOVERY_QUALIFICATION', '');
  await expect(f.submit(raw)).rejects.toThrow();
  expect(workspace.observe).not.toHaveBeenCalled();
});
it('refuses a changed source lifetime after the observation and before preparing anything', async () => {
  workspace.observe.mockImplementation(async () => {
    controls.check.mockImplementation(() => {
      throw Error('Retired');
    });
    return { payload: { money: { state: null } } };
  });
  await expect(form().submit(input())).rejects.toThrow('Retired');
  expect(workspace.prepare).not.toHaveBeenCalled();
});

it.each(['direct', 'propose'] as const)(
  'retains and saves %s receipt bytes through the same frozen FX attempt',
  async (publication) => {
    const f = form(),
      raw = { ...input(), publication, files: [new File(['%PDF-one'], 'r.pdf', { type: 'application/pdf' })] };
    workspace.retainedUploads.submit.mockResolvedValue({ status: publication === 'direct' ? 'committed' : 'proposed' });
    const p = f.submit(raw);
    expect(f.submit(raw)).toBe(p);
    await p;
    const held = workspace.retainedUploads.retain.mock.calls[0][0],
      id = held.selection_id;
    expect(held).toEqual({
      selection_id: id,
      query: {
        trip_id: controls.trip,
        expense_id: raw.expense_id,
        currency_code: raw.desired.currency_code,
        reservation_id: raw.desired.reservation_id,
        publication,
      },
      desired: raw.desired,
      fx_selection: raw.selection,
      files: raw.files,
    });
    expect(workspace.retainedUploads.register).toHaveBeenCalledExactlyOnceWith(id);
    expect(workspace.retainedUploads.prepare).toHaveBeenCalledExactlyOnceWith(id);
    expect(workspace.retainedUploads.submit).toHaveBeenCalledExactlyOnceWith(id);
    expect(controls.beforeRetain).toHaveBeenCalledOnce();
    expect(workspace.observe).not.toHaveBeenCalled();
    expect(workspace.command).not.toHaveBeenCalled();
    expect(f.state()).toBe('complete');
  }
);
it.each(['beforeRetain', 'retain', 'register', 'prepare', 'submit'] as const)(
  'holds failed receipt %s without repeating an earlier stage',
  async (step) => {
    const fn = step === 'beforeRetain' ? controls.beforeRetain : workspace.retainedUploads[step];
    fn.mockRejectedValue(Error('Lost receipt progress'));
    const f = form(),
      raw = { ...input(), files: [new File(['bytes'], 'r.pdf')] },
      p = f.submit(raw);
    await expect(p).rejects.toThrow('Lost receipt progress');
    expect(f.submit(raw)).toBe(p);
    expect(f.state()).toBe('held');
    expect(fn).toHaveBeenCalledOnce();
    await expect(f.submit({ ...raw, selection: { ...raw.selection, rate: '8' } } as never)).rejects.toThrow();
  }
);
it.each(['retain', 'register', 'prepare'] as const)(
  'stops after receipt %s when the view lifetime ends',
  async (step) => {
    workspace.retainedUploads[step].mockImplementation(async () => {
      controls.check.mockImplementation(() => {
        throw Error('View ended');
      });
      return { status: 'retained' };
    });
    await expect(form().submit({ ...input(), files: [new File(['bytes'], 'r.pdf')] })).rejects.toThrow('View ended');
    expect(workspace.retainedUploads.submit).not.toHaveBeenCalled();
  }
);
it('freezes receipt array and provenance before asynchronous retention', async () => {
  const f = form(),
    file = new File(['bytes'], 'r.pdf'),
    raw = { ...input(), files: [file] },
    p = f.submit(raw);
  raw.files.length = 0;
  raw.desired.total = '900';
  if (raw.selection.mode === 'replace') raw.selection = { ...raw.selection, rate: '9' };
  await p;
  expect(workspace.retainedUploads.retain.mock.calls[0][0]).toMatchObject({
    files: [file],
    desired: { total: '10.01' },
    fx_selection: { rate: '1.25' },
  });
});
