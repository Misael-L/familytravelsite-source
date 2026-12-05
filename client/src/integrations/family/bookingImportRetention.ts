import { bookingImportPreviewItemSchema, type BookingImportPreviewResponse } from '@trek/shared';
import type { Table } from 'dexie';
import type {
  FamilyImportDocumentRow,
  FamilyImportFollowups,
  FamilyImportItemRow,
  FamilyImportJobRow,
} from '../../db/familyImportRows';
import { offlineSourceOwner, type TrekOfflineDb } from '../../db/offlineDb';
import type { SourceDatabaseOwner } from '../../db/sourceDatabase';
import { captureReadSession } from '../../sync/readSession';
import { captureWriteSession } from '../../sync/writeSession';
import { checkedImportSourceReview, makeImportSourceReview, type ImportSourceCheck } from './bookingImportSourceReview';
import { checkedNativeDraft } from './importNativeDraftContract';
import { nativeDraftMethods } from './importNativeDraftStore';
import { importContinuationMethods } from './importReviewContinuation';
import { assertCurrentImportItem, checkImportLineage } from './importReviewLineage';
import { FamilyApiError, type FamilyFrontendRepository } from './repository';

const fail = (message: string): never => {
  throw new FamilyApiError(409, 'import_review_unavailable', message);
};
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
export type RetainedFamilyImport = {
  job: FamilyImportJobRow;
  documents: FamilyImportDocumentRow[];
  items: FamilyImportItemRow[];
};
const digest = async (buffer: ArrayBuffer) =>
  Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', buffer)), (b) =>
    b.toString(16).padStart(2, '0')
  ).join('');
function preview(value: unknown) {
  const parsed = bookingImportPreviewItemSchema.parse(value);
  // A new parser field must be supported explicitly, never silently stripped by a schema.
  if (JSON.stringify(parsed) !== JSON.stringify(value)) {
    const sorted = (v: unknown): unknown =>
      Array.isArray(v)
        ? v.map(sorted)
        : v && typeof v === 'object'
          ? Object.fromEntries(
              Object.entries(v)
                .sort(([a], [b]) => a.localeCompare(b))
                .filter(([, x]) => x !== undefined)
                .map(([k, x]) => [k, sorted(x)])
            )
          : v;
    if (JSON.stringify(sorted(parsed)) !== JSON.stringify(sorted(value)))
      fail('This import contains unsupported preview fields. Keep its source documents.');
  }
  return parsed;
}

/** Local review persistence only. No API command, automatic retry or permission to create a booking. */
export async function openFamilyImportStore(repo: FamilyFrontendRepository, tripId: string) {
  const local = captureReadSession(),
    context = repo.captureContext(tripId, { revision: false });
  const assertCurrent = () => {
    local.assertCurrent();
    context.assertCurrent();
  };
  assertCurrent();
  const session = await context.perform(() => repo.session());
  await context.perform(() => repo.core(tripId));
  assertCurrent();
  const owner = offlineSourceOwner();
  if (
    !owner ||
    owner.user_id !== session.userId ||
    owner.family_id !== session.familyId ||
    owner.person_id !== session.personId ||
    !uuid.test(tripId)
  )
    fail('Open the verified original Family and Trip before retaining import work.');
  const db = local.db;
  const tables = [db.familyImportJobs, db.familyImportDocuments, db.familyImportItems];
  const write = () => {
    assertCurrent();
    captureWriteSession().assertCurrent();
  };
  const job = async (id: string) => {
    assertCurrent();
    const row = await db.familyImportJobs.get(id);
    assertCurrent();
    if (!row) throw new FamilyApiError(404, 'import_unavailable', 'This import is unavailable.');
    if (
      ![
        'family.import-review.v1',
        'family.import-review.v2',
        'family.import-review.v3',
        'family.import-review.v4',
      ].includes(row.format) ||
      row.tripId !== tripId ||
      JSON.stringify(row.owner) !== JSON.stringify(owner)
    )
      fail('The retained import has a different owner, Trip or unsupported format. Nothing was changed.');
    return row;
  };
  const read = async (id: string): Promise<RetainedFamilyImport> => {
    const result = await db.transaction('r', tables, async () => {
      const original = await job(id);
      const documents = (await db.familyImportDocuments.where('jobId').equals(id).toArray()).sort(
        (a, b) => a.ordinal - b.ordinal
      );
      const items = (await db.familyImportItems.where('jobId').equals(id).toArray()).sort(
        (a, b) => a.ordinal - b.ordinal
      );
      if (
        !['parsing', 'ready', 'error'].includes(original.status) ||
        !Number.isSafeInteger(original.documentCount) ||
        documents.length !== original.documentCount ||
        !documents.length ||
        documents.some(
          (d, i) => d.ordinal !== i || !uuid.test(d.id) || !/^[a-f0-9]{64}$/.test(d.sha256) || d.blob.size !== d.bytes
        )
      )
        fail('The original import documents are incomplete. Nothing was changed.');
      if (
        (original.status === 'ready' ? items.length !== original.itemCount : items.length !== 0) ||
        items.some(
          (item, i) =>
            item.ordinal !== i ||
            !documents.some(
              (d) =>
                d.id === item.documentId &&
                d.ordinal === item.original.source.fileIndex &&
                d.fileName === item.original.source.fileName
            ) ||
            !Number.isSafeInteger(item.revision) ||
            item.revision < 0 ||
            !['unreviewed', 'reviewed', 'skipped'].includes(item.decision)
        )
      )
        fail('The retained import review is incomplete. Nothing was changed.');
      const bound = items
        .filter((item) => item.save !== undefined)
        .map((item) => item.id)
        .sort();
      for (const item of items) {
        if (item.sourceReview !== undefined) {
          if (item.decision !== 'reviewed') fail('The retained source review has no matching review decision.');
          checkedImportSourceReview(item.original, item.revision, item.sourceReview);
        }
        if (item.nativeDraft !== undefined) checkedNativeDraft(item, item.nativeDraft, tripId);
      }
      checkImportIndexes(original, items, bound);
      checkImportLineage(original, items);
      assertCurrent();
      return { job: original, documents, items };
    });
    assertCurrent();
    return result;
  };
  const files = async (id: string) => {
    const original = await read(id),
      output: File[] = [];
    for (const document of original.documents) {
      const hash = await digest(await document.blob.arrayBuffer());
      assertCurrent();
      if (hash !== document.sha256) fail('The retained document differs from its original bytes. Nothing was changed.');
      output.push(
        new File([document.blob], document.fileName, { type: document.mime, lastModified: document.lastModified })
      );
    }
    return output;
  };
  const storeContext = { db, tables, owner, tripId, read, job, write, assertCurrent, repo };
  return importStoreMethods(storeContext, files);
}

function importStoreMethods(storeContext: ImportStoreContext, files: (id: string) => Promise<File[]>) {
  const { db, tripId, read, job, assertCurrent } = storeContext;
  return {
    read,
    files,
    assertCurrent,
    nativeDraft: nativeDraftMethods(storeContext),
    continuation: importContinuationMethods(storeContext),
    list: async () => {
      assertCurrent();
      const rows = await db.familyImportJobs.where('tripId').equals(tripId).toArray();
      assertCurrent();
      for (const row of rows) await job(row.id);
      return rows.sort((a, b) => b.createdAt - a.createdAt);
    },
    create: (id: string, sources: File[]) => createImport(storeContext, id, sources),
    complete: (id: string, response: BookingImportPreviewResponse) => completeImport(storeContext, id, response),
    failed: (id: string, message: string) => failImport(storeContext, id, message),
    review: (id: string, itemId: string, revision: number, decision: ReviewDecision) =>
      reviewImport(storeContext, id, itemId, revision, decision),
    reviewSource: async (
      id: string,
      itemId: string,
      revision: number,
      checks: readonly ImportSourceCheck[],
      followups: FamilyImportFollowups
    ) => {
      const snapshot = await read(id),
        item = snapshot.items.find((i) => i.id === itemId);
      if (!item) fail('This source item is no longer available.');
      return reviewImport(storeContext, id, itemId, revision, {
        kind: 'reviewed',
        item: item.reviewed ?? item.original,
        followups,
        sourceChecks: checks,
      });
    },
  };
}

type ReviewDecision =
  | { kind: 'skipped' }
  | { kind: 'reviewed'; item: unknown; followups: FamilyImportFollowups; sourceChecks?: readonly ImportSourceCheck[] };

export type ImportStoreContext = {
  repo: FamilyFrontendRepository;
  db: TrekOfflineDb;
  tables: Table[];
  owner: SourceDatabaseOwner;
  tripId: string;
  read: (id: string) => Promise<RetainedFamilyImport>;
  job: (id: string) => Promise<FamilyImportJobRow>;
  write: () => void;
  assertCurrent: () => void;
};
async function createImport(context: ImportStoreContext, id: string, sources: File[]) {
  const { db, tables, owner, tripId, write, assertCurrent } = context;
  write();
  if (
    !/^family-local-[a-f0-9-]{36}$/.test(id) ||
    !sources.length ||
    sources.length > 5 ||
    sources.some((f) => f.size > 10 * 1024 * 1024)
  )
    fail('Choose up to five import documents no larger than 10 MB each.');
  const documents: FamilyImportDocumentRow[] = [];
  for (const [ordinal, file] of sources.entries()) {
    const bytes = await file.arrayBuffer();
    assertCurrent();
    documents.push({
      id: crypto.randomUUID(),
      jobId: id,
      ordinal,
      fileName: file.name,
      mime: file.type,
      lastModified: file.lastModified,
      bytes: bytes.byteLength,
      sha256: await digest(bytes),
      blob: new Blob([bytes], { type: file.type }),
    });
    assertCurrent();
  }
  await db.transaction('rw', tables, async () => {
    write();
    await db.familyImportJobs.add({
      id,
      format: 'family.import-review.v1',
      owner,
      tripId,
      createdAt: Date.now(),
      documentCount: documents.length,
      itemCount: null,
      status: 'parsing',
      warnings: [],
      error: null,
    });
    await db.familyImportDocuments.bulkAdd(documents);
    write();
  });
  assertCurrent();
}

async function completeImport(context: ImportStoreContext, id: string, response: BookingImportPreviewResponse) {
  const { db, tables, read, write } = context;
  write();
  if (response.items.length > 500 || new TextEncoder().encode(JSON.stringify(response)).byteLength > 2 * 1024 * 1024)
    fail('This import exceeds the retained review bound. Keep its original documents.');
  await db.transaction('rw', tables, async () => {
    write();
    const original = await read(id);
    if (original.job.status === 'ready') return; // A concurrent poll must never replace the first retained result.
    if (original.job.status !== 'parsing') fail('This import is no longer parsing. Keep its original documents.');
    const items = response.items.map((value, ordinal): FamilyImportItemRow => {
      const item = preview(value),
        document = original.documents.find(
          (d) => d.ordinal === item.source.fileIndex && d.fileName === item.source.fileName
        );
      if (!document) return fail('The parsed item has no unambiguous original document. Keep the import for review.');
      return {
        id: crypto.randomUUID(),
        jobId: id,
        ordinal,
        documentId: document.id,
        original: item,
        revision: 0,
        decision: 'unreviewed',
        reviewed: null,
        followups: null,
      };
    });
    await db.familyImportItems.bulkAdd(items);
    await db.familyImportJobs.update(id, {
      status: 'ready',
      itemCount: items.length,
      warnings: [...response.warnings],
      error: null,
    });
    write();
  });
  return read(id);
}

async function failImport(context: ImportStoreContext, id: string, message: string) {
  const { db, job, write } = context;
  write();
  await db.transaction('rw', db.familyImportJobs, async () => {
    const original = await job(id);
    if (original.status === 'parsing') await db.familyImportJobs.update(id, { status: 'error', error: message });
    write();
  });
}

async function reviewImport(
  context: ImportStoreContext,
  id: string,
  itemId: string,
  expectedRevision: number,
  decision: ReviewDecision
) {
  const { db, tables, read, write } = context;
  write();
  await db.transaction('rw', tables, async () => {
    const original = await read(id),
      row = original.items.find((item) => item.id === itemId);
    assertCurrentImportItem(original.job, itemId);
    if (
      original.job.status !== 'ready' ||
      !row ||
      row.save !== undefined ||
      row.nativeDraft !== undefined ||
      row.revision !== expectedRevision
    )
      fail('This import review changed. Reopen its retained review before saving another decision.');
    let reviewed = null,
      followups = null;
    if (decision.kind === 'reviewed') {
      reviewed = preview(decision.item);
      followups = structuredClone(decision.followups);
      if (
        JSON.stringify(reviewed.source) !== JSON.stringify(row.original.source) ||
        Object.keys(followups).sort().join(',') !== 'attachDocumentIds,createExpense,createStay' ||
        !Array.isArray(followups.attachDocumentIds) ||
        new Set(followups.attachDocumentIds).size !== followups.attachDocumentIds.length ||
        followups.attachDocumentIds.some((doc) => !original.documents.some((d) => d.id === doc)) ||
        typeof followups.createExpense !== 'boolean' ||
        typeof followups.createStay !== 'boolean'
      )
        fail('Review the original source and every requested follow-up explicitly. Nothing was changed.');
    } else if (decision.kind !== 'skipped') fail('This review decision is unsupported.');
    if (new TextEncoder().encode(JSON.stringify(reviewed)).byteLength > 2 * 1024 * 1024)
      fail('This review exceeds its retained data bound.');
    await db.familyImportItems.update(itemId, {
      revision: row.revision + 1,
      decision: decision.kind,
      reviewed,
      followups,
      sourceReview:
        decision.kind === 'reviewed' && decision.sourceChecks !== undefined
          ? makeImportSourceReview(row.original, row.revision + 1, decision.sourceChecks)
          : undefined,
    });
    write();
  });
  return read(id);
}

function checkImportIndexes(job: FamilyImportJobRow, items: FamilyImportItemRow[], bound: string[]) {
  const drafts = items
    .filter((i) => i.nativeDraft !== undefined)
    .map((i) => i.id)
    .sort();
  const exact = (raw: unknown, wanted: string[]) =>
    Array.isArray(raw) &&
    raw.every((v) => typeof v === 'string') &&
    JSON.stringify([...raw].sort()) === JSON.stringify(wanted);
  const valid = ['family.import-review.v3', 'family.import-review.v4'].includes(job.format)
    ? (job.format === 'family.import-review.v4' || drafts.length > 0) &&
      exact(job.draftItemIds, drafts) &&
      exact(job.boundItemIds, bound)
    : !drafts.length &&
      job.draftItemIds === undefined &&
      (job.format === 'family.import-review.v2'
        ? bound.length > 0 && exact(job.boundItemIds, bound)
        : !bound.length && job.boundItemIds === undefined);
  if (!valid)
    fail('The retained import save links or native draft links are incomplete or unsupported. Nothing was changed.');
}
