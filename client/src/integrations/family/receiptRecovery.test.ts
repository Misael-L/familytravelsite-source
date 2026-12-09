import { parseReceiptOriginal, parseReceiptReviewOriginal } from '@family/backend/lib/costs/receiptCommands';
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import wire from '../../../../family-backend/tests/receiptCommandsSqlFixture.json';
import { familyImportFixture } from '../../../tests/helpers/familyImport';
import { resetOfflineTestDatabase } from '../../../tests/helpers/offlineDb';
import { invalidateOfflineSession, offlineDb, offlineSourceOwner } from '../../db/offlineDb';
import { ORIGINAL_COMMAND_ARCHIVE_KEY as KEY, originalCommandDomains } from '../../db/originalCommandArchive';
import { setAuthed } from '../../sync/authGate';
import { captureWriteSession } from '../../sync/writeSession';
import type { ExpenseRecoveryView } from './expenseRecovery';
import { originalRecoveryCodec } from './originalRecoveryCodec';
import { checkedReceiptArchiveEntry, preserveReceiptDecision, receiptArchiveSnapshot } from './receiptArchive';
import { checkedReceiptResult, receiptQueue } from './receiptOriginal';
import { exportReceiptRecovery, restoreReceiptRecovery } from './receiptRecovery';
const source = 'http://127.0.0.1:58071',
  native = 26321;
vi.mock('./legacy/data/supabase/env', () => ({ getSupabaseUrl: () => 'http://127.0.0.1:58071' }));
let owner: ReturnType<typeof captureWriteSession>, target: ExpenseRecoveryView;
let fixture: Awaited<ReturnType<typeof familyImportFixture>>;
beforeEach(async () => {
  await resetOfflineTestDatabase();
  setAuthed(true);
  vi.stubEnv('VITE_FAMILY_EXPENSE_READ_QUALIFICATION', 'local-v5');
  vi.stubEnv('VITE_FAMILY_EXPENSE_COMMAND_QUALIFICATION', 'local-original-v1');
  vi.stubEnv('VITE_FAMILY_RECEIPT_RECOVERY_QUALIFICATION', 'local-original-v1');
  const scope = parseReceiptOriginal({
    format: 'family.expense-receipt-intent.v1',
    source_url: source,
    command: wire.original,
  }).command.scope;
  fixture = await familyImportFixture({
    format: 'family.native-owner.v1',
    source,
    user_id: scope.user_id,
    family_id: scope.family_id,
    person_id: scope.person_id,
    native_user: native,
  });
  owner = captureWriteSession();
  target = {
    source_url: source,
    native_trip: native,
    scope: parseReceiptOriginal({
      format: 'family.expense-receipt-intent.v1',
      source_url: source,
      command: wire.original,
    }).command.scope,
  };
});
afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  await fixture.close();
  await resetOfflineTestDatabase();
});
async function seed(review = false, pending = false) {
  const p = review
    ? parseReceiptReviewOriginal({
        format: 'family.expense-receipt-review-intent.v1',
        source_url: source,
        proposal: wire.proposal,
        command: wire.review_original,
      })
    : parseReceiptOriginal({ format: 'family.expense-receipt-intent.v1', source_url: source, command: wire.original });
  await receiptQueue.retain(owner, p, native);
  const row = await receiptQueue.inspect(owner, p, native);
  if (!row) throw Error('Original required');
  return preserveReceiptDecision(
    owner,
    await receiptArchiveSnapshot(owner),
    row,
    pending ? null : checkedReceiptResult(review ? wire.review_outcome : wire.outcome, p)
  );
}
it('preserves both immutable domains exactly, restores explicitly and never creates a replayable queue row', async () => {
  await seed();
  await seed(true);
  const before = await offlineDb.syncMeta.get(KEY),
    file = await exportReceiptRecovery(owner, target, () => {});
  expect(JSON.parse(file.text).format).toBe('family.receipt-recovery.v1');
  await offlineDb.syncMeta.delete(KEY);
  const result = await restoreReceiptRecovery(owner, target, file.text, () => {});
  expect(result).toEqual({ restored: 2, automatic_replay: false });
  expect(await offlineDb.mutationQueue.count()).toBe(0);
  expect(originalCommandDomains(await offlineDb.syncMeta.get(KEY))).toEqual(originalCommandDomains(before));
  expect(await restoreReceiptRecovery(owner, target, file.text, () => {})).toEqual({
    restored: 0,
    automatic_replay: false,
  });
});
it.each([false, true])('preserves an armed cancellation for reviewer=%s', async (review) => {
  const e = await seed(review, true),
    file = await exportReceiptRecovery(owner, target, () => {});
  await offlineDb.syncMeta.delete(KEY);
  await offlineDb.mutationQueue.clear();
  await restoreReceiptRecovery(owner, target, file.text, () => {});
  const recovered = (await receiptArchiveSnapshot(owner)).entries[0];
  expect(recovered).toEqual(e);
  expect(checkedReceiptArchiveEntry(recovered).cancelling).toBe(true);
  expect(await offlineDb.mutationQueue.count()).toBe(0);
});
it('allows successor-session preservation without changing the captured original sign-in', async () => {
  const e = await seed(),
    file = await exportReceiptRecovery(owner, target, () => {});
  await offlineDb.syncMeta.delete(KEY);
  await restoreReceiptRecovery(
    owner,
    { ...target, scope: { ...target.scope, session_id: crypto.randomUUID() } },
    file.text,
    () => {}
  );
  expect((await receiptArchiveSnapshot(owner)).entries[0]).toEqual(e);
});
it.each([
  'source',
  'user_id',
  'person_id',
  'family_id',
  'trip_id',
  'native_trip',
  'format',
  'checksum',
  'domain',
  'row-hash',
  'proof',
  'duplicate',
  'extra',
])('refuses %s changes atomically', async (kind) => {
  await seed();
  const file = await exportReceiptRecovery(owner, target, () => {}),
    before = await offlineDb.syncMeta.get(KEY);
  let text = file.text;
  const changed = structuredClone(target);
  if (kind === 'source') changed.source_url = 'https://other.invalid';
  else if (kind === 'native_trip') changed.native_trip++;
  else if (['user_id', 'person_id', 'family_id', 'trip_id'].includes(kind))
    Object.assign(changed.scope, { [kind]: crypto.randomUUID() });
  else if (kind === 'format' || kind === 'checksum') {
    const o = JSON.parse(text);
    if (kind === 'format') o.format = 'family.expense-recovery.v1';
    else o.sha256 = '0'.repeat(64);
    text = JSON.stringify(o);
  } else {
    const codec = originalRecoveryCodec('family.receipt-recovery.v1', () => {
      throw Error('Invalid');
    });
    const raw = (await codec.read(text, () => {})) as { entries: { domain: string; entry: Record<string, unknown> }[] };
    if (kind === 'domain') raw.entries[0].domain = 'expense_commands';
    if (kind === 'row-hash') raw.entries[0].entry.row_sha256 = '0'.repeat(64);
    if (kind === 'proof') raw.entries[0].entry.proof = null;
    if (kind === 'duplicate') raw.entries.push(structuredClone(raw.entries[0]));
    if (kind === 'extra') Object.assign(raw.entries[0], { replay: true });
    text = (await codec.encode(raw, () => {})).text;
  }
  await expect(restoreReceiptRecovery(owner, changed, text, () => {})).rejects.toThrow();
  expect(await offlineDb.syncMeta.get(KEY)).toEqual(before);
  expect(await offlineDb.mutationQueue.count()).toBe(0);
});
it('refuses to overwrite a different journal decision and keeps live work intact', async () => {
  await seed();
  const file = await exportReceiptRecovery(owner, target, () => {});
  await offlineDb.syncMeta.delete(KEY);
  await seed(false, true);
  const before = await offlineDb.syncMeta.get(KEY);
  await expect(restoreReceiptRecovery(owner, target, file.text, () => {})).rejects.toThrow();
  expect(await offlineDb.syncMeta.get(KEY)).toEqual(before);
});
it('refuses a stale database owner throughout encoding and restoration', async () => {
  await seed();
  const file = await exportReceiptRecovery(owner, target, () => {});
  invalidateOfflineSession();
  await expect(restoreReceiptRecovery(owner, target, file.text, () => {})).rejects.toThrow();
  await expect(exportReceiptRecovery(owner, target, () => {})).rejects.toThrow();
});

it.each(['source', 'user_id'] as const)('refuses restoration into a different verified %s database', async (key) => {
  await seed();
  const file = await exportReceiptRecovery(owner, target, () => {}),
    before = await offlineDb.syncMeta.get(KEY),
    verified = offlineSourceOwner();
  if (!verified) throw Error('Verified owner required');
  await fixture.switchTo({ ...verified, [key]: key === 'source' ? 'https://other.invalid' : crypto.randomUUID() });
  await expect(restoreReceiptRecovery(captureWriteSession(), target, file.text, () => {})).rejects.toThrow();
  expect(await offlineDb.syncMeta.get(KEY)).toBeUndefined();
  await fixture.switchTo(verified);
  expect(await offlineDb.syncMeta.get(KEY)).toEqual(before);
});
it('preserves the complete export when an atomic journal write fails, then permits an exact retry', async () => {
  await seed();
  await seed(true);
  const file = await exportReceiptRecovery(owner, target, () => {});
  await offlineDb.syncMeta.delete(KEY);
  vi.spyOn(offlineDb.syncMeta, 'put').mockRejectedValueOnce(Error('Quota exceeded'));
  await expect(restoreReceiptRecovery(owner, target, file.text, () => {})).rejects.toThrow('Quota exceeded');
  expect(await offlineDb.syncMeta.get(KEY)).toBeUndefined();
  expect(await offlineDb.mutationQueue.count()).toBe(0);
  expect(await restoreReceiptRecovery(owner, target, file.text, () => {})).toEqual({
    restored: 2,
    automatic_replay: false,
  });
});
