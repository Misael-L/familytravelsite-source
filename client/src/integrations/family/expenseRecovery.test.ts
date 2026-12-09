import { parseExpenseOriginal, type ExpenseOriginal } from '@family/backend/lib/costs/expenseCommandClient';
import type { ExpenseOutcome, ExpenseReceipt } from '@family/backend/lib/costs/expenseContract';
import Dexie from 'dexie';
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import wire from '../../../../family-backend/tests/expenseSqlFixture.json';
import * as previous from '../../../tests/fixtures/originalCommandArchive-210a714';
import { resetOfflineTestDatabase } from '../../../tests/helpers/offlineDb';
import {
  clearAll,
  invalidateOfflineSession,
  offlineDb,
  reopenAnonymous,
  reopenForUser,
} from '../../db/offlineDb';
import {
  ORIGINAL_COMMAND_ARCHIVE_KEY as KEY,
  originalCommandDomains,
  originalCommandMetadata,
  originalCommandPending,
} from '../../db/originalCommandArchive';
import { installReadOnlySession } from '../../db/readOnlySession';
import { setAuthed } from '../../sync/authGate';
import { readQueueStatus } from '../../sync/queueStatus';
import { prepareRetainedWorkExport } from '../../sync/retainedRecovery';
import { captureWriteSession } from '../../sync/writeSession';
import { expenseArchiveSnapshot, preserveExpenseDecision } from './expenseCommandArchive';
import { expenseCommandQueue } from './expenseCommandOriginal';
import { exportExpenseRecovery, restoreExpenseRecovery, type ExpenseRecoveryView } from './expenseRecovery';
import { dependencyIdentity, packingDependencyHash } from './packingBagDependencyContract';
const source = 'http://127.0.0.1:58071',
  native = 25713;
vi.mock('./legacy/data/supabase/env', () => ({ getSupabaseUrl: () => 'http://127.0.0.1:58071' }));
let owner: ReturnType<typeof captureWriteSession>, original: ExpenseOriginal, target: ExpenseRecoveryView;
beforeEach(async () => {
  await reopenForUser(25713);
  await resetOfflineTestDatabase();
  setAuthed(true);
  vi.stubEnv('VITE_FAMILY_EXPENSE_READ_QUALIFICATION', 'local-v5');
  vi.stubEnv('VITE_FAMILY_EXPENSE_COMMAND_QUALIFICATION', 'local-original-v1');
  owner = captureWriteSession();
  original = parseExpenseOriginal({
    format: 'family.expense-intent.v1',
    source_url: source,
    command: wire.records.original,
  });
  target = { source_url: source, scope: original.command.scope, native_trip: native };
});
afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  setAuthed(false);
  await resetOfflineTestDatabase();
  await reopenAnonymous();
  await Dexie.delete('trek-offline-u25713');
});
function result(
  status: 'committed' | 'proposed' | 'cancelled' | 'rejected' = 'proposed',
  p = original
): ExpenseOutcome {
  const proposed = p.command.publication === 'propose';
  const ack: ExpenseReceipt = {
    ...wire.records.receipt,
    format: 'family.expense-receipt.v1',
    action: p.command.action,
    read_current_required: true,
    operation_id: p.command.operation_id,
    expense_id: p.command.expense_id,
    status,
    proposal_id: proposed ? 'fc257000-0000-4000-8000-000000000101' : null,
    ...(status === 'committed'
      ? {}
      : {
          changed: false,
          expense_revision_after: null,
          expense_sha256_after: null,
          trip_revision_after: null,
        }),
  };
  return {
    format: 'family.expense-outcome.v1',
    current_scope: p.command.scope,
    operation_id: p.command.operation_id,
    expense_id: p.command.expense_id,
    status,
    acknowledgement: status === 'cancelled' && !proposed ? null : ack,
  };
}
async function seed(status: 'committed' | 'proposed' = 'proposed', p = original) {
  if (status === 'proposed') {
    p = parseExpenseOriginal({ ...p, command: { ...p.command, publication: 'propose' } });
    original = p;
    target.scope = p.command.scope;
  }
  await expenseCommandQueue.retain(owner, p, native);
  const row = await offlineDb.mutationQueue.get(p.command.operation_id);
  if (!row) throw Error('Missing original');
  const outcome = result(status, p),
    before = await expenseArchiveSnapshot(owner),
    entry = await preserveExpenseDecision(owner, before, row, outcome);
  return { row, entry, outcome, p };
}
const metadata = () => offlineDb.syncMeta.get(KEY);
const noFence = () => {};
async function reseal(data: unknown) {
  const payload = dependencyIdentity(data, true),
    sha256 = Array.from(
      new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(payload))),
      (b) => b.toString(16).padStart(2, '0')
    ).join('');
  return JSON.stringify({ format: 'family.expense-recovery.v1', payload, sha256 });
}
it('moves an accepted proposal atomically into a distinct nonblocking journal and preserves its exact row', async () => {
  const { row, entry } = await seed();
  expect(await offlineDb.mutationQueue.count()).toBe(0);
  expect(entry.state).toBe('proposed');
  expect(entry.row).toEqual(row);
  const meta = await metadata();
  expect(originalCommandPending(meta)).toBe(false);
  expect((meta?.familyBookingCreationArchive as { format: string }).format).toBe(
    'family.original-command-archive.v13'
  );
  expect((await readQueueStatus()).retained).toBe(1);
  expect((await readQueueStatus()).pending).toBe(0);
  const next = parseExpenseOriginal({
    ...original,
    command: { ...original.command, operation_id: crypto.randomUUID(), expense_id: crypto.randomUUID() },
  });
  await expenseCommandQueue.retain(owner, next, native);
  expect(await offlineDb.mutationQueue.count()).toBe(1);
});
it('persists the original and proposal proof across an actual IndexedDB close/reopen', async () => {
  const { entry } = await seed();
  offlineDb.close();
  await offlineDb.open();
  owner = captureWriteSession();
  expect((await expenseArchiveSnapshot(owner)).entries).toEqual([entry]);
  await clearAll();
  expect(originalCommandDomains(await metadata())?.expense_commands).toEqual([entry]);
});
it('older v12 clients retain v13 opaquely and refuse rewriting it', async () => {
  await seed();
  const meta = await metadata();
  expect(previous.originalCommandDomains(meta)).toBeNull();
  expect(previous.originalCommandPending(meta)).toBe(true);
  expect(() => previous.originalCommandMetadata(meta, 'file_selection', [])).toThrow('unsupported');
});
it('never downgrades v13 while merging a different supported domain', async () => {
  await seed();
  const before = await metadata(),
    next = originalCommandMetadata(before, 'transport_route', []);
  expect((next.familyBookingCreationArchive as { format: string }).format).toBe(
    'family.original-command-archive.v13'
  );
  expect(originalCommandDomains(next)?.expense_commands).toEqual(
    originalCommandDomains(before)?.expense_commands
  );
});
it('rejects proposed/rejected states in unrelated command domains', async () => {
  const { entry } = await seed();
  expect(() => originalCommandMetadata(undefined, 'transport_route', [entry])).toThrow();
});
it('reserves accepted operation IDs across new expense submissions', async () => {
  await seed('committed');
  await expect(expenseCommandQueue.retain(owner, original, native)).rejects.toThrow();
  expect(await offlineDb.mutationQueue.count()).toBe(0);
});
it.each(['body', 'hash', 'proof'] as const)(
  'preserves a corrupted %s journal rather than normalizing it',
  async (kind) => {
    await seed();
    const meta = await metadata();
    const entries = originalCommandDomains(meta)?.expense_commands;
    if (!meta || !entries) throw Error('Missing archive');
    if (kind === 'body') entries[0].row.body = { unsupported: true };
    if (kind === 'hash') entries[0].row_sha256 = '0'.repeat(64);
    if (kind === 'proof') entries[0].proof = { format: 'unsupported' };
    meta.familyBookingCreationArchive = {
      ...(meta.familyBookingCreationArchive as object),
      expense_commands: entries,
    };
    await offlineDb.syncMeta.put(meta);
    await expect(expenseArchiveSnapshot(owner)).rejects.toThrow();
    expect(await metadata()).toEqual(meta);
  }
);
it('arms a proposal withdrawal durably, holds new work and retains its acceptance after an inconclusive check', async () => {
  const { row, outcome } = await seed();
  let before = await expenseArchiveSnapshot(owner);
  let entry = await preserveExpenseDecision(owner, before, row, null);
  expect(entry.state).toBe('pending');
  expect(originalCommandPending(await metadata())).toBe(true);
  before = await expenseArchiveSnapshot(owner);
  entry = await preserveExpenseDecision(owner, before, row, outcome);
  expect(entry.state).toBe('pending');
  await expect(
    expenseCommandQueue.retain(
      owner,
      parseExpenseOriginal({
        ...original,
        command: { ...original.command, operation_id: crypto.randomUUID() },
      }),
      native
    )
  ).rejects.toThrow();
  const final = await preserveExpenseDecision(
    owner,
    await expenseArchiveSnapshot(owner),
    row,
    result('cancelled')
  );
  expect(final.state).toBe('cancelled');
  expect(originalCommandPending(await metadata())).toBe(false);
});
it('a cancellation that was armed before an unknown proposal reply can learn its proposal acceptance', async () => {
  original = parseExpenseOriginal({ ...original, command: { ...original.command, publication: 'propose' } });
  await expenseCommandQueue.retain(owner, original, native);
  const row = await offlineDb.mutationQueue.get(original.command.operation_id);
  if (!row) throw Error('Missing row');
  await preserveExpenseDecision(owner, await expenseArchiveSnapshot(owner), row, null);
  const entry = await preserveExpenseDecision(owner, await expenseArchiveSnapshot(owner), row, result());
  expect(entry.state).toBe('pending');
  expect(await offlineDb.mutationQueue.count()).toBe(0);
  expect(originalCommandPending(await metadata())).toBe(true);
});
it.each(['receipt', 'proposal', 'regression'] as const)(
  'refuses a terminal %s change and keeps its original proof',
  async (kind) => {
    const { row } = await seed('committed'),
      before = await expenseArchiveSnapshot(owner),
      outcome = result('committed');
    if (kind === 'receipt' && outcome.acknowledgement)
      outcome.acknowledgement.expense_sha256_after = '0'.repeat(64);
    if (kind === 'proposal' && outcome.acknowledgement)
      outcome.acknowledgement.proposal_id = crypto.randomUUID();
    if (kind === 'regression') Object.assign(outcome, { status: 'unknown', acknowledgement: null });
    await expect(preserveExpenseDecision(owner, before, row, outcome)).rejects.toThrow();
    expect(await metadata()).toEqual(before.meta);
  }
);
it('refuses a changed proposal identity during final resolution', async () => {
  const { row } = await seed(),
    outcome = result('committed');
  if (!outcome.acknowledgement) throw Error('Missing receipt');
  outcome.acknowledgement.proposal_id = crypto.randomUUID();
  const before = await metadata();
  await expect(
    preserveExpenseDecision(owner, await expenseArchiveSnapshot(owner), row, outcome)
  ).rejects.toThrow();
  expect(await metadata()).toEqual(before);
});
it('keeps queue and journal unchanged after a stale snapshot or journal write failure', async () => {
  await expenseCommandQueue.retain(owner, original, native);
  const row = await offlineDb.mutationQueue.get(original.command.operation_id);
  if (!row) throw Error('Missing row');
  const before = await expenseArchiveSnapshot(owner);
  await offlineDb.mutationQueue.update(row.id, { attempts: 2 });
  await expect(preserveExpenseDecision(owner, before, row, result('committed'))).rejects.toThrow();
  expect(await metadata()).toBeUndefined();
  const current = await offlineDb.mutationQueue.get(row.id);
  if (!current) throw Error('Missing current row');
  const fail = () => {
    throw Error('Journal write failed');
  };
  offlineDb.syncMeta.hook('creating', fail);
  try {
    await expect(
      preserveExpenseDecision(owner, await expenseArchiveSnapshot(owner), current, result('committed'))
    ).rejects.toThrow('Journal write failed');
  } finally {
    offlineDb.syncMeta.hook('creating').unsubscribe(fail);
  }
  expect(await offlineDb.mutationQueue.get(row.id)).toEqual(current);
  expect(await metadata()).toBeUndefined();
});
it('exports and explicitly restores exact originals, proposals and settled proofs without queue replay', async () => {
  const { entry } = await seed(),
    file = await exportExpenseRecovery(owner, target, noFence);
  expect(file.text).toContain('family.expense-recovery.v1');
  await offlineDb.syncMeta.delete(KEY);
  expect(await restoreExpenseRecovery(owner, target, file.text, noFence)).toEqual({
    restored: 1,
    automatic_replay: false,
  });
  expect((await expenseArchiveSnapshot(owner)).entries).toEqual([entry]);
  expect(await offlineDb.mutationQueue.count()).toBe(0);
  expect(await restoreExpenseRecovery(owner, target, file.text, noFence)).toEqual({
    restored: 0,
    automatic_replay: false,
  });
});
it('preserves present undefined metadata, negative zero and large exact monetary strings in recovery files', async () => {
  const desired = original.command.desired;
  if (!desired) throw Error('Missing desired');
  original = parseExpenseOriginal({
    ...original,
    command: {
      ...original.command,
      desired: {
        ...desired,
        total: '90071992547409.93',
        payers: desired.payers.map((p) => ({ ...p, amount: '90071992547409.93' })),
      },
    },
  });
  await expenseCommandQueue.retain(owner, original, native);
  const live = await offlineDb.mutationQueue.get(original.command.operation_id);
  if (!live) throw Error('Missing live row');
  await offlineDb.mutationQueue.put({ ...live, createdAt: -0, retryAfter: undefined });
  const row = await offlineDb.mutationQueue.get(original.command.operation_id);
  if (!row) throw Error('Missing row');
  await preserveExpenseDecision(owner, await expenseArchiveSnapshot(owner), row, result('committed'));
  const file = await exportExpenseRecovery(owner, target, noFence);
  await offlineDb.syncMeta.delete(KEY);
  await restoreExpenseRecovery(owner, target, file.text, noFence);
  const entry = (await expenseArchiveSnapshot(owner)).entries[0];
  expect(Object.is(entry.row.createdAt, -0)).toBe(true);
  expect(Object.prototype.hasOwnProperty.call(entry.row, 'retryAfter')).toBe(true);
  expect(entry.row.body).toEqual(original);
});
it('accepts a successor sign-in for preservation but keeps all original session identities unchanged', async () => {
  const { entry } = await seed(),
    file = await exportExpenseRecovery(owner, target, noFence);
  await offlineDb.syncMeta.delete(KEY);
  await restoreExpenseRecovery(
    owner,
    { ...target, scope: { ...target.scope, session_id: crypto.randomUUID() } },
    file.text,
    noFence
  );
  expect((await expenseArchiveSnapshot(owner)).entries).toEqual([entry]);
});
it.each(['source', 'user_id', 'person_id', 'family_id', 'trip_id', 'native_trip'] as const)(
  'refuses a foreign %s import without touching current data',
  async (kind) => {
    await seed();
    const file = await exportExpenseRecovery(owner, target, noFence),
      before = await metadata(),
      different = structuredClone(target);
    if (kind === 'source') different.source_url = 'https://other.invalid';
    else if (kind === 'native_trip') different.native_trip++;
    else different.scope[kind] = crypto.randomUUID();
    await expect(restoreExpenseRecovery(owner, different, file.text, noFence)).rejects.toThrow();
    expect(await metadata()).toEqual(before);
  }
);
it.each(['hash', 'format', 'payload'] as const)(
  'refuses corrupt %s export data without overwriting the journal',
  async (kind) => {
    await seed();
    const file = await exportExpenseRecovery(owner, target, noFence),
      before = await metadata(),
      outer = JSON.parse(file.text);
    if (kind === 'hash') outer.sha256 = '0'.repeat(64);
    if (kind === 'format') outer.format = 'family.expense-recovery.v99';
    if (kind === 'payload') outer.payload += ' ';
    await expect(restoreExpenseRecovery(owner, target, JSON.stringify(outer), noFence)).rejects.toThrow();
    expect(await metadata()).toEqual(before);
  }
);
it('does not overwrite a local resolution with an older imported proposal proof', async () => {
  const { row } = await seed(),
    file = await exportExpenseRecovery(owner, target, noFence);
  await preserveExpenseDecision(owner, await expenseArchiveSnapshot(owner), row, result('committed'));
  const before = await metadata();
  await expect(restoreExpenseRecovery(owner, target, file.text, noFence)).rejects.toThrow();
  expect(await metadata()).toEqual(before);
});
it('keeps unknown archives opaque during restore and refuses read-only or ended owners', async () => {
  await seed();
  const file = await exportExpenseRecovery(owner, target, noFence);
  const meta = await metadata();
  if (!meta) throw Error('Missing journal');
  await offlineDb.syncMeta.put({
    ...meta,
    familyBookingCreationArchive: { format: 'family.original-command-archive.v99' },
  });
  const before = await metadata();
  await expect(restoreExpenseRecovery(owner, target, file.text, noFence)).rejects.toThrow();
  expect(await metadata()).toEqual(before);
  const release = installReadOnlySession();
  try {
    await expect(restoreExpenseRecovery(owner, target, file.text, noFence)).rejects.toThrow();
  } finally {
    release();
  }
  invalidateOfflineSession();
  await expect(exportExpenseRecovery(owner, target, noFence)).rejects.toThrow();
});
it('stops export/restore when the current view fence ends', async () => {
  await seed();
  await expect(
    exportExpenseRecovery(owner, target, () => {
      throw Error('View ended');
    })
  ).rejects.toThrow('View ended');
  const file = await exportExpenseRecovery(owner, target, noFence);
  await expect(
    restoreExpenseRecovery(owner, target, file.text, () => {
      throw Error('View ended');
    })
  ).rejects.toThrow('View ended');
});
it('a self-consistent file hash cannot certify a forged business receipt', async () => {
  const { entry } = await seed();
  entry.proof = {
    format: 'family.expense-command-proof.v1',
    outcome: { ...result(), operation_id: crypto.randomUUID() },
  };
  const text = await reseal({ ...target, entries: [entry] }),
    before = await metadata();
  await expect(restoreExpenseRecovery(owner, target, text, noFence)).rejects.toThrow();
  expect(await metadata()).toEqual(before);
});
it('preserves another protocol and refuses its reserved operation ID during restore', async () => {
  const { entry } = await seed(),
    file = await exportExpenseRecovery(owner, target, noFence);
  const other = originalCommandMetadata(undefined, 'transport_route', [
    { ...entry, state: 'committed', proof: { opaque: 'Other protocol original' } },
  ]);
  await offlineDb.syncMeta.put(other);
  await expect(restoreExpenseRecovery(owner, target, file.text, noFence)).rejects.toThrow();
  expect(await metadata()).toEqual(other);
});
it('refuses restoration alongside active Trip work without inserting or replaying imported rows', async () => {
  await seed();
  const file = await exportExpenseRecovery(owner, target, noFence),
    before = await metadata();
  const p = parseExpenseOriginal({
    ...original,
    command: { ...original.command, operation_id: crypto.randomUUID(), expense_id: crypto.randomUUID() },
  });
  await expenseCommandQueue.retain(owner, p, native);
  const rows = await offlineDb.mutationQueue.toArray();
  await expect(restoreExpenseRecovery(owner, target, file.text, noFence)).rejects.toThrow();
  expect(await metadata()).toEqual(before);
  expect(await offlineDb.mutationQueue.toArray()).toEqual(rows);
});
it('refuses credential-shaped originals rather than redacting them in a recovery export', async () => {
  const { row } = await seed();
  const meta = await metadata(),
    domains = originalCommandDomains(meta);
  if (!meta || !domains) throw Error('Missing archive');
  domains.expense_commands[0].row = { ...row, lastError: 'eyJfixture.synthetic.signature' };
  domains.expense_commands[0].row_sha256 = await packingDependencyHash(domains.expense_commands[0].row, true);
  await offlineDb.syncMeta.put({
    ...meta,
    familyBookingCreationArchive: {
      ...(meta.familyBookingCreationArchive as object),
      expense_commands: domains.expense_commands,
    },
  });
  const before = await metadata();
  await expect(exportExpenseRecovery(owner, target, noFence)).rejects.toThrow('credentials');
  expect(await metadata()).toEqual(before);
});
it('a private-session change during import persistence rolls back the complete journal write', async () => {
  await seed();
  const file = await exportExpenseRecovery(owner, target, noFence);
  await offlineDb.syncMeta.delete(KEY);
  const end = () => invalidateOfflineSession();
  offlineDb.syncMeta.hook('creating', end);
  try {
    await expect(restoreExpenseRecovery(owner, target, file.text, noFence)).rejects.toThrow();
  } finally {
    offlineDb.syncMeta.hook('creating').unsubscribe(end);
  }
  expect(await metadata()).toBeUndefined();
  expect(await offlineDb.mutationQueue.count()).toBe(0);
});
it('rejects unsupported and excessive recovery files before any journal rewrite', async () => {
  await seed();
  const before = await metadata();
  await expect(
    restoreExpenseRecovery(owner, target, 'x'.repeat(32 * 1024 * 1024 + 1), noFence)
  ).rejects.toThrow();
  const payload = JSON.stringify(['bigint', '1']),
    sha256 = Array.from(
      new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(payload))),
      (b) => b.toString(16).padStart(2, '0')
    ).join('');
  await expect(
    restoreExpenseRecovery(
      owner,
      target,
      JSON.stringify({ format: 'family.expense-recovery.v1', payload, sha256 }),
      noFence
    )
  ).rejects.toThrow();
  expect(await metadata()).toEqual(before);
});
it('the ordinary build cannot enable preservation import or export', async () => {
  await seed();
  const file = await exportExpenseRecovery(owner, target, noFence),
    before = await metadata();
  vi.stubEnv('VITE_FAMILY_EXPENSE_COMMAND_QUALIFICATION', '');
  await expect(exportExpenseRecovery(owner, target, noFence)).rejects.toThrow();
  await expect(restoreExpenseRecovery(owner, target, file.text, noFence)).rejects.toThrow();
  expect(await metadata()).toEqual(before);
});
it('retained-work export still includes journal-only proposals without reviving an active queue entry', async () => {
  await seed();
  const before = await metadata(),
    exported = await prepareRetainedWorkExport();
  const text = await exported.blob.text();
  expect(text).toContain('family.original-command-archive.v13');
  expect(text).toContain('family.expense-command-proof.v1');
  expect(await metadata()).toEqual(before);
  expect(await offlineDb.mutationQueue.count()).toBe(0);
});
