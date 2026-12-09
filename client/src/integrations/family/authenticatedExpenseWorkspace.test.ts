import { parseExpenseOriginal, type ExpenseOriginal } from '@family/backend/lib/costs/expenseCommandClient';
import {
  parseExpenseContext,
  type ExpenseContext,
  type ExpenseOutcome,
} from '@family/backend/lib/costs/expenseContract';
import { parseExpenseSnapshot } from '@family/backend/lib/costs/expenseSnapshot';
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import reviewWire from '../../../../family-backend/tests/expenseReviewFixture.json';
import wire from '../../../../family-backend/tests/expenseSqlFixture.json';
import { resetOfflineTestDatabase } from '../../../tests/helpers/offlineDb';
import { resetAllStores } from '../../../tests/helpers/store';
import { installTestLocks } from '../../../tests/helpers/webLocks';
import { offlineDb } from '../../db/offlineDb';
import { ORIGINAL_COMMAND_ARCHIVE_KEY, originalCommandDomains } from '../../db/originalCommandArchive';
import { installReadOnlySession } from '../../db/readOnlySession';
import { useTripStore } from '../../store/tripStore';
import { setAuthed } from '../../sync/authGate';
import { _resetNetworkMode, setForcedOffline } from '../../sync/networkMode';
import { installFamilyCommandRetention } from '../../sync/retainedCommand';
import { createAuthenticatedExpenseWorkspace } from './authenticatedExpenseWorkspace';
import { FamilyFrontendRepository, type FamilySession } from './repository';

const transport = vi.hoisted(() => ({
  source: 'http://127.0.0.1:58071',
  rpc: vi.fn(),
  auth: vi.fn(),
  client: {} as { rpc: ReturnType<typeof vi.fn> },
}));
vi.mock('@family/backend/supabase/client', () => ({ getSupabaseBrowserClient: () => transport.client }));
vi.mock('@family/backend/supabase/env', () => ({ getSupabaseUrl: () => transport.source }));
vi.mock('@family/backend/supabase/stayRpc', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  stayAuthIdentity: () => transport.auth(),
}));
let repo: FamilyFrontendRepository,
  actor: FamilySession,
  observed: ExpenseContext,
  original: ExpenseOriginal,
  status: ExpenseOutcome['status'],
  disposed: boolean,
  sid: string,
  stop: () => void;
const publish = vi.fn(),
  complete = vi.fn(),
  discard = vi.fn();
const refresh = vi.fn();
const row = () => offlineDb.mutationQueue.get(original.command.operation_id);
const args = () => ({
  operation_id: original.command.operation_id,
  action: original.command.action,
  publication: original.command.publication,
  desired: original.command.desired,
});
const query = () => ({ expense_id: original.command.expense_id, ...original.command.targets });
const environment = () => ({
  source: () => transport.source,
  disposed: () => disposed,
  prepareCurrent: refresh,
});
const open = () => createAuthenticatedExpenseWorkspace(repo, environment(), original.command.scope.trip_id);
function snapshot() {
  return parseExpenseSnapshot({
    format: 'family.expense-snapshot.v1',
    scope: { ...original.command.scope, session_id: sid },
    trip_revision: wire.records.receipt.trip_revision_after,
    collection_revision: '17',
    trip_currency_code: 'USD',
    counts: { expenses: 0, shares: 0, payers: 0, items: 0, item_participants: 0 },
    entries: [],
    complete: true,
    admission: { commands: false, native_controls: false },
  });
}
beforeEach(async () => {
  resetAllStores();
  await resetOfflineTestDatabase();
  installTestLocks();
  _resetNetworkMode();
  setAuthed(true);
  transport.source = 'http://127.0.0.1:58071';
  vi.stubEnv('VITE_FAMILY_EXPENSE_READ_QUALIFICATION', 'local-v5');
  vi.stubEnv('VITE_FAMILY_EXPENSE_COMMAND_QUALIFICATION', 'local-original-v1');
  original = parseExpenseOriginal({
    format: 'family.expense-intent.v1',
    source_url: transport.source,
    command: wire.records.original,
  });
  const c = original.command;
  sid = c.scope.session_id;
  status = 'unknown';
  disposed = false;
  observed = parseExpenseContext({
    format: 'family.expense-command-context.v1',
    scope: c.scope,
    expense_id: c.expense_id,
    state: null,
    targets: c.targets,
    observation: c.observation,
    authority: { direct: true, propose: true },
    admission: { dispatch: true, native_controls: true },
  });
  actor = {
    userId: c.scope.user_id,
    familyId: c.scope.family_id,
    personId: c.scope.person_id,
    user: {
      username: 'Synthetic',
      email: 'fixture@fixture.invalid',
      avatar_url: null,
      created_at: '2026-01-01',
    },
  };
  repo = new FamilyFrontendRepository(
    async () => actor,
    undefined,
    () => ({
      source: transport.source,
      userId: actor.userId,
      familyId: actor.familyId,
      personId: actor.personId,
    })
  );
  await repo.session();
  useTripStore.setState({
    trip: { id: (await repo.views()).ids.register('trip', c.scope.trip_id) } as never,
  });
  transport.auth.mockReset().mockImplementation(async () => ({ user_id: actor.userId, session_id: sid }));
  transport.client = { rpc: transport.rpc };
  transport.rpc.mockReset().mockImplementation(async (name, p) => {
    if (name === 'get_family_expense_command_context_v1')
      return { data: structuredClone(observed), error: null };
    if (name === 'get_family_expense_command_outcome_v1') {
      if (p.p_cancel && status === 'unknown') status = 'cancelled';
      return {
        data: {
          format: 'family.expense-outcome.v1',
          current_scope: { ...c.scope, session_id: sid },
          operation_id: c.operation_id,
          expense_id: c.expense_id,
          status,
          acknowledgement:
            status === 'unknown' || status === 'cancelled' ? null : structuredClone(wire.records.receipt),
        },
        error: null,
      };
    }
    if (name === 'save_family_expense_command_v1') {
      expect((await row())?.body).toEqual(original);
      status = 'committed';
      return { data: structuredClone(wire.records.receipt), error: null };
    }
    if (name === 'get_family_expense_snapshot_v1') return { data: snapshot(), error: null };
    throw Error('Unexpected authenticated wrapper: ' + name);
  });
  publish.mockReset();
  complete.mockReset();
  discard.mockReset();
  refresh.mockReset().mockImplementation(async (_snapshot, _outcome, guard) => {
    await guard.check();
    expect(await row()).toBeDefined();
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
it('uses actual SDK transport, checked original runtime, journal and guarded publication in one flow', async () => {
  const workspace = await open(),
    context = await workspace.observe(query()),
    p = workspace.prepare(context, args());
  expect(p).toEqual(original);
  expect(Object.isFrozen(p.command.desired)).toBe(true);
  const result = await workspace.command(p, 'submit');
  expect(result.status).toBe('committed');
  expect(transport.rpc.mock.calls.map((c) => c[0])).toEqual([
    'get_family_expense_command_context_v1',
    'get_family_expense_command_outcome_v1',
    'get_family_expense_command_context_v1',
    'save_family_expense_command_v1',
    'get_family_expense_snapshot_v1',
  ]);
  expect(await row()).toBeUndefined();
  const domains = originalCommandDomains(await offlineDb.syncMeta.get(ORIGINAL_COMMAND_ARCHIVE_KEY));
  expect(domains?.expense_commands[0].row.body).toEqual(original);
  expect(publish).toHaveBeenCalledOnce();
  expect(complete).toHaveBeenCalledOnce();
});
it('will not prepare from supplied or copied observations or replace an operation original', async () => {
  const w = await open();
  expect(() => w.prepare(observed, args())).toThrow('Reopen');
  const context = await w.observe(query());
  expect(() => w.prepare(structuredClone(context), args())).toThrow('Reopen');
  w.prepare(context, args());
  const desired = structuredClone(original.command.desired);
  if (!desired) throw Error('Create desired required');
  desired.name = 'Replacement original';
  expect(() => w.prepare(context, { ...args(), desired })).toThrow('operation ID');
});
it.each(['dispatch', 'native_controls'] as const)(
  'does not retain or write when SQL reports %s closed',
  async (flag) => {
    observed.admission[flag] = false;
    const w = await open(),
      p = w.prepare(await w.observe(query()), args());
    await expect(w.command(p, 'submit')).rejects.toThrow('qualified');
    expect(await row()).toBeUndefined();
    expect(publish).not.toHaveBeenCalled();
    expect(transport.rpc.mock.calls.every((c) => c[0] === 'get_family_expense_command_context_v1')).toBe(
      true
    );
  }
);
it('retains a lost acceptance, then a fresh successor workspace inspects without replay', async () => {
  const w = await open(),
    p = w.prepare(await w.observe(query()), args());
  const prior = transport.rpc.getMockImplementation();
  if (!prior) throw Error('RPC fixture missing');
  transport.rpc.mockImplementation(async (name, args) => {
    const result = await prior(name, args);
    if (name === 'save_family_expense_command_v1') throw Error('Lost acceptance response');
    return result;
  });
  await expect(w.command(p, 'submit')).rejects.toThrow('Lost acceptance');
  const retained = await row();
  expect(retained?.body).toEqual(p);
  sid = crypto.randomUUID();
  await expect(w.command(p, 'inspect')).rejects.toThrow();
  const recovered = await open();
  const count = transport.rpc.mock.calls.filter((c) => c[0] === 'save_family_expense_command_v1').length;
  expect((await recovered.command(p, 'inspect', retained)).status).toBe('committed');
  expect(transport.rpc.mock.calls.filter((c) => c[0] === 'save_family_expense_command_v1')).toHaveLength(
    count
  );
  expect(await row()).toBeUndefined();
});
it('keeps the original if the complete Trip publication fails after acceptance', async () => {
  const w = await open(),
    p = w.prepare(await w.observe(query()), args());
  publish.mockImplementationOnce(() => {
    throw Error('Publication failed');
  });
  await expect(w.command(p, 'submit')).rejects.toThrow('Publication failed');
  expect((await row())?.body).toEqual(p);
  expect(discard).toHaveBeenCalledOnce();
  expect(complete).not.toHaveBeenCalled();
});
it('retains the prepared original when connectivity drops before submission, with no authenticated request', async () => {
  const w = await open(),
    p = w.prepare(await w.observe(query()), args());
  transport.rpc.mockClear();
  setForcedOffline(true);
  await expect(w.command(p, 'submit')).rejects.toThrow('Reconnect');
  expect((await row())?.body).toEqual(p);
  expect(transport.rpc).not.toHaveBeenCalled();
  expect(publish).not.toHaveBeenCalled();
});
it.each(['offline', 'unqualified', 'read-only', 'disposed', 'foreign-trip'] as const)(
  'refuses %s before any authenticated request',
  async (kind) => {
    let release = () => {};
    if (kind === 'offline') setForcedOffline(true);
    if (kind === 'unqualified') vi.stubEnv('VITE_FAMILY_EXPENSE_COMMAND_QUALIFICATION', '');
    if (kind === 'read-only') release = installReadOnlySession();
    if (kind === 'disposed') disposed = true;
    if (kind === 'foreign-trip') useTripStore.setState({ trip: { id: 999 } as never });
    try {
      await expect(open()).rejects.toThrow();
      expect(transport.rpc).not.toHaveBeenCalled();
    } finally {
      release();
    }
  }
);
it.each(['source', 'session', 'person', 'view', 'disposed'] as const)(
  'fences a pending response after %s changes on success and failure',
  async (kind) => {
    for (const failed of [false, true]) {
      const saved = {
        source: transport.source,
        sid,
        actor: { ...actor },
        trip: useTripStore.getState().trip,
      };
      const w = await open();
      transport.rpc.mockImplementationOnce(async () => {
        if (kind === 'source') transport.source = 'https://foreign.invalid';
        if (kind === 'session') sid = crypto.randomUUID();
        if (kind === 'person') actor = { ...actor, personId: crypto.randomUUID() };
        if (kind === 'view') useTripStore.setState({ trip: { id: 999 } as never });
        if (kind === 'disposed') disposed = true;
        if (failed) throw Error('Old service refusal');
        return { data: observed, error: null };
      });
      await expect(w.observe(query())).rejects.not.toThrow('Old service refusal');
      expect(await row()).toBeUndefined();
      transport.source = saved.source;
      sid = saved.sid;
      actor = saved.actor;
      disposed = false;
      useTripStore.setState({ trip: saved.trip });
      await repo.session();
    }
  }
);
it('loads checked reviewer details and captures a review without exposing unjournaled dispatch/cancellation', async () => {
  const w = await open(),
    scope = original.command.scope;
  const detail = { ...structuredClone(reviewWire.detail), scope, native_controls: true };
  const list = { ...structuredClone(reviewWire.list), scope, native_controls: true };
  transport.rpc.mockImplementationOnce(async () => ({ data: list, error: null }));
  expect((await w.reviews.list()).proposals).toHaveLength(1);
  transport.rpc.mockImplementationOnce(async () => ({ data: detail, error: null }));
  const checked = await w.reviews.detail(detail.proposal_id);
  const review = w.reviews.prepare(checked, { operation_id: crypto.randomUUID(), accept: true, note: null });
  expect(review.command.scope).toEqual(scope);
  expect(review.proposal.original).toEqual(detail.original);
  expect(w.reviews).not.toHaveProperty('review');
  expect(w.reviews).not.toHaveProperty('cancel');
  transport.rpc.mockImplementationOnce(async () => ({
    data: {
      format: 'family.expense-review-outcome.v1',
      current_scope: scope,
      operation_id: review.command.operation_id,
      proposal_id: review.command.proposal_id,
      status: 'unknown',
      acknowledgement: null,
    },
    error: null,
  }));
  expect((await w.reviews.outcome(review)).status).toBe('unknown');
  expect(transport.rpc.mock.lastCall).toEqual([
    'get_family_expense_review_outcome_v1',
    { p_command: review.command, p_cancel: false },
  ]);
});

function nativeReviewTransport(options: { loseReview?: boolean } = {}) {
  let status: 'unknown' | 'committed' | 'cancelled' = 'unknown';
  const scope = original.command.scope,
    base = transport.rpc.getMockImplementation();
  const detail = { ...structuredClone(reviewWire.detail), scope, native_controls: true };
  transport.rpc.mockImplementation(async (name, args) => {
    if (name === 'get_family_expense_proposal_v1') return { data: structuredClone(detail), error: null };
    const command = args.p_command;
    const ack = command
      ? { ...structuredClone(reviewWire.receipt), operation_id: command.operation_id }
      : null;
    if (name === 'review_family_expense_command_v1') {
      const retained = await offlineDb.mutationQueue.get(command.operation_id);
      expect(retained?.body).toHaveProperty('command', command);
      status = 'committed';
      if (options.loseReview) throw Error('Lost review acceptance');
      return { data: ack, error: null };
    }
    if (name === 'get_family_expense_review_outcome_v1') {
      if (args.p_cancel && status === 'unknown') status = 'cancelled';
      return {
        data: {
          format: 'family.expense-review-outcome.v1',
          current_scope: { ...scope, session_id: sid },
          operation_id: command.operation_id,
          proposal_id: command.proposal_id,
          status,
          acknowledgement: status === 'committed' ? ack : null,
        },
        error: null,
      };
    }
    if (!base) throw Error('Missing base RPC fixture');
    return base(name, args);
  });
  return detail;
}
const openReviewer = () =>
  createAuthenticatedExpenseWorkspace(
    repo,
    {
      ...environment(),
      prepareReviewCurrent: async (_s, _o, guard) => {
        await guard.check();
        return { publish, complete, discard };
      },
    },
    original.command.scope.trip_id
  );
it('uses the actual review RPC behind durable original retention and complete publication', async () => {
  const detail = nativeReviewTransport(),
    w = await openReviewer(),
    observed = await w.reviews.detail(detail.proposal_id);
  const p = w.reviews.prepare(observed, { operation_id: crypto.randomUUID(), accept: true, note: null });
  expect((await w.reviews.command(p, 'submit')).status).toBe('committed');
  const e = originalCommandDomains(await offlineDb.syncMeta.get(ORIGINAL_COMMAND_ARCHIVE_KEY))
    ?.expense_reviews[0];
  expect(e?.row.body).toEqual(p);
  expect(e?.state).toBe('committed');
  expect(await offlineDb.mutationQueue.get(p.command.operation_id)).toBeUndefined();
  expect(publish).toHaveBeenCalledOnce();
  expect(transport.rpc.mock.calls.map((c) => c[0])).toEqual([
    'get_family_expense_proposal_v1',
    'get_family_expense_review_outcome_v1',
    'get_family_expense_proposal_v1',
    'review_family_expense_command_v1',
    'get_family_expense_snapshot_v1',
  ]);
});
it('recovers a lost review response in a fresh successor workspace without review replay', async () => {
  const detail = nativeReviewTransport({ loseReview: true }),
    w = await openReviewer();
  const p = w.reviews.prepare(await w.reviews.detail(detail.proposal_id), {
    operation_id: crypto.randomUUID(),
    accept: true,
    note: null,
  });
  await expect(w.reviews.command(p, 'submit')).rejects.toThrow('Lost review');
  const retained = await offlineDb.mutationQueue.get(p.command.operation_id);
  expect(retained?.body).toEqual(p);
  sid = crypto.randomUUID();
  const successor = await openReviewer();
  expect((await successor.reviews.command(p, 'inspect', retained)).status).toBe('committed');
  expect(transport.rpc.mock.calls.filter((c) => c[0] === 'review_family_expense_command_v1')).toHaveLength(1);
  expect(await offlineDb.mutationQueue.get(p.command.operation_id)).toBeUndefined();
});
it('retains an offline review then explicitly cancels only its unreceived operation', async () => {
  const detail = nativeReviewTransport(),
    w = await openReviewer();
  const p = w.reviews.prepare(await w.reviews.detail(detail.proposal_id), {
    operation_id: crypto.randomUUID(),
    accept: true,
    note: null,
  });
  setForcedOffline(true);
  await expect(w.reviews.command(p, 'submit')).rejects.toThrow('Reconnect');
  setForcedOffline(false);
  expect((await w.reviews.command(p, 'cancel')).status).toBe('cancelled');
  expect(transport.rpc.mock.calls.filter((c) => c[0] === 'review_family_expense_command_v1')).toHaveLength(0);
  expect(
    originalCommandDomains(await offlineDb.syncMeta.get(ORIGINAL_COMMAND_ARCHIVE_KEY))?.expense_reviews[0]
      .state
  ).toBe('cancelled');
});
it('refuses new review retention from copied observations or without the complete publisher', async () => {
  const detail = nativeReviewTransport(),
    w = await open(),
    observed = await w.reviews.detail(detail.proposal_id);
  expect(() =>
    w.reviews.prepare(structuredClone(observed), {
      operation_id: crypto.randomUUID(),
      accept: true,
      note: null,
    })
  ).toThrow('Reopen');
  const p = w.reviews.prepare(observed, { operation_id: crypto.randomUUID(), accept: true, note: null });
  await expect(w.reviews.command(p, 'submit')).rejects.toThrow('publication');
  expect(await offlineDb.mutationQueue.get(p.command.operation_id)).toBeUndefined();
  expect(transport.rpc.mock.calls.map((c) => c[0])).toEqual(['get_family_expense_proposal_v1']);
});
