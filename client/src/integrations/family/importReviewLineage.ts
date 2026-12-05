import { z } from 'zod';
import type { FamilyImportContinuation, FamilyImportItemRow, FamilyImportJobRow } from '../../db/familyImportRows';
import { nativeDraftIdentity } from './importNativeDraftContract';

const link = z
  .object({
    parent_item_id: z.string().uuid(),
    child_item_id: z.string().uuid(),
    kind: z.enum(['source_review', 'new_attempt']),
    parent_revision: z.number().int().positive(),
    parent_draft_revision: z.number().int().positive().nullable(),
    terminal: z
      .object({ operation_id: z.string().uuid(), status: z.enum(['cancelled', 'rejected']) })
      .strict()
      .nullable(),
  })
  .strict();
const changed = () => new Error('The retained review history is incomplete or changed. Keep its original work.');
export const importItemContinued = (job: FamilyImportJobRow, id: string) =>
  job.continuations?.some((l) => l.parent_item_id === id) ?? false;
export function assertCurrentImportItem(job: FamilyImportJobRow, id: string) {
  if (importItemContinued(job, id))
    throw new Error('This is an earlier retained entry. Open its current review; earlier work is read only.');
}
/** Forward-only single-successor chains, sharing retained documents without copying their bytes. */
export function checkImportLineage(job: FamilyImportJobRow, items: FamilyImportItemRow[]) {
  if (job.format !== 'family.import-review.v4') {
    if (job.continuations !== undefined || items.some((i) => i.previousItemId !== undefined)) throw changed();
    return;
  }
  const links = z.array(link).min(1).max(64).parse(job.continuations) as FamilyImportContinuation[],
    parents = new Set<string>(),
    children = new Set<string>();
  if (items.length - links.length > 500) throw changed();
  for (const l of links) {
    const { parent, child } = checkPair(l, items, parents, children);
    parents.add(parent.id);
    children.add(child.id);
  }
  if (items.some((i) => children.has(i.id) !== (i.previousItemId !== undefined))) throw changed();
}

function checkPair(
  l: FamilyImportContinuation,
  items: FamilyImportItemRow[],
  parents: Set<string>,
  children: Set<string>
) {
  const parent = items.find((i) => i.id === l.parent_item_id),
    child = items.find((i) => i.id === l.child_item_id);
  if (
    !parent ||
    !child ||
    parents.has(parent.id) ||
    children.has(child.id) ||
    parent.ordinal >= child.ordinal ||
    child.previousItemId !== parent.id ||
    parent.decision !== 'reviewed' ||
    parent.sourceReview === undefined ||
    parent.revision !== l.parent_revision ||
    ((parent.nativeDraft as { revision?: number } | undefined)?.revision ?? null) !== l.parent_draft_revision ||
    parent.documentId !== child.documentId ||
    nativeDraftIdentity(parent.original) !== nativeDraftIdentity(child.original)
  )
    throw changed();
  checkLinkKind(l, parent);
  return { parent, child };
}
function checkLinkKind(l: FamilyImportContinuation, parent: FamilyImportItemRow) {
  if (
    l.kind === 'source_review'
      ? parent.save !== undefined || l.terminal !== null
      : !parent.save ||
        !l.terminal ||
        (parent.save as { original?: { id?: string } }).original?.id !== l.terminal.operation_id
  )
    throw changed();
}
