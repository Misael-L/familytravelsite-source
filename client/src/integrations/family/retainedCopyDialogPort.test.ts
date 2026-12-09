import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import newWire from '../../../../family-backend/tests/removalCopyCancellationSqlFixture.json';
import oldWire from '../../../../family-backend/tests/tripPlanningCopySqlFixture.json';
import { createRetainedPlannerRow } from './creationIntentQueue';
import { removalCopyOriginalUrl } from './removalCopyOriginal';
import { removalAwareCopyDialogPort as port } from './retainedCopyDialogPort';
import { tripPlanningCopyOriginalUrl } from './tripPlanningCopyOriginal';
const mocks = vi.hoisted(() => ({
  old: vi.fn(),
  fresh: vi.fn(),
  oldRead: vi.fn(),
  newRead: vi.fn(),
  oldWithdraw: vi.fn(),
  newWithdraw: vi.fn(),
}));
vi.mock('./authenticatedTripPlanningCopyWorkspace', () => ({
  createAuthenticatedTripPlanningCopyWorkspace: (...a: unknown[]) => mocks.old(...a),
}));
vi.mock('./authenticatedRemovalCopyWorkspace', () => ({
  createAuthenticatedRemovalCopyWorkspace: (...a: unknown[]) => mocks.fresh(...a),
}));
vi.mock('./tripPlanningCopyJournal', async (load) => ({
  ...(await load<object>()),
  readTripPlanningCopyJournal: (...a: unknown[]) => mocks.oldRead(...a),
  withdrawPreparedTripPlanningCopy: (...a: unknown[]) => mocks.oldWithdraw(...a),
}));
vi.mock('./removalCopyJournal', async (load) => ({
  ...(await load<object>()),
  readRemovalCopyJournal: (...a: unknown[]) => mocks.newRead(...a),
  withdrawPreparedRemovalCopy: (...a: unknown[]) => mocks.newWithdraw(...a),
}));
const old = oldWire.records.original,
  fresh = newWire.records.committed_original;
const entry = (p: any, q: any) => {
  const row = createRetainedPlannerRow(p.command.operation_id, 31, q(p), p, []);
  return { id: p.command.operation_id, state: 'pending', proof: null, row, row_sha256: '0'.repeat(64) } as any;
};
const a = entry(old, tripPlanningCopyOriginalUrl),
  b = entry(fresh, removalCopyOriginalUrl),
  repo = {} as any,
  env = {} as any,
  owner = { assertCurrent: vi.fn() } as any;
beforeEach(() => {
  vi.clearAllMocks();
  mocks.old.mockResolvedValue('old');
  mocks.fresh.mockResolvedValue('new');
  mocks.oldRead.mockResolvedValue({ entries: [a] });
  mocks.newRead.mockResolvedValue({ entries: [b] });
});
afterEach(() => vi.restoreAllMocks());
it('new work uses v2 and saved v1 uses only its original protocol without rewriting bytes', async () => {
  const before = JSON.stringify(a);
  expect(await port.open(repo, env, 31)).toBe('new');
  expect(await port.open(repo, env, 31, a)).toBe('old');
  expect(await port.open(repo, env, 31, b)).toBe('new');
  expect(JSON.stringify(a)).toBe(before);
  expect(mocks.old).toHaveBeenCalledExactlyOnceWith(repo, env, 31);
  expect(port.removalHistory?.(a)).toBe(false);
  expect(port.removalHistory?.(b)).toBe(true);
});
it('refused v2 never invokes v1 fallback', async () => {
  mocks.fresh.mockRejectedValue(Error('Refused'));
  await expect(port.open(repo, env, 31)).rejects.toThrow();
  expect(mocks.old).not.toHaveBeenCalled();
});
it('invalid saved format refuses before either transport', async () => {
  const bad = structuredClone(a);
  bad.row.body.format = 'unknown';
  await expect(async () => port.open(repo, env, 31, bad)).rejects.toThrow();
  expect(mocks.old).not.toHaveBeenCalled();
  expect(mocks.fresh).not.toHaveBeenCalled();
});
it('reads both validated journals and withdraws in the original domain', async () => {
  expect(await port.read(owner)).toEqual([a, b]);
  await port.withdraw(owner, a);
  await port.withdraw(owner, b);
  expect(mocks.oldWithdraw).toHaveBeenCalledExactlyOnceWith(owner, a);
  expect(mocks.newWithdraw).toHaveBeenCalledExactlyOnceWith(owner, b);
});
it('duplicate original IDs refuse the combined selector', async () => {
  mocks.newRead.mockResolvedValue({ entries: [a] });
  await expect(port.read(owner)).rejects.toThrow();
});
