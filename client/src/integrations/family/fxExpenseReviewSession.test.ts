import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fxReviewFixture } from '../../../tests/helpers/familyFxReview';
import { createFxExpenseReviewSession } from './fxExpenseReviewSession';
vi.mock('./legacy/data/supabase/env', () => ({ getSupabaseUrl: () => 'http://127.0.0.1:58071' }));
beforeEach(() => {
  vi.stubEnv('VITE_FAMILY_EXPENSE_READ_QUALIFICATION', 'local-v5');
  vi.stubEnv('VITE_FAMILY_EXPENSE_COMMAND_QUALIFICATION', 'local-original-v1');
  vi.stubEnv('VITE_FAMILY_EXPENSE_FX_RECOVERY_QUALIFICATION', 'local-original-v1');
});
afterEach(() => vi.unstubAllEnvs());
it.each(
  [false, true].flatMap((deletion) =>
    ['approved', 'rejected'].map((label) => ({ deletion, label: label as 'approved' | 'rejected' }))
  )
)(
  'decides $label deletion=$deletion using the observed SDK access and one frozen original',
  async ({ deletion, label }) => {
    const f = fxReviewFixture(label),
      view = createFxExpenseReviewSession(f.workspace, () => {});
    const rows = await view.list(),
      selection = await view.select(rows.find((r) => r.deletion === deletion)!);
    const port = deletion ? f.removals.port : f.changes.port;
    const result = await view.decide(selection, label === 'approved', null);
    expect(result.status).toBe('committed');
    expect(port.prepare.mock.calls[0][0]).toBe(selection.access);
    expect(Object.isFrozen(port.command.mock.calls[0][0].command)).toBe(true);
    expect(port.command).toHaveBeenCalledOnce();
    expect(view.held()).toBe(true);
    await expect(view.list()).rejects.toThrow(/original decision/);
    await expect(view.decide(selection, label !== 'approved', null)).rejects.toThrow(/original decision/);
  }
);
it('returns the same pending promise for a repeated choice, refusing a changed choice or note', async () => {
  const f = fxReviewFixture(),
    view = createFxExpenseReviewSession(f.workspace, () => {});
  const selection = await view.select((await view.list())[0]);
  let finish: (v: any) => void = () => {};
  f.changes.port.command.mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      })
  );
  const first = view.decide(selection, true, 'Exact decision'),
    duplicate = view.decide(selection, true, 'Exact decision');
  expect(duplicate).toBe(first);
  await expect(view.decide(selection, false, 'Exact decision')).rejects.toThrow();
  await expect(view.decide(selection, true, 'Changed')).rejects.toThrow();
  expect(f.changes.port.prepare).toHaveBeenCalledOnce();
  expect(f.changes.port.prepare.mock.results[0].value.command.note).toBe('Exact decision');
  await Promise.resolve();
  finish({ status: 'unknown' });
  await first;
  expect(f.changes.port.command).toHaveBeenCalledOnce();
});
it('keeps a lost decision held without a second prepare, retry, cancellation or list', async () => {
  const f = fxReviewFixture(),
    view = createFxExpenseReviewSession(f.workspace, () => {});
  const selected = await view.select((await view.list())[0]);
  f.changes.port.command.mockRejectedValue(Error('Lost reply'));
  await expect(view.decide(selected, true, null)).rejects.toThrow('Lost reply');
  await expect(view.decide(selected, true, null)).rejects.toThrow('Lost reply');
  await expect(view.list()).rejects.toThrow();
  view.close();
  expect(f.changes.port.command).toHaveBeenCalledOnce();
  expect(f.changes.port.command.mock.calls[0][1]).toBe('submit');
});
it.each(['permission', 'admission', 'resolved', 'utf8', 'unobserved'])(
  'refuses %s before preparing a command',
  async (kind) => {
    const f = fxReviewFixture(),
      view = createFxExpenseReviewSession(f.workspace, () => {});
    if (kind === 'permission') f.changes.access.payload.can_review = false;
    if (kind === 'admission') f.changes.access.admission.commands = false;
    if (kind === 'resolved') f.changes.access.payload.resolution = 'approved';
    const selected = await view.select((await view.list())[0]);
    await expect(
      view.decide(kind === 'unobserved' ? { ...selected } : selected, true, kind === 'utf8' ? '😀'.repeat(5001) : null)
    ).rejects.toThrow();
    expect(f.changes.port.prepare).not.toHaveBeenCalled();
    expect(view.held()).toBe(false);
  }
);
it('refuses mismatched proposal hashes and late details after the private view ends', async () => {
  const f = fxReviewFixture(),
    view = createFxExpenseReviewSession(f.workspace, () => {}),
    row = (await view.list())[0];
  await expect(view.select({ ...row, command_sha256: '0'.repeat(64) })).rejects.toThrow(/changed/);
  let finish: (v: any) => void = () => {};
  f.changes.remote.detail.mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      })
  );
  const pending = view.select(row);
  f.retire();
  finish(f.changes.access);
  await expect(pending).rejects.toThrow();
  expect(view.current()).toBe(false);
});
it('suppresses a late decision result after its view ends', async () => {
  const f = fxReviewFixture(),
    view = createFxExpenseReviewSession(f.workspace, () => {}),
    selected = await view.select((await view.list())[0]);
  let finish: (v: any) => void = () => {};
  f.changes.port.command.mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      })
  );
  const pending = view.decide(selected, true, null);
  await Promise.resolve();
  view.close();
  finish({ status: 'unknown' });
  await expect(pending).rejects.toThrow();
  expect(f.close).toHaveBeenCalled();
});
it.each(['decision', 'operation'])('refuses an inconsistent %s acknowledgement', async (kind) => {
  const f = fxReviewFixture(),
    view = createFxExpenseReviewSession(f.workspace, () => {}),
    selected = await view.select((await view.list())[0]);
  const ack = structuredClone(f.changes.records.save_approved_ack);
  if (kind === 'decision') ack.decision = 'rejected';
  else ack.operation_id = crypto.randomUUID();
  f.changes.port.command.mockResolvedValue({ status: 'committed', outcome: { acknowledgement: ack } } as never);
  await expect(view.decide(selected, true, null)).rejects.toThrow();
  expect(view.held()).toBe(true);
});
it('keeps ordinary sources closed before reading or preparing', async () => {
  vi.stubEnv('VITE_FAMILY_EXPENSE_FX_RECOVERY_QUALIFICATION', '');
  const f = fxReviewFixture(),
    view = createFxExpenseReviewSession(f.workspace, () => {});
  await expect(view.list()).rejects.toThrow();
  expect(f.changes.port.list).not.toHaveBeenCalled();
});
