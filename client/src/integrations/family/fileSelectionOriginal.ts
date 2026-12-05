import { z } from 'zod';
import type { QueuedMutation } from '../../db/offlineDb';
import {
  ORIGINAL_COMMAND_ARCHIVE_KEY,
  originalCommandDomains,
  originalCommandMetadata,
} from '../../db/originalCommandArchive';
import { fileFailure, fileOriginal } from './fileCommandOriginal';
import { bindFileSelectionReceipt, fileSelectionCommand, type FileSelectionReceipt } from './fileSelectionContract';
import { createOriginalStayIntentQueue, sameOriginalStayRow, type OriginalStayOwner } from './originalStayIntentQueue';
import { packingDependencyHash } from './packingBagDependencyContract';
export const fileSelectionOriginal = z
  .object({
    format: z.literal('family.trip-file-selection-intent.v1'),
    source_url: fileOriginal.shape.source_url,
    file_names: z
      .array(z.object({ file_id: z.string(), name: z.string().min(1).max(180) }).strict())
      .min(1)
      .max(50),
    command: fileSelectionCommand,
  })
  .strict()
  .superRefine((v, c) => {
    if (JSON.stringify(v.file_names.map((f) => f.file_id)) !== JSON.stringify(v.command.files.map((f) => f.file_id)))
      c.addIssue({ code: 'custom', message: 'Every original selected name must remain bound in order.' });
  });
export type FileSelectionOriginal = z.infer<typeof fileSelectionOriginal>;
export const fileSelectionOriginalUrl = (p: FileSelectionOriginal) =>
  `/trips/${p.command.scope.trip_id}/family/file-selections/original`;
export const fileSelectionQueue = createOriginalStayIntentQueue(
  fileSelectionOriginal.parse,
  fileSelectionOriginalUrl,
  'file selection'
);
/** Terminal proof includes every refused item. It is preserved before the live original can be retired. */
export async function preserveFileSelectionResult(
  owner: OriginalStayOwner,
  p: FileSelectionOriginal,
  ack: FileSelectionReceipt,
  row: QueuedMutation
) {
  bindFileSelectionReceipt(ack, p.command);
  owner.assertCurrent();
  const hash = await packingDependencyHash(row, true);
  owner.assertCurrent();
  await owner.db.transaction('rw', owner.db.syncMeta, owner.db.mutationQueue, async () => {
    owner.assertCurrent();
    const current = await owner.db.mutationQueue.get(row.id);
    if (
      !sameOriginalStayRow(current, row) ||
      typeof row.tripId !== 'number' ||
      !fileSelectionQueue.matches(row, p, row.tripId)
    )
      throw fileFailure();
    const old = await owner.db.syncMeta.get(ORIGINAL_COMMAND_ARCHIVE_KEY),
      domains = originalCommandDomains(old);
    if (!domains) throw fileFailure('The original selection archive is unavailable. Nothing was removed.');
    const prior = domains.file_selection.find((e) => e.id === row.id),
      proof = { format: 'family.trip-file-selection-proof.v1', acknowledgement: ack };
    if (prior) {
      if (
        prior.row_sha256 !== hash ||
        !sameOriginalStayRow(prior.row, row) ||
        !sameOriginalStayRow(prior.proof, proof) ||
        prior.state !== 'committed'
      )
        throw fileFailure();
      return;
    }
    const next = originalCommandMetadata(old, 'file_selection', [
      ...domains.file_selection,
      { id: row.id, row: structuredClone(row), row_sha256: hash, state: 'committed', proof },
    ]);
    await owner.db.syncMeta.put(next);
    owner.assertCurrent();
  });
}
