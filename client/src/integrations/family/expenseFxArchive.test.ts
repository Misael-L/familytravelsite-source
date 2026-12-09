import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import wire from '../../../../family-backend/tests/expenseFxReviewSqlFixture.json';
import * as frozen from '../../../tests/fixtures/originalCommandArchive-b275e36';
import { familyImportFixture } from '../../../tests/helpers/familyImport';
import { resetOfflineTestDatabase } from '../../../tests/helpers/offlineDb';
import { resetAllStores } from '../../../tests/helpers/store';
import { installTestLocks } from '../../../tests/helpers/webLocks';
import type { QueuedMutation } from '../../db/offlineDb';
import { invalidateOfflineSession, offlineDb } from '../../db/offlineDb';
import {
  ORIGINAL_COMMAND_ARCHIVE_KEY as KEY,
  originalCommandDomains,
  originalCommandMetadata,
  originalCommandPending,
  type OriginalCommandEntry,
} from '../../db/originalCommandArchive';
import { setAuthed } from '../../sync/authGate';
import { mutationQueue } from '../../sync/mutationQueue';
import { _resetNetworkMode, setForcedOffline } from '../../sync/networkMode';
import { installFamilyCommandRetention } from '../../sync/retainedCommand';
import { captureWriteSession } from '../../sync/writeSession';
import { checkedExpenseFxArchiveEntry, expenseFxArchiveSnapshot, preserveExpenseFxDecision } from './expenseFxArchive';
import {
  checkedExpenseFxResult,
  expenseFxOriginalDomain,
  expenseFxQueue,
  parseRetainedExpenseFx,
  type RetainedExpenseFx,
} from './expenseFxOriginal';
const records: Record<string, any> = process.env.FAMILY_FX_REVIEW_SQL_FIXTURE
  ? JSON.parse(readFileSync(process.env.FAMILY_FX_REVIEW_SQL_FIXTURE, 'utf8')).records
  : wire.records;
const source = 'https://fixture.invalid';
let fixture: Awaited<ReturnType<typeof familyImportFixture>>,
  original: RetainedExpenseFx,
  native: number,
  stop: () => void;
const dialects = ['save', 'delete', 'save-review', 'delete-review'] as const;
type Dialect = (typeof dialects)[number];
async function select(dialect: Dialect, label = 'approved') {
  const del = dialect.startsWith('delete'),
    review = dialect.endsWith('review'),
    prefix = `${del ? 'delete' : 'save'}_${label}`;
  original = parseRetainedExpenseFx(
    review
      ? {
          format: del ? 'family.expense-fx-delete-review-intent.v1' : 'family.expense-fx-review-intent.v1',
          source_url: source,
          command: records[`${prefix}_review`],
          proposal: records[`${prefix}_detail`].payload,
        }
      : {
          format: del ? 'family.expense-fx-delete-intent.v1' : 'family.expense-fx-intent.v1',
          source_url: source,
          command: records[`${prefix}_author_command`],
        }
  );
  const s = original.command.scope,
    owner = {
      format: 'family.native-owner.v1' as const,
      source,
      user_id: s.user_id,
      person_id: s.person_id,
      family_id: s.family_id,
      native_user: 27499,
    };
  if (fixture) await fixture.switchTo(owner);
  else fixture = await familyImportFixture(owner);
  native = (await fixture.repo.views()).ids.register('trip', s.trip_id);
  return {
    prefix,
    outcome: checkedExpenseFxResult(records[`${prefix}_${review ? 'outcome' : 'author_outcome'}`], original),
  };
}
const row = () => offlineDb.mutationQueue.get(original.command.operation_id);
const entries = async () => originalCommandDomains(await offlineDb.syncMeta.get(KEY));
async function retain() {
  await expenseFxQueue.retain(captureWriteSession(), original, native);
  const r = await row();
  if (!r) throw Error('missing original');
  return r;
}
beforeEach(async () => {
  resetAllStores();
  await resetOfflineTestDatabase();
  installTestLocks();
  _resetNetworkMode();
  setAuthed(true);
  fixture = undefined as never;
  await select('save');
  stop = installFamilyCommandRetention();
});
afterEach(async () => {
  stop();
  await fixture.close();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  _resetNetworkMode();
  setAuthed(false);
  await resetOfflineTestDatabase();
});
it.each(dialects)(
  'retains the exact %s original across reopen before atomically preserving its actual SQL outcome',
  async (dialect) => {
    const { outcome } = await select(dialect),
      r = await retain(),
      body = structuredClone(original);
    offlineDb.close();
    await offlineDb.open();
    expect((await row())?.body).toEqual(body);
    await preserveExpenseFxDecision(
      captureWriteSession(),
      await expenseFxArchiveSnapshot(captureWriteSession()),
      r,
      outcome
    );
    expect(await row()).toBeUndefined();
    const es = (await entries())![expenseFxOriginalDomain(original)];
    expect(es[0].row).toEqual(r);
    expect(checkedExpenseFxArchiveEntry(es[0]).outcome).toEqual(outcome);
    expect(frozen.originalCommandDomains(await offlineDb.syncMeta.get(KEY))).toBeNull();
    expect(frozen.originalCommandPending(await offlineDb.syncMeta.get(KEY))).toBe(true);
    expect(await expenseFxArchiveSnapshot(captureWriteSession())).toMatchObject({ entries: es });
  }
);
it.each(dialects)(
  'durably records %s cancellation before I/O and keeps unknown evidence unresolved',
  async (dialect) => {
    const { prefix } = await select(dialect, dialect.endsWith('review') ? 'cancelled' : 'withdrawn'),
      r = await retain(),
      owner = captureWriteSession();
    await preserveExpenseFxDecision(owner, await expenseFxArchiveSnapshot(owner), r, null);
    expect(await row()).toEqual(r);
    expect(originalCommandPending(await offlineDb.syncMeta.get(KEY))).toBe(true);
    offlineDb.close();
    await offlineDb.open();
    const o = captureWriteSession(),
      snapshot = await expenseFxArchiveSnapshot(o),
      e = snapshot.entries[0];
    expect(checkedExpenseFxArchiveEntry(e).cancelling).toBe(true);
    const review = dialect.endsWith('review'),
      unknown = review
        ? records[`${prefix}_unknown`]
        : { ...records[`${prefix}_author_outcome`], status: 'unknown', acknowledgement: null };
    await expect(preserveExpenseFxDecision(o, snapshot, r, unknown)).rejects.toThrow();
    expect(await row()).toEqual(r);
    expect((await entries())![expenseFxOriginalDomain(original)][0]).toEqual(e);
    const terminal = records[`${prefix}_${review ? 'outcome' : 'author_outcome'}`];
    await preserveExpenseFxDecision(o, await expenseFxArchiveSnapshot(o), r, terminal);
    expect(await row()).toBeUndefined();
  }
);
it.each(['save', 'delete'] as const)(
  'keeps a %s proposed receipt through cancellation intent and later approval',
  async (dialect) => {
    const { prefix, outcome } = await select(dialect),
      r = await retain(),
      o = captureWriteSession(),
      proposed = checkedExpenseFxResult(records[`${prefix}_author_proposed`], original);
    await preserveExpenseFxDecision(o, await expenseFxArchiveSnapshot(o), r, proposed);
    const first = (await entries())![expenseFxOriginalDomain(original)][0];
    expect(first.state).toBe('proposed');
    expect(await row()).toBeUndefined();
    await preserveExpenseFxDecision(o, await expenseFxArchiveSnapshot(o), first.row, null);
    const pending = (await entries())![expenseFxOriginalDomain(original)][0];
    expect(pending.state).toBe('pending');
    expect(checkedExpenseFxArchiveEntry(pending).outcome).toEqual(proposed);
    await preserveExpenseFxDecision(o, await expenseFxArchiveSnapshot(o), first.row, proposed);
    expect((await entries())![expenseFxOriginalDomain(original)][0]).toEqual(pending);
    await preserveExpenseFxDecision(o, await expenseFxArchiveSnapshot(o), first.row, outcome);
    expect((await entries())![expenseFxOriginalDomain(original)][0].state).toBe('committed');
    await expect(
      preserveExpenseFxDecision(o, await expenseFxArchiveSnapshot(o), first.row, proposed)
    ).rejects.toThrow();
  }
);
it.each(['save-review', 'delete-review'] as const)(
  'preserves %s supersession without resolving or replaying its author',
  async (dialect) => {
    const { outcome } = await select(dialect, 'withdrawn'),
      r = await retain(),
      o = captureWriteSession();
    expect(outcome.status).toBe('superseded');
    await preserveExpenseFxDecision(o, await expenseFxArchiveSnapshot(o), r, outcome);
    expect(await row()).toBeUndefined();
    expect((await entries())![expenseFxOriginalDomain(original)][0].state).toBe('superseded');
  }
);
it.each(['row', 'metadata', 'owner', 'write-failure'] as const)(
  'preserves the original if %s changes before archival completes',
  async (kind) => {
    const { outcome } = await select('save'),
      r = await retain(),
      o = captureWriteSession(),
      before = await expenseFxArchiveSnapshot(o);
    if (kind === 'row') await offlineDb.mutationQueue.update(r.id, { lastError: 'Changed later' });
    if (kind === 'metadata') await offlineDb.syncMeta.put(originalCommandMetadata(undefined, 'expense_bundles', []));
    if (kind === 'owner') invalidateOfflineSession();
    if (kind === 'write-failure') vi.spyOn(offlineDb.syncMeta, 'put').mockRejectedValueOnce(Error('quota'));
    await expect(preserveExpenseFxDecision(o, before, r, outcome)).rejects.toThrow();
    expect(await row()).toBeDefined();
    expect((await entries())?.expense_fx_commands).toEqual([]);
  }
);
it.each(['body', 'url', 'native', 'syncing', 'extra', 'proof', 'hash', 'domain'] as const)(
  'refuses tampered %s recovery evidence',
  async (kind) => {
    const { outcome } = await select('save'),
      r = await retain(),
      o = captureWriteSession();
    if (['body', 'url', 'native', 'syncing', 'extra'].includes(kind)) {
      const bad = structuredClone(r) as QueuedMutation;
      if (kind === 'body') (bad.body as any).command.context.desired.name = 'Changed';
      if (kind === 'url') bad.url += '/elsewhere';
      if (kind === 'native') bad.tripId = 0;
      if (kind === 'syncing') bad.status = 'syncing';
      if (kind === 'extra') (bad as any).delete_on_success = true;
      await offlineDb.mutationQueue.put(bad);
      await expect(preserveExpenseFxDecision(o, await expenseFxArchiveSnapshot(o), bad, outcome)).rejects.toThrow();
      expect(await row()).toEqual(bad);
      return;
    }
    await preserveExpenseFxDecision(o, await expenseFxArchiveSnapshot(o), r, outcome);
    const meta = await offlineDb.syncMeta.get(KEY),
      d = originalCommandDomains(meta)!,
      e = d.expense_fx_commands[0];
    if (kind === 'proof') (e.proof as any).outcome.acknowledgement.fx_sha256_after = 'a'.repeat(64);
    if (kind === 'hash') e.row_sha256 = 'a'.repeat(64);
    if (kind === 'domain') {
      d.expense_fx_commands = [];
      d.expense_fx_deletions = [e];
    }
    const next = { ...meta!, familyBookingCreationArchive: { format: 'family.original-command-archive.v17', ...d } };
    await offlineDb.syncMeta.put(next);
    await expect(expenseFxArchiveSnapshot(o)).rejects.toThrow();
    expect(await offlineDb.syncMeta.get(KEY)).toEqual(next);
  }
);
it('keeps unrelated originals, proof bytes and present undefined metadata while upgrading v16', async () => {
  const legacy: OriginalCommandEntry = {
    id: 'unrelated',
    row: { id: 'unrelated', body: { literal: undefined, zero: -0 } } as QueuedMutation,
    row_sha256: 'a'.repeat(64),
    state: 'committed',
    proof: { literal: undefined },
  };
  await offlineDb.syncMeta.put(frozen.originalCommandMetadata(undefined, 'expense_bundles', [legacy]));
  const { outcome } = await select('save'),
    r = await retain(),
    o = captureWriteSession();
  await preserveExpenseFxDecision(o, await expenseFxArchiveSnapshot(o), r, outcome);
  const kept = (await entries())!.expense_bundles[0];
  expect(kept).toEqual(legacy);
  expect(Object.prototype.hasOwnProperty.call(kept.row.body, 'literal')).toBe(true);
  expect(Object.is((kept.row.body as any).zero, -0)).toBe(true);
});
it('refuses an unsupported journal and ownership mismatch before retaining anything', async () => {
  const meta = originalCommandMetadata(undefined, 'expense_bundles', []);
  meta.familyBookingCreationArchive = { format: 'family.original-command-archive.v99' };
  await offlineDb.syncMeta.put(meta);
  await expect(retain()).rejects.toThrow();
  expect(await row()).toBeUndefined();
  expect(await offlineDb.syncMeta.get(KEY)).toEqual(meta);
  await offlineDb.syncMeta.delete(KEY);
  const p = structuredClone(original);
  p.source_url = 'https://other.invalid';
  await expect(expenseFxQueue.retain(captureWriteSession(), p, native)).rejects.toThrow();
  expect(await row()).toBeUndefined();
});
it.each(dialects)('generic queue replay, retry and clear preserve a %s FX original', async (dialect) => {
  await select(dialect);
  const r = await retain();
  setForcedOffline(true);
  await mutationQueue.flush();
  await offlineDb.mutationQueue.update(r.id, { status: 'failed' });
  await expect(mutationQueue.discardFailed()).rejects.toThrow();
  expect((await row())?.body).toEqual(r.body);
  await mutationQueue.retryFailed();
  setForcedOffline(false);
  await mutationQueue.flush();
  expect((await row())?.body).toEqual(r.body);
  expect((await row())?.status).toBe('pending');
});

it.each(['save', 'delete'] as const)('keeps a %s proposal tombstone when withdrawal wins', async (dialect) => {
  const { prefix, outcome } = await select(dialect, 'withdrawn'),
    r = await retain(),
    o = captureWriteSession();
  await preserveExpenseFxDecision(
    o,
    await expenseFxArchiveSnapshot(o),
    r,
    checkedExpenseFxResult(records[`${prefix}_author_proposed`], original)
  );
  const e = (await entries())![expenseFxOriginalDomain(original)][0];
  await preserveExpenseFxDecision(o, await expenseFxArchiveSnapshot(o), e.row, null);
  await preserveExpenseFxDecision(o, await expenseFxArchiveSnapshot(o), e.row, outcome);
  const terminal = (await entries())![expenseFxOriginalDomain(original)][0];
  expect(terminal.state).toBe('cancelled');
  expect(checkedExpenseFxArchiveEntry(terminal).outcome).toEqual(outcome);
  await expect(expenseFxQueue.retain(o, original, native)).rejects.toThrow();
});
it('refuses a foreign source original injected into an otherwise matching local row', async () => {
  const { outcome } = await select('save'),
    r = await retain(),
    o = captureWriteSession();
  const bad = structuredClone(r);
  (bad.body as RetainedExpenseFx).source_url = 'https://other.invalid';
  await offlineDb.mutationQueue.put(bad);
  await expect(preserveExpenseFxDecision(o, await expenseFxArchiveSnapshot(o), bad, outcome)).rejects.toThrow();
  expect(await row()).toEqual(bad);
});
