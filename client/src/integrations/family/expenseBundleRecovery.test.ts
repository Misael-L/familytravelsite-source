import { parseExpenseBundleOriginal } from '@family/backend/lib/costs/expenseBundle';
import { parseExpenseBundleReviewOriginal } from '@family/backend/lib/costs/expenseBundleClient';
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import wire from '../../../../family-backend/tests/expenseBundleSqlFixture.json';
import { familyImportFixture } from '../../../tests/helpers/familyImport';
import { resetOfflineTestDatabase } from '../../../tests/helpers/offlineDb';
import { invalidateOfflineSession, offlineDb, offlineSourceOwner } from '../../db/offlineDb';
import { ORIGINAL_COMMAND_ARCHIVE_KEY as KEY, originalCommandDomains } from '../../db/originalCommandArchive';
import { setAuthed } from '../../sync/authGate';
import { captureWriteSession } from '../../sync/writeSession';
import {
  checkedExpenseBundleArchiveEntry,
  expenseBundleArchiveSnapshot,
  preserveExpenseBundleDecision,
} from './expenseBundleArchive';
import { checkedExpenseBundleResult, expenseBundleQueue } from './expenseBundleOriginal';
import { exportExpenseBundleRecovery, restoreExpenseBundleRecovery } from './expenseBundleRecovery';
import type { ExpenseRecoveryView } from './expenseRecovery';
import { originalRecoveryCodec } from './originalRecoveryCodec';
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
  vi.stubEnv('VITE_FAMILY_EXPENSE_BUNDLE_RECOVERY_QUALIFICATION', 'local-original-v1');
  const scope = parseExpenseBundleOriginal({
    format: 'family.expense-bundle-intent.v1',
    source_url: source,
    command: wire.fixtures.bundle_direct_original,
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
    scope: parseExpenseBundleOriginal({
      format: 'family.expense-bundle-intent.v1',
      source_url: source,
      command: wire.fixtures.bundle_direct_original,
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
    ? parseExpenseBundleReviewOriginal({
        format: 'family.expense-bundle-review-intent.v1',
        source_url: source,
        proposal: wire.fixtures.bundle_reviewer_detail,
        command: wire.fixtures.bundle_approved_review,
      })
    : parseExpenseBundleOriginal({
        format: 'family.expense-bundle-intent.v1',
        source_url: source,
        command: wire.fixtures.bundle_direct_original,
      });
  await expenseBundleQueue.retain(owner, p, native);
  const row = await expenseBundleQueue.inspect(owner, p, native);
  if (!row) throw Error('Original required');
  return preserveExpenseBundleDecision(
    owner,
    await expenseBundleArchiveSnapshot(owner),
    row,
    pending
      ? null
      : checkedExpenseBundleResult(
          review ? wire.fixtures.bundle_approved_outcome : wire.fixtures.bundle_direct_outcome,
          p
        )
  );
}
it('preserves both immutable domains exactly, restores explicitly and never creates a replayable queue row', async () => {
  await seed();
  await seed(true);
  const before = await offlineDb.syncMeta.get(KEY),
    file = await exportExpenseBundleRecovery(owner, target, () => {});
  expect(JSON.parse(file.text).format).toBe('family.expense-bundle-recovery.v1');
  await offlineDb.syncMeta.delete(KEY);
  const result = await restoreExpenseBundleRecovery(owner, target, file.text, () => {});
  expect(result).toEqual({ restored: 2, automatic_replay: false });
  expect(await offlineDb.mutationQueue.count()).toBe(0);
  expect(originalCommandDomains(await offlineDb.syncMeta.get(KEY))).toEqual(originalCommandDomains(before));
  expect(await restoreExpenseBundleRecovery(owner, target, file.text, () => {})).toEqual({
    restored: 0,
    automatic_replay: false,
  });
});
it.each([false, true])('preserves an armed cancellation for reviewer=%s', async (review) => {
  const e = await seed(review, true),
    file = await exportExpenseBundleRecovery(owner, target, () => {});
  await offlineDb.syncMeta.delete(KEY);
  await offlineDb.mutationQueue.clear();
  await restoreExpenseBundleRecovery(owner, target, file.text, () => {});
  const recovered = (await expenseBundleArchiveSnapshot(owner)).entries[0];
  expect(recovered).toEqual(e);
  expect(checkedExpenseBundleArchiveEntry(recovered).cancelling).toBe(true);
  expect(await offlineDb.mutationQueue.count()).toBe(0);
});
it('allows successor-session preservation without changing the captured original sign-in', async () => {
  const e = await seed(),
    file = await exportExpenseBundleRecovery(owner, target, () => {});
  await offlineDb.syncMeta.delete(KEY);
  await restoreExpenseBundleRecovery(
    owner,
    { ...target, scope: { ...target.scope, session_id: crypto.randomUUID() } },
    file.text,
    () => {}
  );
  expect((await expenseBundleArchiveSnapshot(owner)).entries[0]).toEqual(e);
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
  const file = await exportExpenseBundleRecovery(owner, target, () => {}),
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
    const codec = originalRecoveryCodec('family.expense-bundle-recovery.v1', () => {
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
  await expect(restoreExpenseBundleRecovery(owner, changed, text, () => {})).rejects.toThrow();
  expect(await offlineDb.syncMeta.get(KEY)).toEqual(before);
  expect(await offlineDb.mutationQueue.count()).toBe(0);
});
it('refuses to overwrite a different journal decision and keeps live work intact', async () => {
  await seed();
  const file = await exportExpenseBundleRecovery(owner, target, () => {});
  await offlineDb.syncMeta.delete(KEY);
  await seed(false, true);
  const before = await offlineDb.syncMeta.get(KEY);
  await expect(restoreExpenseBundleRecovery(owner, target, file.text, () => {})).rejects.toThrow();
  expect(await offlineDb.syncMeta.get(KEY)).toEqual(before);
});
it('refuses a stale database owner throughout encoding and restoration', async () => {
  await seed();
  const file = await exportExpenseBundleRecovery(owner, target, () => {});
  invalidateOfflineSession();
  await expect(restoreExpenseBundleRecovery(owner, target, file.text, () => {})).rejects.toThrow();
  await expect(exportExpenseBundleRecovery(owner, target, () => {})).rejects.toThrow();
});

it.each(['source', 'user_id'] as const)('refuses restoration into a different verified %s database', async (key) => {
  await seed();
  const file = await exportExpenseBundleRecovery(owner, target, () => {}),
    before = await offlineDb.syncMeta.get(KEY),
    verified = offlineSourceOwner();
  if (!verified) throw Error('Verified owner required');
  await fixture.switchTo({ ...verified, [key]: key === 'source' ? 'https://other.invalid' : crypto.randomUUID() });
  await expect(restoreExpenseBundleRecovery(captureWriteSession(), target, file.text, () => {})).rejects.toThrow();
  expect(await offlineDb.syncMeta.get(KEY)).toBeUndefined();
  await fixture.switchTo(verified);
  expect(await offlineDb.syncMeta.get(KEY)).toEqual(before);
});
it('preserves the complete export when an atomic journal write fails, then permits an exact retry', async () => {
  await seed();
  await seed(true);
  const file = await exportExpenseBundleRecovery(owner, target, () => {});
  await offlineDb.syncMeta.delete(KEY);
  vi.spyOn(offlineDb.syncMeta, 'put').mockRejectedValueOnce(Error('Quota exceeded'));
  await expect(restoreExpenseBundleRecovery(owner, target, file.text, () => {})).rejects.toThrow('Quota exceeded');
  expect(await offlineDb.syncMeta.get(KEY)).toBeUndefined();
  expect(await offlineDb.mutationQueue.count()).toBe(0);
  expect(await restoreExpenseBundleRecovery(owner, target, file.text, () => {})).toEqual({
    restored: 2,
    automatic_replay: false,
  });
});
