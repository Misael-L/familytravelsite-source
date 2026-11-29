import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetOfflineTestDatabase } from '../../tests/helpers/offlineDb';
import { budgetApi } from '../api/client';
import { invalidateOfflineSession, offlineDb, reopenAnonymous, reopenForUser } from '../db/offlineDb';
import { setAuthed } from '../sync/authGate';
import { _resetNetworkMode } from '../sync/networkMode';
import { ReadSessionChanged } from '../sync/readSession';
import { budgetRepo } from './budgetRepo';

const oldAnswer = { balances: [], flows: [], settlements: [{ id: 31 }], finalBudgets: [], currency: 'EUR' };
const nextAnswer = { ...oldAnswer, settlements: [{ id: 99 }] };
const settled = <T>(task: Promise<T>) => task.then(
  value => ({ value, error: undefined }),
  error => ({ value: undefined, error }),
);

beforeEach(async () => {
  await reopenForUser(991701);
  await resetOfflineTestDatabase();
  setAuthed(true);
  _resetNetworkMode();
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
});

afterEach(async () => {
  vi.restoreAllMocks();
  for (const user of [991701, 991702]) {
    await reopenForUser(user);
    await resetOfflineTestDatabase();
  }
  await reopenAnonymous();
  setAuthed(false);
  _resetNetworkMode();
});

describe('settlement reads retain the original account cache', () => {
  it('refuses a late response after an account switch without writing into either account', async () => {
    let finish!: (value: typeof oldAnswer) => void;
    vi.spyOn(budgetApi, 'settlement').mockReturnValue(new Promise(resolve => { finish = resolve; }));
    const result = settled(budgetRepo.settlement(7, 'EUR'));
    await reopenForUser(991702);
    await resetOfflineTestDatabase();
    finish(oldAnswer);
    expect((await result).error).toBeInstanceOf(ReadSessionChanged);
    expect(await offlineDb.budgetSettlements.get(7)).toBeUndefined();
    await reopenForUser(991701);
    expect(await offlineDb.budgetSettlements.get(7)).toBeUndefined();
  });

  it('cannot use the next account cache when the original request fails at the network', async () => {
    let fail!: (error: unknown) => void;
    vi.spyOn(budgetApi, 'settlement').mockReturnValue(new Promise((_resolve, reject) => { fail = reject; }));
    const result = settled(budgetRepo.settlement(7, 'EUR'));
    await reopenForUser(991702);
    await resetOfflineTestDatabase();
    await offlineDb.budgetSettlements.put({ tripId: 7, base: 'EUR', settlement: nextAnswer });
    fail({ isAxiosError: true });
    const outcome = await result;
    expect(outcome.error).toBeInstanceOf(ReadSessionChanged);
    expect(outcome.value).toBeUndefined();
    expect((await offlineDb.budgetSettlements.get(7))?.settlement).toEqual(nextAnswer);
  });

  it('refuses a response from the previous session even if the same database remains selected', async () => {
    let finish!: (value: typeof oldAnswer) => void;
    vi.spyOn(budgetApi, 'settlement').mockReturnValue(new Promise(resolve => { finish = resolve; }));
    const result = settled(budgetRepo.settlement(7, 'EUR'));
    invalidateOfflineSession();
    finish(oldAnswer);
    expect((await result).error).toBeInstanceOf(ReadSessionChanged);
    expect(await offlineDb.budgetSettlements.get(7)).toBeUndefined();
  });

  it('does not substitute cached balances for a live permission refusal', async () => {
    await offlineDb.budgetSettlements.put({ tripId: 7, base: 'EUR', settlement: oldAnswer });
    const refusal = { isAxiosError: true, response: { status: 403 } };
    vi.spyOn(budgetApi, 'settlement').mockRejectedValue(refusal);
    await expect(budgetRepo.settlement(7, 'EUR')).rejects.toBe(refusal);
  });
});
