/** Synthetic localhost fixture: real IndexedDB/Web Locks, modeled transport only. */
import {
  createExpensePlanningDeleteCommandClient,
  prepareExpensePlanningDeleteReviewOriginal,
} from '@family/backend/lib/costs/expensePlanningDeleteCommand';
import wire from '../../../family-backend/tests/expensePlanningDeleteCommandSqlFixture.json';
import {
  currentOfflineDatabase,
  detachOfflineDatabase,
  offlineDb,
  reopenAnonymous,
  reopenForUser,
} from '../../src/db/offlineDb';
import { originalCommandMetadata } from '../../src/db/originalCommandArchive';
import { installSourcePolicy, sourceOwnerName, type SourceDatabaseOwner } from '../../src/db/sourceDatabase';
import {
  checkedExpensePlanningDeleteEntry,
  readExpensePlanningDeleteJournal,
} from '../../src/integrations/family/expensePlanningDeleteJournal';
import { createExpensePlanningDeleteRecovery } from '../../src/integrations/family/expensePlanningDeleteRecovery';
import { setAuthed } from '../../src/sync/authGate';
import { setForcedOffline } from '../../src/sync/networkMode';
import { prepareOriginalWorkExport } from '../../src/sync/originalWorkExport';
import { captureWriteSession } from '../../src/sync/writeSession';
const records = wire.records as any,
  source = 'http://127.0.0.1:58071',
  native = 47;
let p: any,
  scope: any,
  current: SourceDatabaseOwner,
  selected: SourceDatabaseOwner,
  active = true,
  enabled = true,
  server = 'unknown',
  mode = '',
  calls: string[] = [],
  gate: Promise<void>,
  release: () => void;
let work: ReturnType<typeof createExpensePlanningDeleteRecovery>, pending: Promise<any> | undefined, last: any;
const original = (kind: string) =>
  kind === 'review'
    ? prepareExpensePlanningDeleteReviewOriginal({
        source_url: source,
        operation_id: records.approve_original.operation_id,
        decision: 'approve',
        note: null,
        proposal: records.proposal_detail,
      })
    : {
        format: 'family.expense-fx-delete-intent.v2',
        source_url: source,
        command: structuredClone(kind === 'propose' ? records.proposal_original : records.planned_original),
      };
const ack = () =>
  structuredClone(
    p.format === 'family.expense-fx-delete-review-intent.v2'
      ? records.approve_ack
      : p.command.publication === 'propose'
        ? records.proposal_ack
        : records.direct_ack
  );
const check = () => {
  if (!active) throw Error('Disposed');
};
const transport = {
  save: async () => {
    calls.push('save');
    if ((await snapshot()).phase !== 'attempted') throw Error('Missing durable attempt');
    if (mode === 'pause') await gate;
    server =
      p.format === 'family.expense-fx-delete-review-intent.v2' || p.command.publication === 'direct'
        ? 'committed'
        : 'proposed';
    if (mode === 'lost') throw Error('Lost commit reply');
    return ack();
  },
  review: async () => transport.save(),
  outcome: async (_p: unknown, cancel: boolean) => {
    calls.push(cancel ? 'cancel' : 'inspect');
    if (cancel && server === 'unknown') server = 'cancelled';
    if (mode === 'lostCancel' && cancel) throw Error('Lost stop reply');
    return {
      format: 'family.expense-fx-delete-outcome.v2',
      operation_id: p.command.operation_id,
      expense_id: ack().expense_id,
      current_scope: structuredClone(scope),
      status: server,
      acknowledgement: ['committed', 'proposed'].includes(server) ? ack() : null,
    };
  },
  proposal: async () => {
    throw Error('No implicit read');
  },
  proposals: async () => {
    throw Error('No implicit read');
  },
};
const client = createExpensePlanningDeleteCommandClient(transport, {
  source: () => source,
  scope: () => scope,
  surface: 'web',
  assertCurrent: check,
});
const open = () =>
  createExpensePlanningDeleteRecovery(captureWriteSession(), scope, native, client, {
    assertCurrent: check,
    canDispatch: () => enabled,
    fence: async () => check(),
    beforeSend: async () => check(),
  });
async function init(kind = 'direct', status = 'unknown') {
  p = original(kind);
  scope = structuredClone(p.command.scope);
  active = true;
  enabled = true;
  server = status;
  mode = '';
  calls = [];
  current = {
    format: 'family.native-owner.v1',
    source,
    native_user: 296300,
    user_id: scope.user_id,
    person_id: scope.person_id,
    family_id: scope.family_id,
  };
  selected = current;
  await reopenAnonymous();
  installSourcePolicy({ select: binding, read: binding });
  setAuthed(true);
  await reopenForUser(current.native_user);
  work = open();
  return snapshot();
}
async function binding() {
  const captured = current,
    name = await sourceOwnerName(captured);
  return {
    name,
    owner: captured,
    current: () => active && current === captured,
    writable: () => active && current === captured,
    initialize: () => active && current === captured,
  };
}
async function snapshot() {
  const state = await readExpensePlanningDeleteJournal(captureWriteSession());
  const e = state.entries[0];
  return {
    entry: e,
    phase: e ? checkedExpensePlanningDeleteEntry(e).phase : null,
    rows: state.rows.length,
    meta: state.meta,
    calls: [...calls],
    db: currentOfflineDatabase().name,
    version: currentOfflineDatabase().verno,
  };
}
async function action(kind: string, e: any) {
  try {
    const result = await (work as any)[kind](e);
    return { ok: true, result };
  } catch (error) {
    return { ok: false, error: String(error) };
  }
}
async function cold() {
  currentOfflineDatabase().close();
  detachOfflineDatabase();
  await reopenForUser(current.native_user);
  work = open();
  return snapshot();
}
Object.assign(window, {
  __removalJournal: {
    init,
    snapshot,
    cold,
    retain: () => work.retain(p),
    action,
    mode: (value: string) => {
      mode = value;
      if (value === 'pause')
        gate = new Promise((r) => {
          release = r;
        });
    },
    start: (kind: string, e: any) => {
      pending = action(kind, e).then((r) => {
        last = r;
        return r;
      });
    },
    result: () => pending,
    release: () => release?.(),
    offline: (value: boolean) => setForcedOffline(value),
    session: () => {
      scope = { ...scope, session_id: 'fc296300-0000-4000-8000-000000000001' };
      work = open();
    },
    noLocks: () => Object.defineProperty(navigator, 'locks', { value: undefined, configurable: true }),
    async switchAccount(back = false) {
      current = back
        ? selected
        : {
            ...selected,
            user_id: 'fc296300-0000-4000-8000-000000000002',
            person_id: 'fc296300-0000-4000-8000-000000000003',
            native_user: 296301,
          };
      await reopenForUser(current.native_user);
      return { rows: await offlineDb.mutationQueue.count(), db: currentOfflineDatabase().name };
    },
    async capacity() {
      const entries = Array.from({ length: 1000 }, (_, i) => ({
        id: 'history-' + i,
        row: { id: 'history-' + i, body: { zero: -0 } } as any,
        row_sha256: 'a'.repeat(64),
        state: 'committed' as const,
        proof: {},
      }));
      await offlineDb.syncMeta.put(originalCommandMetadata(undefined, 'expense_commands', entries));
    },
    async export() {
      const result = await prepareOriginalWorkExport();
      try {
        const body = JSON.parse(await result.blob.text());
        return { format: body.format, payload: body.payload };
      } finally {
        result.dispose();
      }
    },
  },
});
