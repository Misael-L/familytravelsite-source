import {
  parseReceiptOriginal,
  parseReceiptReviewOriginal,
  type ReceiptOutcome,
  type ReceiptReviewOutcome,
} from '@family/backend/lib/costs/receiptCommands';
import type { ReceiptRpc } from '@family/backend/supabase/receiptRpc';
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import wire from '../../../../family-backend/tests/receiptCommandsSqlFixture.json';
import * as frozen from '../../../tests/fixtures/originalCommandArchive-bc3e8fd';
import { resetOfflineTestDatabase } from '../../../tests/helpers/offlineDb';
import { resetAllStores } from '../../../tests/helpers/store';
import { installTestLocks } from '../../../tests/helpers/webLocks';
import { invalidateOfflineSession, offlineDb } from '../../db/offlineDb';
import {
  ORIGINAL_COMMAND_ARCHIVE_KEY as KEY,
  originalCommandDomains,
  originalCommandMetadata,
  originalCommandPending,
} from '../../db/originalCommandArchive';
import { useTripStore } from '../../store/tripStore';
import { setAuthed } from '../../sync/authGate';
import { mutationQueue } from '../../sync/mutationQueue';
import { _resetNetworkMode, setForcedOffline } from '../../sync/networkMode';
import { installFamilyCommandRetention } from '../../sync/retainedCommand';
import { captureWriteSession } from '../../sync/writeSession';
import { checkedReceiptArchiveEntry, preserveReceiptDecision, receiptArchiveSnapshot } from './receiptArchive';
import { checkedReceiptResult, receiptQueue, type RetainedReceipt } from './receiptOriginal';
import { ReceiptRecoverySession } from './receiptRecoverySession';
import { FamilyFrontendRepository, type FamilySession } from './repository';

const env = vi.hoisted(() => ({ source: 'http://127.0.0.1:58071' }));
vi.mock('./legacy/data/supabase/env', () => ({ getSupabaseUrl: () => env.source }));
const transport = vi.hoisted(() => ({ rpc: vi.fn(), auth: vi.fn(), client: {} as { rpc: ReturnType<typeof vi.fn> } }));
vi.mock('@family/backend/supabase/client', () => ({ getSupabaseBrowserClient: () => transport.client }));
vi.mock('@family/backend/supabase/env', () => ({ getSupabaseUrl: () => env.source }));
vi.mock('@family/backend/supabase/stayRpc', () => ({ stayAuthIdentity: () => transport.auth() }));
let original: RetainedReceipt,
  repo: FamilyFrontendRepository,
  user: FamilySession,
  sid: string,
  native: number,
  active: boolean,
  stop: () => void;
let response: ReceiptOutcome | ReceiptReviewOutcome;
const rpc = vi.fn<ReceiptRpc>();
const entries = async () => originalCommandDomains(await offlineDb.syncMeta.get(KEY));
const row = () => offlineDb.mutationQueue.get(original.command.operation_id);
const auth = async () => ({ user_id: user.userId, session_id: sid });
const required = <T>(v: T | undefined | null): T => {
  if (v == null) throw Error('Missing fixture');
  return v;
};
async function retain() {
  await receiptQueue.retain(captureWriteSession(), original, native);
  return required(await row());
}
function recover(expected: Awaited<ReturnType<typeof retain>>, p = original, cold = false) {
  return new ReceiptRecoverySession(repo, { source: () => env.source, disposed: () => !active, cold }, p, {
    expected,
    call: rpc,
    auth,
  });
}
function proposed() {
  const p = structuredClone(parseReceiptOriginal(original));
  p.command.publication = 'propose';
  original = parseReceiptOriginal(p);
  response = {
    ...structuredClone(wire.outcome),
    current_scope: p.command.scope,
    status: 'proposed',
    acknowledgement: {
      ...structuredClone(wire.ack),
      status: 'proposed',
      changed: false,
      trip_revision_after: null,
      expense_revision_after: null,
      receipt_state_sha256_after: null,
      proposal_id: wire.proposal.proposal_id,
    },
  } as ReceiptOutcome;
}
beforeEach(async () => {
  resetAllStores();
  await resetOfflineTestDatabase();
  installTestLocks();
  _resetNetworkMode();
  setAuthed(true);
  vi.stubEnv('VITE_FAMILY_EXPENSE_READ_QUALIFICATION', 'local-v5');
  vi.stubEnv('VITE_FAMILY_EXPENSE_COMMAND_QUALIFICATION', 'local-original-v1');
  vi.stubEnv('VITE_FAMILY_RECEIPT_RECOVERY_QUALIFICATION', 'local-original-v1');
  env.source = 'http://127.0.0.1:58071';
  active = true;
  original = parseReceiptOriginal({
    format: 'family.expense-receipt-intent.v1',
    source_url: env.source,
    command: wire.original,
  });
  const s = original.command.scope;
  sid = s.session_id;
  user = {
    userId: s.user_id,
    personId: s.person_id,
    familyId: s.family_id,
    user: {
      username: 'Synthetic receipt',
      email: 'receipt@fixture.invalid',
      avatar_url: null,
      created_at: '2026-01-01',
    },
  };
  repo = new FamilyFrontendRepository(
    async () => user,
    undefined,
    () => ({ source: env.source, userId: user.userId, personId: user.personId, familyId: user.familyId })
  );
  await repo.session();
  native = (await repo.views()).ids.register('trip', s.trip_id);
  useTripStore.setState({ trip: { id: native } as never });
  response = structuredClone(wire.outcome) as ReceiptOutcome;
  rpc.mockReset().mockImplementation(async () => ({
    ...structuredClone(response),
    current_scope: { ...response.current_scope, session_id: sid },
  }));
  transport.auth.mockReset().mockImplementation(auth);
  transport.rpc.mockReset().mockImplementation(async () => ({
    data: { ...structuredClone(response), current_scope: { ...response.current_scope, session_id: sid } },
    error: null,
  }));
  transport.client = { rpc: transport.rpc };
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
it('recovers actual SQL acceptance after a database reopen and successor sign-in without replay', async () => {
  const expected = await retain(),
    restored = JSON.parse(JSON.stringify(original));
  offlineDb.close();
  await offlineDb.open();
  sid = crypto.randomUUID();
  useTripStore.setState({ trip: null });
  const result = await recover(expected, restored, true).reconcile();
  expect(result.status).toBe('committed');
  expect(result.read_current_required).toBe(true);
  expect(await row()).toBeUndefined();
  expect((await entries())?.receipt_commands[0].row.body).toEqual(restored);
  expect(rpc).toHaveBeenCalledExactlyOnceWith('get_family_receipt_link_outcome_v1', {
    p_command: original.command,
    p_cancel: false,
  });
  expect(useTripStore.getState().trip).toBeNull();
});
it('recovers a reviewer original under the reviewer identity without re-reviewing or impersonating its author', async () => {
  original = parseReceiptReviewOriginal({
    format: 'family.expense-receipt-review-intent.v1',
    source_url: env.source,
    command: wire.review_original,
    proposal: wire.proposal,
  });
  response = structuredClone(wire.review_outcome) as ReceiptReviewOutcome;
  const expected = await retain();
  sid = crypto.randomUUID();
  await recover(expected).reconcile();
  expect((await entries())?.receipt_reviews[0].row.body).toEqual(original);
  expect(rpc).toHaveBeenCalledExactlyOnceWith('get_family_receipt_link_review_outcome_v1', {
    p_command: original.command,
    p_cancel: false,
  });
  expect(await row()).toBeUndefined();
});
it('keeps an unknown request intact without rebuilding a context, dispatching or deleting files', async () => {
  response = { ...response, status: 'unknown', acknowledgement: null };
  const expected = await retain();
  expect((await recover(expected).reconcile()).status).toBe('unknown');
  expect(await row()).toEqual(expected);
  expect(await entries()).toEqual(originalCommandDomains(undefined));
  expect(rpc.mock.calls.map((c) => c[0])).toEqual(['get_family_receipt_link_outcome_v1']);
});
it('durably arms cancellation before a lost reply and a fresh owner finishes it without sending a save', async () => {
  const expected = await retain();
  rpc.mockImplementationOnce(async () => {
    expect(originalCommandPending(await offlineDb.syncMeta.get(KEY))).toBe(true);
    throw Error('Lost cancellation reply');
  });
  await expect(recover(expected).reconcile(true)).rejects.toThrow('Lost cancellation reply');
  expect(await row()).toEqual(expected);
  expect((await entries())?.receipt_commands[0].state).toBe('pending');
  response = { ...response, status: 'cancelled', acknowledgement: null };
  sid = crypto.randomUUID();
  await recover(expected).reconcile(true);
  expect((await entries())?.receipt_commands[0].state).toBe('cancelled');
  expect(await row()).toBeUndefined();
  expect(
    rpc.mock.calls.every(
      (c) => c[0] === 'get_family_receipt_link_outcome_v1' && 'p_cancel' in c[1] && c[1].p_cancel === true
    )
  ).toBe(true);
});
it('does not drop an original when acceptance parsing fails', async () => {
  const expected = await retain();
  rpc.mockResolvedValueOnce({ ...response, operation_id: crypto.randomUUID() });
  await expect(recover(expected).reconcile()).rejects.toThrow();
  expect(await row()).toEqual(expected);
  expect(await offlineDb.syncMeta.get(KEY)).toBeUndefined();
});
it.each(['source', 'person', 'session', 'view', 'disposed', 'database'] as const)(
  'refuses stale success and error after %s drift',
  async (kind) => {
    const expected = await retain(),
      engine = recover(expected);
    rpc.mockImplementationOnce(async () => {
      if (kind === 'source') env.source = 'https://other.invalid';
      if (kind === 'person') user = { ...user, personId: crypto.randomUUID() };
      if (kind === 'session') sid = crypto.randomUUID();
      if (kind === 'view') useTripStore.setState({ trip: { id: native + 1 } as never });
      if (kind === 'disposed') active = false;
      if (kind === 'database') invalidateOfflineSession();
      return response;
    });
    await expect(engine.reconcile()).rejects.toThrow();
    expect(await row()).toEqual(expected);
    expect(await offlineDb.syncMeta.get(KEY)).toBeUndefined();
  }
);
it('rejects a failed response after session drift before exposing its old error', async () => {
  const expected = await retain();
  rpc.mockImplementationOnce(async () => {
    sid = crypto.randomUUID();
    throw Error('Old reply');
  });
  await expect(recover(expected).reconcile()).rejects.not.toThrow('Old reply');
  expect(await row()).toEqual(expected);
});
it('leaves a concurrently changed row and all archive data untouched', async () => {
  const expected = await retain();
  rpc.mockImplementationOnce(async () => {
    await offlineDb.mutationQueue.update(expected.id, { attempts: 3 });
    return response;
  });
  await expect(recover(expected).reconcile()).rejects.toThrow();
  expect((await row())?.attempts).toBe(3);
  expect(await offlineDb.syncMeta.get(KEY)).toBeUndefined();
});
it('coalesces one inspection, refuses a competing cancellation and serializes another owner with the queue lock', async () => {
  const expected = await retain();
  let release!: () => void;
  const wait = new Promise<void>((r) => {
    release = r;
  });
  rpc.mockImplementationOnce(async () => {
    await wait;
    return response;
  });
  const engine = recover(expected),
    first = engine.reconcile();
  expect(engine.reconcile()).toBe(first);
  await expect(engine.reconcile(true)).rejects.toThrow();
  const second = recover(expected).reconcile();
  release();
  await Promise.all([first, second]);
  expect(rpc).toHaveBeenCalledTimes(2);
  expect((await entries())?.receipt_commands).toHaveLength(1);
});
it('does not admit a receipt recovery without qualification or a cross-tab lock', async () => {
  const expected = await retain();
  vi.stubEnv('VITE_FAMILY_RECEIPT_RECOVERY_QUALIFICATION', '');
  expect(() => recover(expected)).toThrow();
  vi.stubEnv('VITE_FAMILY_RECEIPT_RECOVERY_QUALIFICATION', 'local-original-v1');
  Object.defineProperty(navigator, 'locks', { value: undefined, configurable: true });
  await expect(recover(expected).reconcile()).rejects.toThrow('lock');
  expect(rpc).not.toHaveBeenCalled();
  expect(await row()).toEqual(expected);
});
it('keeps offline work intact and makes no authenticated request', async () => {
  const expected = await retain();
  setForcedOffline(true);
  await expect(recover(expected).reconcile()).rejects.toThrow();
  expect(rpc).not.toHaveBeenCalled();
  expect(await row()).toEqual(expected);
});
it('preserves proposed acceptance during cancellation and refuses a regressing unknown', async () => {
  proposed();
  const expected = await retain();
  await recover(expected).reconcile();
  expect((await entries())?.receipt_commands[0].state).toBe('proposed');
  rpc.mockRejectedValueOnce(Error('Lost reply'));
  await expect(recover(expected).reconcile(true)).rejects.toThrow('Lost reply');
  const pending = required((await entries())?.receipt_commands[0]);
  expect(pending.state).toBe('pending');
  expect(checkedReceiptArchiveEntry(pending).outcome?.status).toBe('proposed');
  response = { ...response, status: 'unknown', acknowledgement: null };
  await expect(recover(expected).reconcile()).rejects.toThrow();
  expect((await entries())?.receipt_commands[0]).toEqual(pending);
});
it('rejects terminal proof regression and changed acknowledgement bytes', async () => {
  const expected = await retain();
  await recover(expected).reconcile();
  const originalMeta = await offlineDb.syncMeta.get(KEY);
  response = { ...response, status: 'unknown', acknowledgement: null };
  await expect(recover(expected).reconcile()).rejects.toThrow();
  response = structuredClone(wire.outcome) as ReceiptOutcome;
  required(response.acknowledgement).receipt_state_sha256_after = 'a'.repeat(64);
  await expect(recover(expected).reconcile()).rejects.toThrow();
  expect(await offlineDb.syncMeta.get(KEY)).toEqual(originalMeta);
});
it('checks row hashes and domain dialects before touching the server', async () => {
  const expected = await retain();
  await recover(expected).reconcile();
  const meta = required(await offlineDb.syncMeta.get(KEY));
  const domains = required(originalCommandDomains(meta));
  domains.receipt_commands[0].row_sha256 = 'a'.repeat(64);
  await offlineDb.syncMeta.put(originalCommandMetadata(meta, 'receipt_commands', domains.receipt_commands));
  rpc.mockClear();
  await expect(recover(expected).reconcile()).rejects.toThrow();
  expect(rpc).not.toHaveBeenCalled();
  const moved = originalCommandMetadata(undefined, 'receipt_reviews', domains.receipt_commands);
  await offlineDb.syncMeta.put(moved);
  await expect(receiptArchiveSnapshot(captureWriteSession())).rejects.toThrow();
});
it('retains earlier domains exactly and makes the v15 journal opaque to a frozen v14 client', async () => {
  const expected = await retain();
  await recover(expected).reconcile();
  const meta = await offlineDb.syncMeta.get(KEY);
  expect(frozen.originalCommandDomains(meta)).toBeNull();
  expect(frozen.originalCommandPending(meta)).toBe(true);
  expect(() => frozen.originalCommandMetadata(meta, 'expense_reviews', [])).toThrow();
  const before = required(originalCommandDomains(meta)),
    next = originalCommandMetadata(meta, 'expense_reviews', []);
  expect(originalCommandDomains(next)?.receipt_commands).toEqual(before.receipt_commands);
  expect((next.familyBookingCreationArchive as { format: string }).format).toBe('family.original-command-archive.v15');
});
it('refuses cross-domain operation reuse and proof attribution to another Family', async () => {
  const expected = await retain();
  await recover(expected).reconcile();
  const other = structuredClone(original);
  other.command.scope.family_id = crypto.randomUUID();
  expect(() => checkedReceiptResult(response, other)).toThrow();
  const collision = structuredClone(original);
  collision.command.scope.trip_id = crypto.randomUUID();
  await expect(receiptQueue.retain(captureWriteSession(), collision, native + 1)).rejects.toThrow();
  const before = await receiptArchiveSnapshot(captureWriteSession());
  await expect(
    preserveReceiptDecision(captureWriteSession(), before, { ...expected, attempts: 99 }, response)
  ).rejects.toThrow();
});

it('uses the authenticated Supabase adapter by default after durable retention', async () => {
  const expected = await retain();
  sid = crypto.randomUUID();
  const engine = new ReceiptRecoverySession(repo, { source: () => env.source, disposed: () => !active }, original, {
    expected,
  });
  expect((await engine.reconcile()).status).toBe('committed');
  expect(transport.rpc).toHaveBeenCalledExactlyOnceWith('get_family_receipt_link_outcome_v1', {
    p_command: original.command,
    p_cancel: false,
  });
  expect(transport.auth).toHaveBeenCalled();
  expect(rpc).not.toHaveBeenCalled();
  expect(await row()).toBeUndefined();
});
it('generic flush preserves receipt originals and cannot bypass dedicated recovery', async () => {
  const expected = await retain();
  await mutationQueue.flush();
  expect(await row()).toEqual(expected);
  expect(rpc).not.toHaveBeenCalled();
  expect(transport.rpc).not.toHaveBeenCalled();
});

it('keeps receipt cancellation proofs out of the historical expense dialect', () => {
  const entry = {
    id: original.command.operation_id,
    row: { id: original.command.operation_id } as never,
    row_sha256: 'a'.repeat(64),
    state: 'pending' as const,
    proof: { format: 'family.receipt-cancellation.v1', previous_outcome: {} },
  };
  expect(() => originalCommandMetadata(undefined, 'expense_commands', [entry])).toThrow();
});
