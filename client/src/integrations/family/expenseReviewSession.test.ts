import { parseExactExpenseState } from '@family/backend/lib/costs/expenseContract';
import type {
  ExpenseProposal,
  ExpenseReviewOutcome,
  ExpenseReviewReceipt,
} from '@family/backend/lib/costs/expenseReview';
import {
  parseExpenseReviewOriginal,
  type ExpenseReviewOriginal,
} from '@family/backend/lib/costs/expenseReviewClient';
import { parseExpenseSnapshot } from '@family/backend/lib/costs/expenseSnapshot';
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import wire from '../../../../family-backend/tests/expenseReviewFixture.json';
import expenseWire from '../../../../family-backend/tests/expenseSqlFixture.json';
import * as previous from '../../../tests/fixtures/originalCommandArchive-2ca4b3a';
import { resetOfflineTestDatabase } from '../../../tests/helpers/offlineDb';
import { resetAllStores } from '../../../tests/helpers/store';
import { installTestLocks } from '../../../tests/helpers/webLocks';
import { clearAll, offlineDb } from '../../db/offlineDb';
import {
  ORIGINAL_COMMAND_ARCHIVE_KEY as KEY,
  originalCommandDomains,
  originalCommandMetadata,
  originalCommandPending,
} from '../../db/originalCommandArchive';
import { installReadOnlySession } from '../../db/readOnlySession';
import { useTripStore } from '../../store/tripStore';
import { setAuthed } from '../../sync/authGate';
import { mutationQueue } from '../../sync/mutationQueue';
import { _resetNetworkMode, setForcedOffline } from '../../sync/networkMode';
import { acquireQueueLock } from '../../sync/queueLock';
import { installFamilyCommandRetention } from '../../sync/retainedCommand';
import { prepareRetainedWorkExport } from '../../sync/retainedRecovery';
import { captureWriteSession } from '../../sync/writeSession';
import { expenseReviewArchiveSnapshot, preserveExpenseReviewDecision } from './expenseReviewArchive';
import { expenseReviewOriginalUrl, expenseReviewQueue } from './expenseReviewOriginal';
import { ExpenseReviewSession, type ExpenseReviewEnvironment } from './expenseReviewSession';
import { FamilyFrontendRepository, type FamilySession } from './repository';

const env = vi.hoisted(() => ({ source: 'http://127.0.0.1:58071' }));
vi.mock('./legacy/data/supabase/env', () => ({ getSupabaseUrl: () => env.source }));
let original: ExpenseReviewOriginal,
  observed: ExpenseProposal,
  repo: FamilyFrontendRepository,
  actor: FamilySession,
  sid: string,
  disposed: boolean,
  status: ExpenseReviewOutcome['status'],
  stop: () => void;
const detail = vi.fn(),
  review = vi.fn(),
  outcome = vi.fn(),
  read = vi.fn(),
  publish = vi.fn(),
  complete = vi.fn(),
  discard = vi.fn();
const refresh = vi.fn<NonNullable<ExpenseReviewEnvironment['prepareCurrent']>>();
const auth = async () => ({ user_id: actor.userId, session_id: sid });
const row = () => offlineDb.mutationQueue.get(original.command.operation_id);
const metadata = () => offlineDb.syncMeta.get(KEY);
function receipt(): ExpenseReviewReceipt {
  const approved = original.command.accept;
  return {
    ...structuredClone(wire.receipt),
    decision: approved ? 'approved' : 'rejected',
    result: {
      ...structuredClone(wire.receipt.result),
      status: approved ? 'committed' : 'rejected',
      changed: approved,
      ...(approved
        ? {}
        : { trip_revision_after: null, expense_revision_after: null, expense_sha256_after: null }),
    },
  } as ExpenseReviewReceipt;
}
function currentOutcome(): ExpenseReviewOutcome {
  return {
    format: 'family.expense-review-outcome.v1',
    current_scope: { ...original.command.scope, session_id: sid },
    operation_id: original.command.operation_id,
    proposal_id: original.command.proposal_id,
    status,
    acknowledgement: status === 'committed' ? receipt() : null,
  };
}
function session(
  options: { observed?: boolean; refresh?: boolean; expected?: Awaited<ReturnType<typeof row>> } = {}
) {
  return new ExpenseReviewSession(
    repo,
    {
      source: () => env.source,
      disposed: () => disposed,
      ...(options.refresh === false ? {} : { prepareCurrent: refresh }),
    },
    original,
    {
      reviews: {
        list: async () => {
          throw Error('Unexpected list');
        },
        detail,
        review,
        outcome,
      },
      readCurrent: read,
      auth,
      observed: options.observed === false ? undefined : observed,
      expected: options.expected,
    }
  );
}
beforeEach(async () => {
  resetAllStores();
  await resetOfflineTestDatabase();
  installTestLocks();
  _resetNetworkMode();
  setAuthed(true);
  env.source = 'http://127.0.0.1:58071';
  vi.stubEnv('VITE_FAMILY_EXPENSE_READ_QUALIFICATION', 'local-v5');
  vi.stubEnv('VITE_FAMILY_EXPENSE_COMMAND_QUALIFICATION', 'local-original-v1');
  original = parseExpenseReviewOriginal({
    format: 'family.expense-review-intent.v1',
    source_url: env.source,
    command: wire.review,
    proposal: { ...wire.detail, native_controls: true },
  });
  observed = structuredClone(original.proposal);
  sid = original.command.scope.session_id;
  disposed = false;
  status = 'unknown';
  const scope = original.command.scope;
  actor = {
    userId: scope.user_id,
    familyId: scope.family_id,
    personId: scope.person_id,
    user: {
      username: 'Synthetic review',
      email: 'review@fixture.invalid',
      avatar_url: null,
      created_at: '2026-01-01',
    },
  };
  repo = new FamilyFrontendRepository(
    async () => actor,
    undefined,
    () => ({ source: env.source, userId: actor.userId, personId: actor.personId, familyId: actor.familyId })
  );
  await repo.session();
  useTripStore.setState({ trip: { id: (await repo.views()).ids.register('trip', scope.trip_id) } as never });
  detail.mockReset().mockImplementation(async () => structuredClone(observed));
  review.mockReset().mockImplementation(async (command) => {
    expect((await row())?.body).toEqual(original);
    expect(command).toEqual(original.command);
    status = 'committed';
    return receipt();
  });
  outcome.mockReset().mockImplementation(async (_c, cancel) => {
    if (cancel && status === 'unknown') status = 'cancelled';
    return currentOutcome();
  });
  read.mockReset().mockImplementation(async () =>
    parseExpenseSnapshot({
      format: 'family.expense-snapshot.v1',
      scope: { ...scope, session_id: sid },
      trip_revision: 1,
      collection_revision: '17',
      trip_currency_code: 'USD',
      counts: { expenses: 0, shares: 0, payers: 0, items: 0, item_participants: 0 },
      entries: [],
      complete: true,
      admission: { commands: false, native_controls: false },
    })
  );
  publish.mockReset();
  complete.mockReset();
  discard.mockReset();
  refresh.mockReset().mockImplementation(async (_snapshot, _o, guard) => {
    expect(await row()).toBeDefined();
    await guard.check();
    return { publish, complete, discard };
  });
  stop = installFamilyCommandRetention();
});
afterEach(async () => {
  stop();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  _resetNetworkMode();
  setAuthed(false);
  await resetOfflineTestDatabase();
});

it.each([true, false])(
  'retains and coalesces the exact reviewer decision (approve=%s), publishing before retirement',
  async (accept) => {
    original = parseExpenseReviewOriginal({ ...original, command: { ...original.command, accept } });
    const s = session(),
      [a, b] = await Promise.all([s.submit(), s.submit()]);
    expect(a).toBe(b);
    expect(a.status).toBe('committed');
    expect(review).toHaveBeenCalledOnce();
    expect((a as { outcome: ExpenseReviewOutcome }).outcome.acknowledgement?.decision).toBe(
      accept ? 'approved' : 'rejected'
    );
    expect(await row()).toBeUndefined();
    expect(publish).toHaveBeenCalledOnce();
    expect(complete).toHaveBeenCalledOnce();
    const journal = originalCommandDomains(await metadata())?.expense_reviews[0];
    expect(journal?.state).toBe('committed');
    expect(journal?.row.body).toEqual(original);
    expect(original.proposal.original).not.toHaveProperty('scope');
  }
);
it('retains offline originals through IndexedDB reopen and generic flush; only explicit retry can dispatch', async () => {
  setForcedOffline(true);
  await expect(session().submit()).rejects.toThrow('Reconnect');
  const retained = await row();
  expect(retained?.url).toBe(expenseReviewOriginalUrl(original));
  offlineDb.close();
  await offlineDb.open();
  setForcedOffline(false);
  await mutationQueue.flush();
  expect(review).not.toHaveBeenCalled();
  expect(await row()).toEqual(retained);
  const recovered = session({ observed: false, expected: retained });
  expect((await recovered.submit()).status).toBe('unknown');
  expect(review).not.toHaveBeenCalled();
  expect((await recovered.retry()).status).toBe('committed');
  expect(review).toHaveBeenCalledOnce();
});
it('a new sign-in inspects a lost acceptance but never replays its predecessor reviewer original', async () => {
  review.mockImplementationOnce(async () => {
    status = 'committed';
    throw Error('Lost reply');
  });
  await expect(session().submit()).rejects.toThrow('Lost reply');
  const retained = await row();
  sid = crypto.randomUUID();
  await expect(session({ observed: false }).retry()).rejects.toThrow();
  expect((await session({ observed: false, expected: retained }).reconcile()).status).toBe('committed');
  expect(review).toHaveBeenCalledOnce();
  expect(originalCommandDomains(await metadata())?.expense_reviews[0].row.body).toEqual(original);
});
it('arms cancellation before its request and recovers a lost cancellation reply without deciding the proposal', async () => {
  setForcedOffline(true);
  await expect(session().submit()).rejects.toThrow();
  setForcedOffline(false);
  outcome.mockImplementationOnce(async (_c, cancel) => {
    expect(cancel).toBe(true);
    expect(originalCommandDomains(await metadata())?.expense_reviews[0].state).toBe('pending');
    status = 'cancelled';
    throw Error('Lost cancel reply');
  });
  await expect(session({ observed: false }).reconcile(true)).rejects.toThrow('Lost cancel');
  expect(originalCommandPending(await metadata())).toBe(true);
  expect(await row()).toBeDefined();
  offlineDb.close();
  await offlineDb.open();
  sid = crypto.randomUUID();
  expect((await session({ observed: false }).reconcile()).status).toBe('cancelled');
  expect(outcome.mock.lastCall?.[1]).toBe(false);
  expect(review).not.toHaveBeenCalled();
  expect(original.proposal.resolution).toBeNull();
  expect(originalCommandDomains(await metadata())?.expense_reviews[0].state).toBe('cancelled');
});
it('an inconclusive armed cancellation blocks review replay and other originals without resending cancel', async () => {
  setForcedOffline(true);
  await expect(session().submit()).rejects.toThrow();
  setForcedOffline(false);
  outcome.mockImplementation(async () => currentOutcome());
  expect((await session({ observed: false }).reconcile(true)).status).toBe('unknown');
  expect((await session({ observed: false }).reconcile()).status).toBe('unknown');
  expect(outcome.mock.lastCall?.[1]).toBe(false);
  await expect(session({ observed: false }).retry()).rejects.toThrow('cancellation');
  const next = parseExpenseReviewOriginal({
    ...original,
    command: { ...original.command, operation_id: crypto.randomUUID() },
  });
  await expect(
    expenseReviewQueue.retain(captureWriteSession(), next, useTripStore.getState().trip.id)
  ).rejects.toThrow();
  expect(originalCommandPending(await metadata())).toBe(true);
  expect(review).not.toHaveBeenCalled();
});
it('records superseded as its own terminal result without pretending to approve, reject or cancel', async () => {
  setForcedOffline(true);
  await expect(session().submit()).rejects.toThrow();
  setForcedOffline(false);
  status = 'superseded';
  const result = await session({ observed: false }).reconcile();
  expect(result.status).toBe('superseded');
  expect(review).not.toHaveBeenCalled();
  expect(await row()).toBeUndefined();
  expect(originalCommandDomains(await metadata())?.expense_reviews[0].state).toBe('superseded');
  expect((result as { outcome: ExpenseReviewOutcome }).outcome.acknowledgement).toBeNull();
});
it.each(['can_review', 'native_controls', 'resolution'] as const)(
  'refuses closed %s before retaining or dispatching a new review',
  async (key) => {
    if (key === 'resolution') observed.resolution = 'approved';
    else observed[key] = false;
    await expect(session().submit()).rejects.toThrow();
    expect(await row()).toBeUndefined();
    expect(review).not.toHaveBeenCalled();
    expect(outcome).not.toHaveBeenCalled();
  }
);
it('does not turn an unretained inspection/cancellation into a new review operation', async () => {
  expect((await session({ observed: false }).reconcile()).status).toBe('none');
  expect((await session({ observed: false }).reconcile(true)).status).toBe('none');
  expect(outcome).not.toHaveBeenCalled();
  expect(await row()).toBeUndefined();
});
it('requires captured observation before first dispatch', async () => {
  await expect(session({ observed: false }).submit()).rejects.toThrow('Reopen');
  expect(await row()).toBeUndefined();
  expect(review).not.toHaveBeenCalled();
});
it.each(['source', 'person', 'family', 'user', 'session', 'view', 'disposed'] as const)(
  'retains original and refuses publication after %s drift on success and failure',
  async (kind) => {
    for (const failed of [false, true]) {
      const saved = { source: env.source, sid, actor: { ...actor }, trip: useTripStore.getState().trip };
      review.mockImplementationOnce(async () => {
        if (kind === 'source') env.source = 'https://foreign.invalid';
        if (kind === 'person') actor = { ...actor, personId: crypto.randomUUID() };
        if (kind === 'family') actor = { ...actor, familyId: crypto.randomUUID() };
        if (kind === 'user') actor = { ...actor, userId: crypto.randomUUID() };
        if (kind === 'session') sid = crypto.randomUUID();
        if (kind === 'view') useTripStore.setState({ trip: { id: 999 } as never });
        if (kind === 'disposed') disposed = true;
        if (failed) throw Error('Old response');
        return receipt();
      });
      await expect(session().retry()).rejects.not.toThrow('Old response');
      expect((await row())?.body).toEqual(original);
      expect(publish).not.toHaveBeenCalled();
      env.source = saved.source;
      sid = saved.sid;
      actor = saved.actor;
      disposed = false;
      useTripStore.setState({ trip: saved.trip });
      await repo.session();
    }
  }
);
it.each(['read', 'publish', 'journal'] as const)(
  'keeps the live original when %s fails after acceptance',
  async (kind) => {
    if (kind === 'read') read.mockRejectedValueOnce(Error('Read failed'));
    if (kind === 'publish')
      publish.mockImplementationOnce(() => {
        throw Error('Publish failed');
      });
    if (kind === 'journal')
      vi.spyOn(offlineDb.syncMeta, 'put').mockRejectedValueOnce(Error('Journal failed'));
    await expect(session().submit()).rejects.toThrow('failed');
    expect((await row())?.body).toEqual(original);
    expect(complete).not.toHaveBeenCalled();
    if (kind !== 'read') expect(discard).toHaveBeenCalledOnce();
    expect(originalCommandDomains(await metadata())?.expense_reviews).toEqual([]);
  }
);
it('requires complete publication even after an authenticated acceptance', async () => {
  await expect(session({ refresh: false }).submit()).rejects.toThrow('complete Trip refresh');
  expect((await row())?.body).toEqual(original);
  expect(publish).not.toHaveBeenCalled();
});
it('refuses changed live original rows before publication or retirement', async () => {
  refresh.mockImplementationOnce(async () => {
    await offlineDb.mutationQueue.update(original.command.operation_id, {
      body: { ...original, command: { ...original.command, note: 'Changed' } },
    });
    return { publish, complete, discard };
  });
  await expect(session().submit()).rejects.toThrow();
  expect(await row()).toBeDefined();
  expect(publish).not.toHaveBeenCalled();
  expect(discard).toHaveBeenCalledOnce();
});
it.each(['unknown', 'cancelled', 'superseded'] as const)(
  'cannot regress a committed journal to %s',
  async (next) => {
    await session().submit();
    status = next;
    await expect(session({ observed: false }).reconcile()).rejects.toThrow();
    expect(originalCommandDomains(await metadata())?.expense_reviews[0].state).toBe('committed');
    expect(review).toHaveBeenCalledOnce();
  }
);
it('keeps historical original/proof bytes on repeated successor inspection and refuses terminal receipt replacement', async () => {
  await session().submit();
  const before = await metadata();
  sid = crypto.randomUUID();
  refresh.mockImplementation(async (_s, _o, g) => {
    await g.check();
    return { publish, complete, discard };
  });
  expect((await session({ observed: false }).reconcile()).status).toBe('committed');
  expect(await metadata()).toEqual(before);
  outcome.mockImplementationOnce(async () => ({
    ...currentOutcome(),
    acknowledgement: { ...receipt(), result: { ...receipt().result, expense_sha256_after: '1'.repeat(64) } },
  }));
  await expect(session({ observed: false }).reconcile()).rejects.toThrow();
  expect(await metadata()).toEqual(before);
});
it('preserves v14 opaquely in frozen v13 clients and never downgrades other domains', async () => {
  const legacy = originalCommandMetadata(undefined, 'expense_commands', []);
  expect(previous.originalCommandDomains(legacy)).not.toBeNull();
  await offlineDb.syncMeta.put(legacy);
  await session().submit();
  const meta = await metadata();
  expect((meta.familyBookingCreationArchive as { format: string }).format).toBe(
    'family.original-command-archive.v14'
  );
  expect(previous.originalCommandDomains(meta)).toBeNull();
  expect(previous.originalCommandPending(meta)).toBe(true);
  expect(() => previous.originalCommandMetadata(meta, 'expense_commands', [])).toThrow('unsupported');
  const next = originalCommandMetadata(meta, 'file_selection', []);
  expect((next.familyBookingCreationArchive as { format: string }).format).toBe(
    'family.original-command-archive.v14'
  );
  expect(originalCommandDomains(next)?.expense_reviews).toEqual(
    originalCommandDomains(meta)?.expense_reviews
  );
});
it('allows superseded only for review records; older protocols keep their response dialects', async () => {
  setForcedOffline(true);
  await expect(session().submit()).rejects.toThrow();
  setForcedOffline(false);
  status = 'superseded';
  await session({ observed: false }).reconcile();
  const e = originalCommandDomains(await metadata()).expense_reviews[0];
  for (const domain of ['expense_commands', 'booking_unit_reviews', 'file_selection'] as const)
    expect(() => originalCommandMetadata(undefined, domain, [e])).toThrow();
});
it('reserves terminal review operation IDs across command domains', async () => {
  await session().submit();
  const e = originalCommandDomains(await metadata()).expense_reviews[0];
  expect(() => originalCommandMetadata(awaitable(), 'file_selection', [e])).toThrow();
  function awaitable() {
    return originalCommandMetadata(undefined, 'expense_reviews', [e]);
  }
  await expect(
    expenseReviewQueue.retain(captureWriteSession(), original, useTripStore.getState().trip.id)
  ).rejects.toThrow();
});
it('preserves review journal originals in generic retained-work export and cache clear', async () => {
  await session().submit();
  const meta = await metadata();
  const exported = await prepareRetainedWorkExport(),
    text = await exported.blob.text();
  expect(text).toContain('family.original-command-archive.v14');
  expect(text).toContain(original.command.operation_id);
  await clearAll();
  expect(await metadata()).toEqual(meta);
});
it('refuses malformed/corrupt hashes and unknown journals without rewriting them', async () => {
  await session().submit();
  const meta = await metadata(),
    domains = originalCommandDomains(meta);
  const changed = originalCommandMetadata(meta, 'expense_reviews', [
    { ...domains.expense_reviews[0], row_sha256: '0'.repeat(64) },
  ]);
  await offlineDb.syncMeta.put(changed);
  await expect(expenseReviewArchiveSnapshot(captureWriteSession())).rejects.toThrow();
  expect(await metadata()).toEqual(changed);
  const unknown = {
    ...changed,
    familyBookingCreationArchive: { format: 'family.original-command-archive.v99' },
  } as never;
  await offlineDb.syncMeta.put(unknown);
  await expect(session({ observed: false }).reconcile()).rejects.toThrow();
  expect(await metadata()).toEqual(unknown);
});
it('atomically refuses preservation against a changed journal snapshot', async () => {
  setForcedOffline(true);
  await expect(session().submit()).rejects.toThrow();
  setForcedOffline(false);
  const owner = captureWriteSession(),
    before = await expenseReviewArchiveSnapshot(owner),
    retained = await row();
  if (!retained) throw Error('Missing original');
  await offlineDb.syncMeta.put(originalCommandMetadata(undefined, 'file_selection', []));
  status = 'cancelled';
  await expect(preserveExpenseReviewDecision(owner, before, retained, currentOutcome())).rejects.toThrow();
  expect(await row()).toEqual(retained);
});
it('does not dispatch from a read-only private session', async () => {
  const release = installReadOnlySession();
  try {
    expect(() => session()).toThrow();
    expect(review).not.toHaveBeenCalled();
  } finally {
    release();
  }
});

it.each([true, false])(
  'handles changed current financial state without rebasing the original (approve=%s)',
  async (accept) => {
    original = parseExpenseReviewOriginal({ ...original, command: { ...original.command, accept } });
    const changed = structuredClone(observed);
    changed.current_state = parseExactExpenseState({
      ...expenseWire.records.ticket_context.state,
      id: original.proposal.original.expense_id,
      trip_id: original.command.scope.trip_id,
    });
    detail.mockResolvedValueOnce(changed);
    if (accept) {
      await expect(session().submit()).rejects.toThrow();
      expect(review).not.toHaveBeenCalled();
      expect((await row())?.body).toEqual(original);
    } else {
      expect((await session().submit()).status).toBe('committed');
      expect(review).toHaveBeenCalledOnce();
      expect(originalCommandDomains(await metadata())?.expense_reviews[0].row.body).toEqual(original);
    }
  }
);
it('rechecks native admission on a retained retry while still permitting outcome inspection', async () => {
  setForcedOffline(true);
  await expect(session().submit()).rejects.toThrow();
  setForcedOffline(false);
  observed.native_controls = false;
  await expect(session({ observed: false }).retry()).rejects.toThrow();
  expect((await session({ observed: false }).reconcile()).status).toBe('unknown');
  expect(review).not.toHaveBeenCalled();
  expect((await row())?.body).toEqual(original);
});
it('holds the exclusive queue lease until the complete publisher and journal transition finish', async () => {
  let proceed: () => void;
  const gate = new Promise<void>((resolve) => {
    proceed = resolve;
  });
  let entered = false;
  refresh.mockImplementationOnce(async (_s, _o, guard) => {
    entered = true;
    await gate;
    await guard.check();
    return { publish, complete, discard };
  });
  const pending = session().submit();
  try {
    await vi.waitFor(() => expect(entered).toBe(true));
    let acquired = false;
    const abort = new AbortController();
    const waiting = acquireQueueLock(captureWriteSession(), 'exclusive', true, abort.signal).then((lock) => {
      acquired = lock !== null;
      lock?.();
      return lock;
    });
    // An IndexedDB turn drains grant microtasks in the synthetic lock implementation.
    expect(await row()).toBeDefined();
    expect(acquired).toBe(false);
    abort.abort();
    expect(await waiting).toBeNull();
  } finally {
    proceed();
  }
  expect((await pending).status).toBe('committed');
  expect(await row()).toBeUndefined();
});
it('refuses a fabricated nested author receipt without discarding the reviewer original', async () => {
  outcome.mockImplementationOnce(async () => ({
    ...currentOutcome(),
    status: 'committed',
    acknowledgement: { ...receipt(), result: { ...receipt().result, operation_id: crypto.randomUUID() } },
  }));
  await expect(session().submit()).rejects.toThrow();
  expect((await row())?.body).toEqual(original);
  expect(review).not.toHaveBeenCalled();
  expect(publish).not.toHaveBeenCalled();
});
it.each(['cancelled', 'superseded'] as const)(
  'never rewrites an already %s review as a later acceptance',
  async (terminal) => {
    setForcedOffline(true);
    await expect(session().submit()).rejects.toThrow();
    setForcedOffline(false);
    status = terminal;
    await session({ observed: false }).reconcile();
    const before = await metadata();
    status = 'committed';
    await expect(session({ observed: false }).reconcile()).rejects.toThrow();
    expect(await metadata()).toEqual(before);
  }
);

it('keeps receipt evidence through a legacy money review and requires the v2 publication callback', async () => {
  const legacy = await read();
  const current = { ...legacy, format: 'family.expense-snapshot.v2', counts: { ...legacy.counts, receipts: 0 }, receipts: [] };
  read.mockResolvedValue(current);
  const receiptPrepare = vi.fn(async (_current, guard) => { await guard.check(); return { publish, complete, discard }; });
  const runtime = new ExpenseReviewSession(repo, { source: () => env.source, disposed: () => disposed, prepareCurrent: refresh, prepareReceiptCurrent: receiptPrepare }, original, {
    reviews: { list: async () => { throw Error('Unexpected list'); }, detail, review, outcome }, readCurrent: read, auth, observed,
  });
  expect((await runtime.submit()).status).toBe('committed'); expect(receiptPrepare.mock.calls[0][0]).toEqual(current);
  expect(refresh).not.toHaveBeenCalled(); expect(await row()).toBeUndefined();
});
