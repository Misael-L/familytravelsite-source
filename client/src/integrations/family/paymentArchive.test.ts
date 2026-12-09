import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import payments from '../../../../family-backend/tests/paymentCommandsSqlFixture.json';
import paymentGov from '../../../../family-backend/tests/paymentGovernanceSqlFixture.json';
import batches from '../../../../family-backend/tests/settlementBatchesSqlFixture.json';
import batchGov from '../../../../family-backend/tests/settlementGovernanceSqlFixture.json';
import * as prior from '../../../tests/fixtures/originalCommandArchive-c683977';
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
} from '../../db/originalCommandArchive';
import { setAuthed } from '../../sync/authGate';
import { mutationQueue } from '../../sync/mutationQueue';
import { _resetNetworkMode, setForcedOffline } from '../../sync/networkMode';
import { installFamilyCommandRetention } from '../../sync/retainedCommand';
import { captureWriteSession } from '../../sync/writeSession';
import { checkedPaymentArchiveEntry, paymentArchiveSnapshot, preservePaymentDecision } from './paymentArchive';
import {
  checkedPaymentResult,
  parseRetainedPayment,
  paymentOriginalDomain,
  paymentOriginalQueue,
  type RetainedPayment,
} from './paymentOriginal';
const source = 'https://fixture.invalid';
type Case = { name: string; original: RetainedPayment; outcome: ReturnType<typeof checkedPaymentResult> };
function cases(): Case[] {
  const result: Case[] = [];
  for (const [group, fixture, format, prefix] of [
    ['payment', payments, 'family.payment-original.v1', 'create'],
    ['batch', batches, 'family.settlement-batch-original.v1', 'quick'],
  ] as const) {
    const r: Record<string, any> = fixture.records;
    const original = parseRetainedPayment({ format, source_url: source, command: r[prefix + '_command'] });
    result.push({ name: group, original, outcome: checkedPaymentResult(r.successor_outcome, original) });
    for (const k of group === 'payment'
      ? ['replace', 'delete', 'noop', 'high', 'manual', 'legacy']
      : ['all', 'noop', 'multi', 'cent', 'high']) {
      const o = parseRetainedPayment({ format, source_url: source, command: r[k + '_command'] });
      const raw = {
        ...r.successor_outcome,
        operation_id: o.command.operation_id,
        current_scope: o.command.scope,
        ...(group === 'payment' && o.format === 'family.payment-original.v1'
          ? { payment_id: o.command.payment_id }
          : {}),
        acknowledgement: r[k + '_ack'],
      };
      result.push({ name: group + '-' + k, original: o, outcome: checkedPaymentResult(raw, o) });
    }
  }
  for (const [group, fixture, format] of [
    ['payment-governance', paymentGov, 'family.payment-governance-original.v1'],
    ['batch-governance', batchGov, 'family.settlement-governance-original.v1'],
  ] as const) {
    const r: Record<string, any> = fixture.records;
    for (const kind of ['propose', 'review', 'withdraw', 'superseded']) {
      const original = parseRetainedPayment({
        format,
        source_url: source,
        command: r[kind + '_command'],
        proposal: kind === 'propose' ? null : kind === 'withdraw' ? r.withdraw_proposal : r.proposal,
      });
      const outcome =
        kind === 'superseded'
          ? r.superseded_outcome
          : {
              ...r.unknown_outcome,
              current_scope: original.command.scope,
              operation_id: original.command.operation_id,
              kind,
              status: kind === 'propose' ? 'proposed' : 'committed',
              acknowledgement: r[kind + '_ack'],
            };
      result.push({ name: group + '-' + kind, original, outcome: checkedPaymentResult(outcome, original) });
    }
  }
  return result;
}
const all = cases(),
  base = all.filter((c) =>
    ['payment', 'batch', 'payment-governance-propose', 'batch-governance-review'].includes(c.name)
  );
let fixture: Awaited<ReturnType<typeof familyImportFixture>>,
  original: RetainedPayment,
  native: number,
  stop: () => void;
const row = () => offlineDb.mutationQueue.get(original.command.operation_id);
const entries = async () => originalCommandDomains(await offlineDb.syncMeta.get(KEY));
async function select(c: Case) {
  original = parseRetainedPayment(JSON.parse(JSON.stringify(c.original)));
  const s = original.command.scope,
    owner = {
      format: 'family.native-owner.v1' as const,
      source,
      user_id: s.user_id,
      person_id: s.person_id,
      family_id: s.family_id,
      native_user: 27500,
    };
  if (fixture) await fixture.switchTo(owner);
  else fixture = await familyImportFixture(owner);
  native = (await fixture.repo.views()).ids.register('trip', s.trip_id);
}
async function retain() {
  await paymentOriginalQueue.retain(captureWriteSession(), original, native);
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
  await select(all[0]);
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
it.each(all)('preserves exact $name bytes through reopen and atomically archives its checked receipt', async (c) => {
  await select(c);
  const r = await retain();
  offlineDb.close();
  await offlineDb.open();
  expect((await row())?.body).toEqual(c.original);
  const o = captureWriteSession();
  await preservePaymentDecision(o, await paymentArchiveSnapshot(o), r, c.outcome);
  expect(await row()).toBeUndefined();
  const e = (await entries())![paymentOriginalDomain(original)][0];
  expect(e.row).toEqual(r);
  expect(checkedPaymentArchiveEntry(e).outcome).toEqual(c.outcome);
  expect(prior.originalCommandDomains(await offlineDb.syncMeta.get(KEY))).toBeNull();
  expect(prior.originalCommandPending(await offlineDb.syncMeta.get(KEY))).toBe(true);
  expect(await paymentArchiveSnapshot(o)).toMatchObject({ entries: [e] });
});
it.each(base)(
  'records $name cancellation before I/O, keeps unknown unresolved, and accepts a successor cancellation',
  async (c) => {
    await select(c);
    const r = await retain(),
      o = captureWriteSession();
    await preservePaymentDecision(o, await paymentArchiveSnapshot(o), r, null);
    offlineDb.close();
    await offlineDb.open();
    const next = captureWriteSession(),
      snapshot = await paymentArchiveSnapshot(next);
    expect(checkedPaymentArchiveEntry(snapshot.entries[0]).cancelling).toBe(true);
    expect(originalCommandPending(snapshot.meta)).toBe(true);
    expect(await row()).toEqual(r);
    const unknown = checkedPaymentResult({ ...c.outcome, status: 'unknown', acknowledgement: null }, original);
    await expect(preservePaymentDecision(next, snapshot, r, unknown)).rejects.toThrow();
    expect(await row()).toEqual(r);
    const cancelled = checkedPaymentResult(
      {
        ...unknown,
        current_scope: { ...original.command.scope, session_id: crypto.randomUUID() },
        status: 'cancelled',
      },
      original
    );
    await preservePaymentDecision(next, snapshot, r, cancelled);
    expect(await row()).toBeUndefined();
    expect((await paymentArchiveSnapshot(next)).entries[0].state).toBe('cancelled');
  }
);
it.each(base)(
  'a terminal $name receipt is immutable across later inspection, cancellation, or acknowledgement changes',
  async (c) => {
    await select(c);
    const r = await retain(),
      o = captureWriteSession();
    await preservePaymentDecision(o, await paymentArchiveSnapshot(o), r, c.outcome);
    const snapshot = await paymentArchiveSnapshot(o);
    await expect(preservePaymentDecision(o, snapshot, r, null)).rejects.toThrow();
    await expect(
      preservePaymentDecision(o, snapshot, r, { ...c.outcome, status: 'cancelled', acknowledgement: null })
    ).rejects.toThrow();
    const successor = checkedPaymentResult(
      { ...c.outcome, current_scope: { ...original.command.scope, session_id: crypto.randomUUID() } },
      original
    );
    await preservePaymentDecision(o, snapshot, r, successor);
    expect(await paymentArchiveSnapshot(o)).toEqual(snapshot);
    await expect(retain()).rejects.toThrow();
  }
);
it.each(['row', 'metadata', 'owner', 'write-failure'] as const)(
  'keeps the original if %s changes during archival',
  async (kind) => {
    const c = all[0],
      r = await retain(),
      o = captureWriteSession(),
      before = await paymentArchiveSnapshot(o);
    if (kind === 'row') await offlineDb.mutationQueue.update(r.id, { lastError: 'Changed later' });
    if (kind === 'metadata')
      await offlineDb.syncMeta.put(originalCommandMetadata(undefined, 'expense_fx_commands', []));
    if (kind === 'owner') invalidateOfflineSession();
    if (kind === 'write-failure')
      vi.spyOn(offlineDb.mutationQueue, 'delete').mockRejectedValueOnce(new Error('disk full'));
    await expect(preservePaymentDecision(o, before, r, c.outcome)).rejects.toThrow();
    expect(await row()).toBeDefined();
    if (kind === 'write-failure') expect(await offlineDb.syncMeta.get(KEY)).toBeUndefined();
  }
);
it.each(['body', 'url', 'native', 'syncing', 'extra', 'proof', 'hash', 'domain'] as const)(
  'refuses %s tampering without erasing evidence',
  async (kind) => {
    const c = all[0],
      r = await retain(),
      o = captureWriteSession();
    if (['body', 'url', 'native', 'syncing', 'extra'].includes(kind)) {
      const bad = structuredClone(r) as QueuedMutation;
      if (kind === 'body') (bad.body as any).command.operation_id = crypto.randomUUID();
      if (kind === 'url') bad.url += '/elsewhere';
      if (kind === 'native') bad.tripId = 0;
      if (kind === 'syncing') bad.status = 'syncing';
      if (kind === 'extra') (bad as any).delete_on_success = true;
      await offlineDb.mutationQueue.put(bad);
      await expect(preservePaymentDecision(o, await paymentArchiveSnapshot(o), bad, c.outcome)).rejects.toThrow();
      expect(await row()).toEqual(bad);
      return;
    }
    await preservePaymentDecision(o, await paymentArchiveSnapshot(o), r, c.outcome);
    const meta = (await offlineDb.syncMeta.get(KEY))!,
      d = originalCommandDomains(meta)!,
      e = d.payment_commands[0];
    if (kind === 'proof') (e.proof as any).outcome.acknowledgement.operation_id = crypto.randomUUID();
    if (kind === 'hash') e.row_sha256 = 'a'.repeat(64);
    if (kind === 'domain') {
      d.payment_commands = [];
      d.settlement_batches = [e];
    }
    const next = { ...meta, familyBookingCreationArchive: { format: 'family.original-command-archive.v19', ...d } };
    await offlineDb.syncMeta.put(next);
    await expect(paymentArchiveSnapshot(o)).rejects.toThrow();
    expect(await offlineDb.syncMeta.get(KEY)).toEqual(next);
  }
);
it.each(base)('generic replay/retry/discard never sends or removes the $name original', async (c) => {
  await select(c);
  const r = await retain();
  setForcedOffline(true);
  await mutationQueue.flush();
  await offlineDb.mutationQueue.update(r.id, { status: 'failed' });
  await expect(mutationQueue.discardFailed()).rejects.toThrow();
  await mutationQueue.retryFailed();
  setForcedOffline(false);
  await mutationQueue.flush();
  expect((await row())?.body).toEqual(r.body);
  expect((await row())?.status).toBe('pending');
});
it('rejects source/account mismatches, unknown journals and operation reuse before retaining', async () => {
  for (const c of [
    { ...original, source_url: 'https://other.invalid' },
    {
      ...original,
      command: { ...original.command, scope: { ...original.command.scope, user_id: crypto.randomUUID() } },
    },
  ]) {
    await expect(paymentOriginalQueue.retain(captureWriteSession(), c as RetainedPayment, native)).rejects.toThrow();
  }
  expect(await row()).toBeUndefined();
  const meta = originalCommandMetadata(undefined, 'payment_commands', []);
  meta.familyBookingCreationArchive = { format: 'family.original-command-archive.v99' };
  await offlineDb.syncMeta.put(meta);
  await expect(retain()).rejects.toThrow();
  expect(await row()).toBeUndefined();
  expect(await offlineDb.syncMeta.get(KEY)).toEqual(meta);
});
it('one concurrent decision wins; a stale snapshot cannot erase its proof or the original', async () => {
  const c = all[0],
    r = await retain(),
    o = captureWriteSession(),
    before = await paymentArchiveSnapshot(o);
  const decisions = await Promise.allSettled([
    preservePaymentDecision(o, before, r, c.outcome),
    preservePaymentDecision(o, before, r, null),
  ]);
  expect(decisions.filter((d) => d.status === 'fulfilled')).toHaveLength(1);
  expect(decisions.filter((d) => d.status === 'rejected')).toHaveLength(1);
  const after = await paymentArchiveSnapshot(o);
  expect(after.entries).toHaveLength(1);
  expect(after.entries[0].row).toEqual(r);
  if (after.entries[0].state === 'pending') {
    expect(await row()).toEqual(r);
    await preservePaymentDecision(o, after, r, c.outcome);
  }
  expect((await paymentArchiveSnapshot(o)).entries[0].state).toBe('committed');
  expect(await row()).toBeUndefined();
});
it('refuses journal capacity overflow before removing the live original', async () => {
  const c = all[0],
    r = await retain(),
    o = captureWriteSession();
  const legacy = Array.from({ length: 1000 }, (_, i) => ({
    id: 'history-' + i,
    row: { id: 'history-' + i } as QueuedMutation,
    row_sha256: 'a'.repeat(64),
    state: 'committed' as const,
    proof: { retained: true },
  }));
  const meta = prior.originalCommandMetadata(undefined, 'booking_creation', legacy);
  await offlineDb.syncMeta.put(meta);
  await expect(preservePaymentDecision(o, await paymentArchiveSnapshot(o), r, c.outcome)).rejects.toThrow('bound');
  expect(await row()).toEqual(r);
  expect(await offlineDb.syncMeta.get(KEY)).toEqual(meta);
});
it('preserves unrelated source evidence and supports inspection when new-write qualification closes', async () => {
  const legacy = {
    id: 'unrelated',
    row: { id: 'unrelated', body: { literal: undefined, zero: -0 } } as QueuedMutation,
    row_sha256: 'a'.repeat(64),
    state: 'committed' as const,
    proof: { literal: undefined },
  };
  await offlineDb.syncMeta.put(prior.originalCommandMetadata(undefined, 'trip_fx_copies', [legacy]));
  const c = all[0],
    r = await retain(),
    o = captureWriteSession();
  vi.stubEnv('VITE_FAMILY_EXPENSE_FX_RECOVERY_QUALIFICATION', '');
  vi.stubEnv('VITE_FAMILY_PAYMENT_RECOVERY_QUALIFICATION', '');
  await preservePaymentDecision(o, await paymentArchiveSnapshot(o), r, c.outcome);
  expect((await entries())!.trip_fx_copies[0]).toEqual(legacy);
  expect(Object.is(((await entries())!.trip_fx_copies[0].row.body as any).zero, -0)).toBe(true);
  expect(checkedPaymentArchiveEntry((await paymentArchiveSnapshot(o)).entries[0]).outcome).toEqual(c.outcome);
});
it.each(base)('preserves $name originals on source switch and refuses the previous owner', async (c) => {
  await select(c);
  const r = await retain(),
    o = captureWriteSession(),
    before = await paymentArchiveSnapshot(o),
    s = original.command.scope;
  await fixture.switchTo({
    format: 'family.native-owner.v1',
    source: 'https://another.invalid',
    user_id: s.user_id,
    person_id: s.person_id,
    family_id: s.family_id,
    native_user: 27500,
  });
  await expect(preservePaymentDecision(o, before, r, c.outcome)).rejects.toThrow();
  expect(await offlineDb.mutationQueue.count()).toBe(0);
  await select(c);
  expect(await row()).toEqual(r);
});
