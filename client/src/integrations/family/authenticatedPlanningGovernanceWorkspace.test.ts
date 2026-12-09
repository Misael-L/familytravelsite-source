import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import wire from '../../../../family-backend/tests/expensePlanningGovernanceSqlFixture.json';
import * as prior from '../../../tests/fixtures/originalCommandArchive-c728abc';
import { familyImportFixture } from '../../../tests/helpers/familyImport';
import { installTestLocks } from '../../../tests/helpers/webLocks';
import {
  currentOfflineDatabase,
  detachOfflineDatabase,
  offlineDb,
  reopenForUser,
  type QueuedMutation,
} from '../../db/offlineDb';
import { ORIGINAL_COMMAND_ARCHIVE_KEY as KEY } from '../../db/originalCommandArchive';
import { mutationQueue } from '../../sync/mutationQueue';
import { _resetNetworkMode, setForcedOffline } from '../../sync/networkMode';
import { prepareOriginalWorkExport } from '../../sync/originalWorkExport';
import { captureWriteSession } from '../../sync/writeSession';
import { createAuthenticatedPlanningGovernanceWorkspace as createWorkspace } from './authenticatedPlanningGovernanceWorkspace';
import { packingDependencyHash } from './packingBagDependencyContract';
import { createPlannerCommandRecovery } from './plannerCommandRecovery';
import { createPlannerPlanningGovernanceRecovery } from './plannerPlanningGovernanceRecovery';
import { checkedPlanningGovernanceEntry, readPlanningGovernanceJournal } from './planningGovernanceJournal';
const transport = vi.hoisted(() => ({
  source: 'http://127.0.0.1:58071',
  native: false,
  rpc: vi.fn(),
  auth: vi.fn(),
  client: {} as { rpc: ReturnType<typeof vi.fn> },
}));
vi.mock('@family/backend/supabase/client', () => ({ getSupabaseBrowserClient: () => transport.client }));
vi.mock('@family/backend/supabase/env', () => ({ getSupabaseUrl: () => transport.source }));
vi.mock('@family/backend/supabase/stayRpc', async (load) => ({
  ...(await load<object>()),
  stayAuthIdentity: () => transport.auth(),
}));
vi.mock('../../native/platform', () => ({ isNativeApp: () => transport.native }));
const r = wire.records as any,
  other = 'fc294000-0000-4000-8000-000000000001';
let base: any,
  p: any,
  trip: string,
  ack: any,
  detail: any,
  fixture: Awaited<ReturnType<typeof familyImportFixture>>,
  sid: string,
  enabled: boolean,
  disposed: boolean,
  terminal: 'unknown' | 'proposed' | 'committed' | 'cancelled' | 'superseded',
  native: number;
const env = () => ({ source: () => transport.source, disposed: () => disposed, canDispatch: () => enabled });
const open = async () => {
  const w = await createWorkspace(fixture.repo, env(), trip);
  return { ...w, prepare: w.prepareProposal };
};
const args = () => ({
  operation_id: p.operation_id,
  expense_id: p.context.business.expense_id,
  desired: structuredClone(p.context.business.desired),
});
const snapshot = async () => ({
  rows: await offlineDb.mutationQueue.toArray(),
  meta: await offlineDb.syncMeta.get(KEY),
});
const entry = async () => (await readPlanningGovernanceJournal(captureWriteSession())).entries[0];
const phase = async () => checkedPlanningGovernanceEntry(await entry()).phase;
const response = () => ({
  format: 'family.expense-planning-governance-outcome.v1',
  operation_id: p.operation_id,
  kind: p.kind,
  current_scope: { ...p.scope, session_id: sid },
  status: terminal,
  acknowledgement: ['proposed', 'committed'].includes(terminal) ? structuredClone(ack) : null,
});
async function actual(name: string, a: any): Promise<any> {
  if (name === 'get_family_planning_proposal_context_v1') {
    expect(a.p_trip_id).toBe(trip);
    expect(a.p_expense_id).toBe(p.context.business.expense_id);
    return { data: structuredClone(p.context), error: null };
  }
  if (name === 'get_family_planning_proposal_v1') {
    expect(a).toEqual({ p_trip_id: trip, p_proposal_id: detail.proposal_id });
    return { data: { ...structuredClone(detail), scope: { ...p.scope, session_id: sid } }, error: null };
  }
  if (name === 'get_family_planning_proposals_v1') {
    expect(a).toEqual({ p_trip_id: trip });
    return {
      data: {
        format: 'family.expense-planning-proposals.v1',
        scope: { ...p.scope, session_id: sid },
        complete: true,
        pending:
          detail.resolution === null
            ? [
                {
                  proposal_id: detail.proposal_id,
                  expense_id: detail.original_business.expense_id,
                  author_person_id: detail.author_person_id,
                  command_sha256: detail.command_sha256,
                },
              ]
            : [],
      },
      error: null,
    };
  }
  expect(a.p_command).toEqual(p);
  if (name === 'save_family_planning_governance_v1') {
    expect(await phase()).toBe('attempted');
    terminal = p.kind === 'propose' ? 'proposed' : 'committed';
    if (p.kind !== 'propose')
      detail = {
        ...detail,
        resolution: ack.decision,
        resolved_by_person_id: p.scope.person_id,
        resolution_note: p.kind === 'review' ? p.note : null,
        can_review: false,
      };
    return { data: structuredClone(ack), error: null };
  }
  if (name === 'get_family_planning_governance_outcome_v1') {
    if (a.p_cancel) {
      expect(['cancellation_pending', 'proposed', 'committed', 'cancelled']).toContain(await phase());
      if (terminal === 'unknown') terminal = 'cancelled';
    }
    return { data: response(), error: null };
  }
  throw Error('Unexpected governance route ' + name);
}
async function configure(key = 'proposal_original', ackKey = 'proposal_ack') {
  if (fixture) await fixture.close();
  base = structuredClone(r[key]);
  base.source_url = 'http://127.0.0.1:58071';
  p = base.command;
  trip = p.scope.trip_id;
  sid = p.scope.session_id;
  ack = structuredClone(r[ackKey]);
  detail = structuredClone(base.proposal ?? r.review_proposal);
  detail.scope = structuredClone(p.scope);
  detail.can_review = p.scope.person_id !== detail.author_person_id;
  fixture = await familyImportFixture({
    format: 'family.native-owner.v1',
    source: transport.source,
    native_user: 299301,
    user_id: p.scope.user_id,
    person_id: p.scope.person_id,
    family_id: p.scope.family_id,
  });
  await fixture.repo.session();
  native = (await fixture.repo.views()).ids.register('trip', trip);
  vi.spyOn(fixture.repo, 'tripHeader').mockImplementation(
    async (id) => ({ id: String(id), family_id: p.scope.family_id }) as never
  );
  transport.auth.mockReset().mockImplementation(async () => ({ user_id: p.scope.user_id, session_id: sid }));
  transport.client = { rpc: transport.rpc };
  transport.rpc.mockReset().mockImplementation(actual);
}
beforeEach(async () => {
  _resetNetworkMode();
  mutationQueue._resetFlushing();
  installTestLocks();
  Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
  for (const n of [
    'VITE_FAMILY_EXPENSE_COMMAND_QUALIFICATION',
    'VITE_FAMILY_EXPENSE_FX_RECOVERY_QUALIFICATION',
    'VITE_FAMILY_EXPENSE_PLANNING_QUALIFICATION',
    'VITE_FAMILY_PLANNING_GOVERNANCE_QUALIFICATION',
  ])
    vi.stubEnv(n, 'local-original-v1');
  vi.stubEnv('VITE_FAMILY_EXPENSE_READ_QUALIFICATION', 'local-v5');
  transport.source = 'http://127.0.0.1:58071';
  transport.native = false;
  enabled = true;
  disposed = false;
  terminal = 'unknown';
  await configure();
});
afterEach(async () => {
  mutationQueue._resetFlushing();
  vi.restoreAllMocks();
  await fixture.close();
  fixture = undefined as never;
  vi.unstubAllEnvs();
  _resetNetworkMode();
});
it('opens without an automatic read, command or outcome lookup', async () => {
  const w = await open();
  expect(await w.entries()).toEqual([]);
  expect(transport.rpc).not.toHaveBeenCalled();
});
it('captures complete counts, financial observation, scope and source before sending', async () => {
  const w = await open(),
    e = await w.prepare(args());
  expect(e.row.body).toEqual(base);
  expect(e.row_sha256).toBe(await packingDependencyHash(e.row, true));
  expect(await phase()).toBe('prepared');
  expect((await snapshot()).rows).toEqual([e.row]);
});
it('uses sticky archive22 while predecessor archive21 refuses to change its bytes', async () => {
  const w = await open(),
    e = await w.prepare(args()),
    s = await snapshot();
  expect((s.meta!.familyBookingCreationArchive as any).format).toBe('family.original-command-archive.v22');
  expect(prior.originalCommandDomains(s.meta)).toBeNull();
  expect(prior.originalCommandPending(s.meta)).toBe(true);
  expect(() => prior.originalCommandMetadata(s.meta, 'trip_planning_copies', [])).toThrow();
  await w.withdraw(e);
  expect(prior.originalCommandDomains(await offlineDb.syncMeta.get(KEY))).toBeNull();
});
it('marks dispatch before RPC and stores committed proof atomically with row removal', async () => {
  const w = await open(),
    e = await w.prepare(args()),
    done = await w.submit(e);
  expect(checkedPlanningGovernanceEntry(done).phase).toBe('proposed');
  expect(done.row).toEqual(e.row);
  expect((await snapshot()).rows).toEqual([]);
  expect(await w.entries()).toEqual([done]);
  expect(transport.rpc.mock.calls.map((c) => c[0])).toEqual([
    'get_family_planning_proposal_context_v1',
    'save_family_planning_governance_v1',
  ]);
});
it('recovers a lost committed reply after database close/reopen without resending', async () => {
  const w = await open(),
    e = await w.prepare(args());
  transport.rpc.mockImplementation(async (n, a) => {
    const out = await actual(n, a);
    if (n === 'save_family_planning_governance_v1') throw Error('Reply lost');
    return out;
  });
  await expect(w.submit(e)).rejects.toThrow('Reply lost');
  expect(await phase()).toBe('attempted');
  const before = await snapshot(),
    db = currentOfflineDatabase(),
    name = db.name;
  db.close();
  detachOfflineDatabase();
  await reopenForUser(299301);
  expect(currentOfflineDatabase().name).toBe(name);
  expect(await snapshot()).toEqual(before);
  fixture.repo.clear();
  await fixture.repo.session();
  transport.rpc.mockClear().mockImplementation(actual);
  const cold = await open();
  expect(transport.rpc).not.toHaveBeenCalled();
  const done = await cold.inspect((await cold.entries())[0]);
  expect(checkedPlanningGovernanceEntry(done).phase).toBe('proposed');
  expect(done.row).toEqual(e.row);
  expect(transport.rpc.mock.calls.map((c) => c[0])).toEqual(['get_family_planning_governance_outcome_v1']);
});
it('unknown inspection leaves the complete attempted original untouched', async () => {
  const w = await open(),
    e = await w.prepare(args());
  transport.rpc.mockRejectedValue(Error('Before delivery'));
  await expect(w.submit(e)).rejects.toThrow();
  const held = await entry(),
    before = await snapshot();
  transport.rpc.mockClear().mockImplementation(actual);
  expect(await w.inspect(held)).toEqual(held);
  expect(await snapshot()).toEqual(before);
  expect(transport.rpc).toHaveBeenCalledOnce();
  expect(transport.rpc.mock.calls[0][1].p_cancel).toBe(false);
});
it('explicit retry preserves operation/context instead of fetching another preparation', async () => {
  const w = await open(),
    e = await w.prepare(args());
  transport.rpc.mockRejectedValue(Error('Before delivery'));
  await expect(w.submit(e)).rejects.toThrow();
  transport.rpc.mockClear().mockImplementation(actual);
  await w.retry(await entry());
  expect(transport.rpc).toHaveBeenCalledExactlyOnceWith('save_family_planning_governance_v1', { p_command: p });
});
it('withdraws only unsubmitted requests offline, without Auth or RPC', async () => {
  const w = await open(),
    e = await w.prepare(args());
  setForcedOffline(true);
  transport.rpc.mockClear();
  transport.auth.mockClear();
  await w.withdraw(e);
  expect(await phase()).toBe('withdrawn');
  expect((await snapshot()).rows).toEqual([]);
  expect(transport.rpc).not.toHaveBeenCalled();
  expect(transport.auth).not.toHaveBeenCalled();
});
it('cancels explicitly after a lost save and keeps original history', async () => {
  const w = await open(),
    e = await w.prepare(args());
  transport.rpc.mockRejectedValue(Error('Before delivery'));
  await expect(w.submit(e)).rejects.toThrow();
  transport.rpc.mockImplementation(actual);
  const done = await w.cancel(await entry());
  expect(checkedPlanningGovernanceEntry(done).phase).toBe('cancelled');
  expect(done.row).toEqual(e.row);
  expect((await snapshot()).rows).toEqual([]);
});
it('a lost cancellation stays pending until inspection and never rearms send', async () => {
  const w = await open(),
    e = await w.prepare(args());
  transport.rpc.mockImplementation(async (n, a) => {
    const out = await actual(n, a);
    if (n === 'get_family_planning_governance_outcome_v1' && a.p_cancel) throw Error('Stop reply lost');
    return out;
  });
  await expect(w.cancel(e)).rejects.toThrow('Stop reply lost');
  expect(await phase()).toBe('cancellation_pending');
  await expect(w.submit(await entry())).rejects.toThrow();
  await expect(w.retry(await entry())).rejects.toThrow();
  transport.rpc.mockImplementation(actual);
  expect(checkedPlanningGovernanceEntry(await w.inspect(await entry())).phase).toBe('cancelled');
});
it('unknown after undelivered stop preserves cancellation pending and blocks replacement operations', async () => {
  const w = await open(),
    e = await w.prepare(args());
  transport.rpc.mockRejectedValue(Error('Before delivery'));
  await expect(w.cancel(e)).rejects.toThrow();
  const held = await entry(),
    before = await snapshot();
  transport.rpc.mockImplementation(actual);
  expect(await w.inspect(held)).toEqual(held);
  expect(await snapshot()).toEqual(before);
  await expect(w.prepare({ ...args(), operation_id: other })).rejects.toThrow();
  await expect(w.retry(held)).rejects.toThrow();
});
it('stopping a stored proposal returns proposed without withdrawing it', async () => {
  const w = await open(),
    e = await w.prepare(args());
  transport.rpc.mockImplementation(async (n, a) => {
    const out = await actual(n, a);
    if (n === 'save_family_planning_governance_v1') throw Error('Lost commit');
    return out;
  });
  await expect(w.submit(e)).rejects.toThrow();
  transport.rpc.mockImplementation(actual);
  expect(checkedPlanningGovernanceEntry(await w.cancel(await entry())).phase).toBe('proposed');
});
it('successor sign-in may inspect/cancel the old original but cannot submit it', async () => {
  const old = await open(),
    e = await old.prepare(args());
  sid = other;
  const w = await open();
  await expect(w.submit(e)).rejects.toThrow();
  transport.rpc.mockClear();
  const done = await w.cancel((await w.entries())[0]);
  expect(checkedPlanningGovernanceEntry(done).phase).toBe('cancelled');
  expect(transport.rpc).toHaveBeenCalledExactlyOnceWith('get_family_planning_governance_outcome_v1', {
    p_command: p,
    p_cancel: true,
  });
});
it.each(['source', 'disposed', 'gate', 'native', 'session', 'family'] as const)(
  'refuses %s change before a save',
  async (kind) => {
    const w = await open(),
      e = await w.prepare(args());
    if (kind === 'source') transport.source = 'https://other.invalid';
    else if (kind === 'disposed') disposed = true;
    else if (kind === 'gate') enabled = false;
    else if (kind === 'native') transport.native = true;
    else if (kind === 'session') sid = other;
    else
      await fixture.switchTo({
        format: 'family.native-owner.v1',
        source: transport.source,
        native_user: 299302,
        user_id: p.scope.user_id,
        person_id: p.scope.person_id,
        family_id: other,
      });
    transport.rpc.mockClear();
    await expect(w.submit(e)).rejects.toThrow();
    expect(transport.rpc).not.toHaveBeenCalled();
  }
);
it.each(['', 'invalid'])('refuses an unqualified planning flag %s before Auth', async (flag) => {
  vi.stubEnv('VITE_FAMILY_PLANNING_GOVERNANCE_QUALIFICATION', flag);
  transport.auth.mockClear();
  await expect(open()).rejects.toThrow();
  expect(transport.auth).not.toHaveBeenCalled();
});
it('native controls are refused before Auth, including a new workspace', async () => {
  transport.native = true;
  transport.auth.mockClear();
  await expect(open()).rejects.toThrow();
  expect(transport.auth).not.toHaveBeenCalled();
});
it('no Web Lock means no preparation or request', async () => {
  Object.defineProperty(navigator, 'locks', { value: undefined, configurable: true });
  const w = await open();
  await expect(w.prepare(args())).rejects.toThrow();
  expect(transport.rpc).not.toHaveBeenCalled();
});
it.each(['prepared', 'attempted', 'cancellation_pending'] as const)(
  'generic queue never replays a %s original',
  async (phase) => {
    const w = await open();
    await w.prepare(args());
    if (phase !== 'prepared') {
      transport.rpc.mockRejectedValue(Error('No delivery'));
      await expect(phase === 'attempted' ? w.submit(await entry()) : w.cancel(await entry())).rejects.toThrow();
    }
    const before = await snapshot();
    transport.rpc.mockClear();
    await mutationQueue.flush();
    expect(await snapshot()).toEqual(before);
    expect(transport.rpc).not.toHaveBeenCalled();
  }
);
it.each(['proof', 'hash', 'original', 'orphan'] as const)(
  'refuses corrupted %s without dispatch or data removal',
  async (kind) => {
    const w = await open(),
      e = await w.prepare(args()),
      m = await offlineDb.syncMeta.get(KEY),
      a = (m!.familyBookingCreationArchive as any).planning_governance[0];
    if (kind === 'proof') a.proof = { format: 'foreign' };
    else if (kind === 'hash') a.row_sha256 = '0'.repeat(64);
    else if (kind === 'original') a.row.body.command.context.business.desired.day_count = 0;
    else await offlineDb.mutationQueue.delete(e.id);
    if (kind !== 'orphan') await offlineDb.syncMeta.put(m!);
    const before = await snapshot();
    transport.rpc.mockClear();
    await expect(w.entries()).rejects.toThrow();
    await expect(w.submit(e)).rejects.toThrow();
    expect(await snapshot()).toEqual(before);
    expect(transport.rpc).not.toHaveBeenCalled();
  }
);
it('two workspaces cannot submit one stale prepared entry twice', async () => {
  const a = await open(),
    b = await open(),
    e = await a.prepare(args()),
    res = await Promise.allSettled([a.submit(e), b.submit(e)]);
  expect(res.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
  expect(transport.rpc.mock.calls.filter((c) => c[0] === 'save_family_planning_governance_v1')).toHaveLength(1);
});
it.each(['scope', 'source', 'session', 'disposed', 'surface'] as const)(
  'preserves the original when %s changes during I/O',
  async (key) => {
    const w = await open(),
      e = await w.prepare(args());
    let release!: (v: any) => void, entered!: () => void;
    const started = new Promise<void>((r) => (entered = r));
    transport.rpc.mockImplementation(async (name, a) => {
      if (name === 'save_family_planning_governance_v1') {
        expect(await phase()).toBe('attempted');
        entered();
        return new Promise((r) => (release = r));
      }
      return actual(name, a);
    });
    const pending = w.submit(e);
    await started;
    const before = await snapshot();
    if (key === 'session') sid = other;
    else if (key === 'source') transport.source = 'https://other.invalid';
    else if (key === 'disposed') disposed = true;
    else if (key === 'surface') transport.native = true;
    else fixture.repo.clear();
    release({ data: structuredClone(ack), error: null });
    await expect(pending).rejects.toThrow();
    expect(await snapshot()).toEqual(before);
  }
);
it('changed journal bytes block dispatch without deletion', async () => {
  const w = await open(),
    e = await w.prepare(args());
  await offlineDb.mutationQueue.update(e.id, { attempts: 9 });
  const before = await snapshot();
  transport.rpc.mockClear();
  await expect(w.submit(e)).rejects.toThrow();
  expect(await snapshot()).toEqual(before);
  expect(transport.rpc).not.toHaveBeenCalled();
});
it('unrelated pending work blocks send but not inspection', async () => {
  const w = await open(),
    e = await w.prepare(args());
  await offlineDb.mutationQueue.add({
    id: other,
    tripId: native,
    method: 'POST',
    url: '/trips/' + trip + '/x',
    body: {},
    status: 'pending',
    attempts: 0,
    createdAt: 0,
    schemaVersion: 2,
  } as QueuedMutation);
  await expect(w.submit(e)).rejects.toThrow();
  const before = await snapshot();
  await w.inspect(e);
  expect(await snapshot()).toEqual(before);
});

it('an atomic attempt-marker failure cannot dispatch a count change', async () => {
  const w = await open(),
    e = await w.prepare(args()),
    before = await snapshot();
  transport.rpc.mockClear();
  const spy = vi.spyOn(offlineDb.syncMeta, 'put').mockRejectedValue(Error('Journal write failed'));
  await expect(w.submit(e)).rejects.toThrow();
  spy.mockRestore();
  expect(transport.rpc).not.toHaveBeenCalled();
  expect(await snapshot()).toEqual(before);
});
it('a lost terminal-journal write preserves the attempted original for cold inspection', async () => {
  const w = await open(),
    e = await w.prepare(args());
  let spy: ReturnType<typeof vi.spyOn> | undefined;
  transport.rpc.mockImplementation(async (name, a) => {
    const out = await actual(name, a);
    if (name === 'save_family_planning_governance_v1')
      spy = vi.spyOn(offlineDb.syncMeta, 'put').mockRejectedValue(Error('Terminal journal failed'));
    return out;
  });
  await expect(w.submit(e)).rejects.toThrow('Terminal journal failed');
  spy?.mockRestore();
  expect(await phase()).toBe('attempted');
  expect((await snapshot()).rows).toEqual([e.row]);
  transport.rpc.mockImplementation(actual);
  const done = await (await open()).inspect(await entry());
  expect(checkedPlanningGovernanceEntry(done).phase).toBe('proposed');
});
it('a terminal receipt cannot be overwritten by a contradictory later outcome', async () => {
  const w = await open(),
    done = await w.submit(await w.prepare(args())),
    before = await snapshot();
  terminal = 'cancelled';
  await expect(w.inspect(done)).rejects.toThrow();
  expect(await snapshot()).toEqual(before);
});

it.each(['prepared', 'proposed', 'cancelled'] as const)(
  'exports complete %s archive22 facts without admitting replay',
  async (state) => {
    const w = await open(),
      e = await w.prepare(args());
    if (state === 'proposed') await w.submit(e);
    else if (state === 'cancelled') await w.cancel(e);
    const before = await snapshot(),
      exported = await prepareOriginalWorkExport();
    try {
      const envelope = JSON.parse(await exported.blob.text()),
        payload = JSON.parse(envelope.payload);
      expect(envelope.payload).toContain('family.original-command-archive.v22');
      expect(envelope.payload).toContain('family.expense-planning-governance-original.v1');
      expect(envelope.payload).toContain(p.operation_id);
      expect(envelope.payload).toContain(p.context.business.observation.expense_row_sha256);
      expect(payload.automatic_replay).toBe(false);
      const hash = Array.from(
        new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(envelope.payload))),
        (b) => b.toString(16).padStart(2, '0')
      ).join('');
      expect(envelope.sha256).toBe(hash);
      expect(await snapshot()).toEqual(before);
    } finally {
      exported.dispose();
    }
  }
);
it.each([0, -1, 1.5, 2147483648])('refuses invalid desired count %s before context I/O', async (value) => {
  const w = await open();
  transport.rpc.mockClear();
  await expect(w.prepare({ ...args(), desired: { ...args().desired, person_count: value } })).rejects.toThrow();
  expect(transport.rpc).not.toHaveBeenCalled();
  expect((await snapshot()).rows).toEqual([]);
});
const prepareCase = async (w: Awaited<ReturnType<typeof open>>) =>
  p.kind === 'propose'
    ? w.prepare(args())
    : p.kind === 'review'
      ? w.prepareReview({ operation_id: p.operation_id, proposal: base.proposal, accept: p.accept, note: p.note })
      : w.prepareWithdrawal({ operation_id: p.operation_id, proposal: base.proposal });
it.each([
  ['review_original', 'review_ack', 'approved'],
  ['reject_original', 'reject_ack', 'rejected'],
  ['withdraw_original', 'withdraw_ack', 'withdrawn'],
] as const)(
  'recovers a lost %s reply and confirms only current scoped detail/list',
  async (key, ackKey, resolution) => {
    await configure(key, ackKey);
    const w = await open(),
      e = await prepareCase(w);
    expect(e.row.body).toEqual(base);
    transport.rpc.mockImplementation(async (n, a) => {
      const out = await actual(n, a);
      if (n === 'save_family_planning_governance_v1') throw Error('Lost decision');
      return out;
    });
    await expect(w.submit(e)).rejects.toThrow('Lost decision');
    currentOfflineDatabase().close();
    detachOfflineDatabase();
    await reopenForUser(299301);
    fixture.repo.clear();
    transport.rpc.mockClear().mockImplementation(actual);
    const cold = await open(),
      done = await cold.inspect((await cold.entries())[0]);
    expect(checkedPlanningGovernanceEntry(done).phase).toBe('committed');
    expect(done.row).toEqual(e.row);
    expect(transport.rpc.mock.calls.map((c) => c[0])).toEqual(['get_family_planning_governance_outcome_v1']);
    const publish = vi.fn();
    await cold.confirm(done, publish);
    expect(publish.mock.calls[0][0].proposal.resolution).toBe(resolution);
    expect(publish.mock.calls[0][0].list.pending).toEqual([]);
    expect(checkedPlanningGovernanceEntry(done).outcome!.acknowledgement!.result).toEqual(ack.result);
  }
);
it('a losing review is preserved as superseded without claiming the winning acknowledgement', async () => {
  await configure('review_original', 'review_ack');
  const w = await open(),
    e = await prepareCase(w);
  transport.rpc.mockRejectedValue(Error('Another reviewer resolved it'));
  await expect(w.submit(e)).rejects.toThrow();
  terminal = 'superseded';
  detail = {
    ...detail,
    resolution: 'rejected',
    resolution_note: 'Other decision',
    resolved_by_person_id: other,
    can_review: false,
  };
  transport.rpc.mockImplementation(actual);
  const done = await w.inspect(await entry()),
    checked = checkedPlanningGovernanceEntry(done);
  expect(checked.phase).toBe('superseded');
  expect(checked.outcome!.acknowledgement).toBeNull();
  expect((await snapshot()).rows).toEqual([]);
  const publish = vi.fn();
  await w.confirm(done, publish);
  expect(publish.mock.calls[0][0].proposal.resolved_by_person_id).toBe(other);
  expect(publish.mock.calls[0][0].proposal.resolution).toBe('rejected');
  transport.rpc.mockClear();
  await expect(w.cancel(done)).rejects.toThrow();
  expect(transport.rpc).not.toHaveBeenCalled();
});
it.each(['current_planning', 'hash', 'author', 'scope', 'resolution', 'authority'] as const)(
  'does not silently refresh a changed %s while retaining a reviewed decision',
  async (kind) => {
    await configure('review_original', 'review_ack');
    const w = await open(),
      input = structuredClone(base.proposal);
    if (kind === 'current_planning') detail.current_planning.planning_revision = '99';
    else if (kind === 'hash') detail.command_sha256 = 'f'.repeat(64);
    else if (kind === 'author') detail.author_person_id = other;
    else if (kind === 'scope') input.scope.session_id = other;
    else if (kind === 'resolution') {
      detail.resolution = 'rejected';
      detail.resolved_by_person_id = other;
      detail.resolution_note = null;
      detail.can_review = false;
    } else detail.can_review = false;
    await expect(
      w.prepareReview({ operation_id: p.operation_id, proposal: input, accept: p.accept, note: p.note })
    ).rejects.toThrow();
    expect((await snapshot()).rows).toEqual([]);
    expect(transport.rpc.mock.calls.some((c) => c[0] === 'save_family_planning_governance_v1')).toBe(false);
  }
);
it('an author cannot turn their own proposal detail into an independent review', async () => {
  const w = await open();
  transport.rpc.mockClear();
  await expect(w.prepareReview({ operation_id: other, proposal: detail, accept: true, note: null })).rejects.toThrow();
  expect(transport.rpc).not.toHaveBeenCalled();
});
it('a reviewer cannot prepare withdrawal on behalf of the author', async () => {
  await configure('review_original', 'review_ack');
  const w = await open();
  transport.rpc.mockClear();
  await expect(w.prepareWithdrawal({ operation_id: p.operation_id, proposal: detail })).rejects.toThrow();
  expect(transport.rpc).not.toHaveBeenCalled();
});
it('cancel after a lost decision preserves the committed decision without undoing it', async () => {
  await configure('review_original', 'review_ack');
  const w = await open(),
    e = await prepareCase(w);
  transport.rpc.mockImplementation(async (n, a) => {
    const out = await actual(n, a);
    if (n === 'save_family_planning_governance_v1') throw Error('Lost');
    return out;
  });
  await expect(w.submit(e)).rejects.toThrow();
  transport.rpc.mockImplementation(actual);
  const done = await w.cancel(await entry());
  expect(checkedPlanningGovernanceEntry(done).phase).toBe('committed');
  expect(detail.resolution).toBe('approved');
});
it('read/list access remains separate from mutation admission', async () => {
  const w = await open();
  enabled = false;
  expect((await w.list()).pending).toHaveLength(1);
  expect((await w.detail(detail.proposal_id)).can_review).toBe(false);
  await expect(w.prepare(args())).rejects.toThrow();
  expect((await snapshot()).rows).toEqual([]);
});
it('retains the full observed business and normalizes only the proposed desired counts', async () => {
  const w = await open(),
    expected = structuredClone(p.context.business);
  expected.desired = { ...expected.desired, person_count: null, day_count: null };
  const e = await w.prepare({ ...args(), expected_business: expected });
  expect(e.row.body).toEqual(base);
});
it.each(['money', 'counts', 'clock', 'receipts', 'FX'] as const)(
  'refuses a changed %s after the proposal editor loaded',
  async (kind) => {
    const w = await open(),
      expected = structuredClone(p.context.business);
    transport.rpc.mockImplementation(async (n, a) => {
      const out = await actual(n, a),
        b = out.data.business;
      if (kind === 'money') b.financial.state.total_minor = '9007199254740994';
      else if (kind === 'counts') b.planning.planning_revision = '2';
      else if (kind === 'clock')
        b.observation.expense_collection_revision = (BigInt(b.observation.expense_collection_revision) + 1n).toString();
      else if (kind === 'receipts') b.observation.receipts_sha256 = 'f'.repeat(64);
      else b.observation.fx_sha256 = 'f'.repeat(64);
      return out;
    });
    await expect(w.prepare({ ...args(), expected_business: expected })).rejects.toThrow();
    expect((await snapshot()).rows).toEqual([]);
  }
);
it('a refused proposal context never substitutes a Direct write or records an original', async () => {
  const w = await open();
  transport.rpc.mockRejectedValue(Error('Proposal authority unavailable'));
  await expect(w.prepare(args())).rejects.toThrow();
  expect((await snapshot()).rows).toEqual([]);
  expect(transport.rpc.mock.calls.map((c) => c[0])).toEqual(['get_family_planning_proposal_context_v1']);
});
it('only a fresh detail/list pair confirms a submitted proposal', async () => {
  const w = await open(),
    done = await w.submit(await w.prepare(args())),
    publish = vi.fn();
  transport.rpc.mockClear();
  await w.confirm(done, publish);
  expect(transport.rpc.mock.calls.map((c) => c[0])).toEqual([
    'get_family_planning_proposal_v1',
    'get_family_planning_proposals_v1',
  ]);
  expect(publish.mock.calls[0][0].proposal.resolution).toBeNull();
});
it('a later resolved proposal remains a historical proposed submission with current decision read separately', async () => {
  const w = await open(),
    done = await w.submit(await w.prepare(args()));
  detail = { ...detail, resolution: 'approved', resolved_by_person_id: other, can_review: false };
  const publish = vi.fn();
  await w.confirm(done, publish);
  expect(publish.mock.calls[0][0].proposal.resolution).toBe('approved');
  expect(checkedPlanningGovernanceEntry(done).phase).toBe('proposed');
});
it.each([
  'missing_pending',
  'changed_business',
  'changed_hash',
  'wrong_resolver',
  'failed_read',
  'session',
  'disposed',
] as const)('a %s confirmation cannot publish or replace historical evidence', async (kind) => {
  await configure('review_original', 'review_ack');
  const w = await open(),
    done = await w.submit(await prepareCase(w)),
    before = await snapshot(),
    publish = vi.fn();
  transport.rpc.mockImplementation(async (n, a) => {
    if (kind === 'failed_read') throw Error('Unavailable');
    const out = await actual(n, a);
    if (n === 'get_family_planning_proposal_v1') {
      if (kind === 'missing_pending') {
        out.data.resolution = null;
        out.data.resolved_by_person_id = null;
        out.data.resolution_note = null;
        out.data.can_review = true;
      } else if (kind === 'changed_business') out.data.original_business.observation.receipts_sha256 = 'f'.repeat(64);
      else if (kind === 'changed_hash') out.data.command_sha256 = 'f'.repeat(64);
      else if (kind === 'wrong_resolver') out.data.resolved_by_person_id = other;
      else if (kind === 'session') sid = other;
      else if (kind === 'disposed') disposed = true;
    }
    return out;
  });
  await expect(w.confirm(done, publish)).rejects.toThrow();
  expect(publish).not.toHaveBeenCalled();
  expect(await snapshot()).toEqual(before);
});
it('inconsistent pending list after a concurrent resolution is refused instead of published', async () => {
  const w = await open(),
    done = await w.submit(await w.prepare(args())),
    publish = vi.fn();
  transport.rpc.mockImplementation(async (n, a) => {
    const out = await actual(n, a);
    if (n === 'get_family_planning_proposals_v1') out.data.pending = [];
    return out;
  });
  await expect(w.confirm(done, publish)).rejects.toThrow();
  expect(publish).not.toHaveBeenCalled();
});

const coldEnvironment = () => ({ source: () => transport.source, current: () => !disposed });
const coldRecovery = () => createPlannerPlanningGovernanceRecovery(fixture.repo, trip, coldEnvironment());
it('the blocked planner discovers and confirms its exact lost planning original without resending', async () => {
  const w = await open(),
    e = await w.prepare(args());
  transport.rpc.mockImplementation(async (name, a) => {
    const out = await actual(name, a);
    if (name === 'save_family_planning_governance_v1') throw Error('Lost reply');
    return out;
  });
  await expect(w.submit(e)).rejects.toThrow();
  const held = await entry();
  transport.rpc.mockReset().mockImplementation(actual);
  const recovery = createPlannerCommandRecovery(fixture.repo, trip, { ...coldEnvironment(), expenseFx: true });
  const task = await recovery.inspect();
  expect(task).not.toBeNull();
  expect(transport.rpc).not.toHaveBeenCalled();
  expect(await task!.check()).toBe('proposed');
  expect((await entry()).row).toEqual(held.row);
  expect(await offlineDb.mutationQueue.count()).toBe(0);
  expect(transport.rpc.mock.calls.map((c) => c[0])).toEqual([
    'get_family_planning_governance_outcome_v1',
    'get_family_planning_proposal_v1',
    'get_family_planning_proposals_v1',
  ]);
  expect(await recovery.inspect()).toBeNull();
});
it('cold recovery retry checks only and explicit stop cancels the same unseen request', async () => {
  const e = await (await open()).prepare(args());
  transport.rpc.mockClear();
  const task = await coldRecovery().inspect();
  expect(task).not.toBeNull();
  const before = await snapshot();
  expect(await task!.retry()).toBe('unknown');
  expect(await snapshot()).toEqual(before);
  const decision = await task!.creation!.prepare();
  expect(decision.original).toEqual(e.row);
  expect(await decision.cancel()).toBe('cancelled');
  expect(await offlineDb.mutationQueue.count()).toBe(0);
  expect((await entry()).row).toEqual(e.row);
  expect(transport.rpc.mock.calls.every((c) => c[0] === 'get_family_planning_governance_outcome_v1')).toBe(true);
});
it.each(['session', 'source', 'disposed', 'repository', 'qualification'] as const)(
  'a cold recovery task retires when %s changes',
  async (key) => {
    await (await open()).prepare(args());
    const task = await coldRecovery().inspect();
    expect(task).not.toBeNull();
    const before = await snapshot();
    transport.rpc.mockClear();
    if (key === 'session') sid = other;
    else if (key === 'source') transport.source = 'https://other.invalid';
    else if (key === 'disposed') disposed = true;
    else if (key === 'repository') fixture.repo.clear();
    else vi.stubEnv('VITE_FAMILY_PLANNING_GOVERNANCE_QUALIFICATION', '');
    await expect(task!.check()).rejects.toThrow();
    expect(transport.rpc).not.toHaveBeenCalled();
    expect(await snapshot()).toEqual(before);
  }
);
it('unrelated pending work refuses cold planning recovery without losing either original', async () => {
  await (await open()).prepare(args());
  await offlineDb.mutationQueue.add({
    id: other,
    tripId: native,
    method: 'POST',
    url: '/trips/' + trip + '/x',
    body: {},
    status: 'pending',
    attempts: 0,
    createdAt: 0,
    schemaVersion: 2,
  } as QueuedMutation);
  const before = await snapshot();
  transport.rpc.mockClear();
  expect(await coldRecovery().inspect()).toBeNull();
  expect(transport.rpc).not.toHaveBeenCalled();
  expect(await snapshot()).toEqual(before);
});
it('changed journal bytes refuse cold inspection without deletion', async () => {
  const e = await (await open()).prepare(args());
  await offlineDb.mutationQueue.update(e.id, { attempts: 9 });
  const before = await snapshot();
  transport.rpc.mockClear();
  await expect(coldRecovery().inspect()).rejects.toThrow();
  expect(transport.rpc).not.toHaveBeenCalled();
  expect(await snapshot()).toEqual(before);
});
it('native never gains the new cold planning route', async () => {
  await (await open()).prepare(args());
  transport.native = true;
  transport.rpc.mockClear();
  expect(await coldRecovery().inspect()).toBeNull();
  expect(transport.rpc).not.toHaveBeenCalled();
});
