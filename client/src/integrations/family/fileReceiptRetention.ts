import { captureFamilyOperation, withFamilyOperationContext } from '@family/backend/supabase/operationContext';
import { z } from 'zod';
import { fileFailure } from './fileCommandOriginal';
import { fileLifecycleContext, type FileLifecycleContext } from './fileLifecycleContract';
import { getSupabaseBrowserClient } from './legacy/data/supabase/client';
import { dependencyIdentity } from './packingBagDependencyContract';
import { receiptRecoveryQualificationEnabled } from './expenseReadQualification';

export const fileReceiptRetention = z
  .object({
    format: z.literal('family.trip-file-retention.v1'),
    lifecycle: fileLifecycleContext,
    financial: z.object({ published_receipt: z.boolean(), pending_receipt_proposal: z.boolean() }).strict(),
    actions: z.object({ trash: z.boolean(), restore: z.boolean(), purge: z.boolean() }).strict(),
    native_controls: z.literal(false),
  })
  .strict()
  .superRefine((v, c) => {
    const held = v.financial.published_receipt || v.financial.pending_receipt_proposal;
    for (const action of ['trash', 'restore', 'purge'] as const) {
      const expected = v.lifecycle.admission[action] && (action === 'restore' || !held);
      if (v.actions[action] !== expected)
        c.addIssue({
          code: 'custom',
          message: 'Financial retention actions contradict the current lifecycle authority.',
        });
    }
    if (held && (!v.lifecycle.state.file || v.lifecycle.state.file.deleted_at || v.lifecycle.state.purge_started))
      c.addIssue({ code: 'custom', message: 'Retained receipt requires an active file.' });
  });
export async function readFileReceiptRetention(trip: string, file: string) {
  const operation = captureFamilyOperation();
  const { data, error } = await operation.perform(() =>
    getSupabaseBrowserClient().rpc('get_family_trip_file_retention_v1', { p_trip_id: trip, p_file_id: file })
  );
  if (error) throw error;
  const r = fileReceiptRetention.parse(data);
  if (r.lifecycle.scope.trip_id !== trip || r.lifecycle.file_id !== file) throw fileFailure();
  return r;
}
/** Bounded selected-file preflight. Never changes the retained v1 command or
 * replaces its observation with a newer context. SQL still enforces retention. */
export async function requireFileReceiptActions(
  contexts: readonly FileLifecycleContext[],
  action: 'trash' | 'restore' | 'purge',
  check: () => void
) {
  check();
  if (!receiptRecoveryQualificationEnabled() || !contexts.length || contexts.length > 50) throw fileFailure();
  for (const c of contexts) {
    const r = await withFamilyOperationContext({ assertCurrent: check }, () =>
      readFileReceiptRetention(c.scope.trip_id, c.file_id)
    );
    check();
    if (dependencyIdentity(r.lifecycle, true) !== dependencyIdentity(c, true))
      throw fileFailure('Reload the complete Files view before changing this selection.');
    if (!r.actions[action])
      throw fileFailure(
        r.financial.pending_receipt_proposal
          ? 'This file is retained by a pending receipt proposal. Resolve the original proposal before deleting it.'
          : r.financial.published_receipt
            ? 'This file is attached to an expense receipt. Detach the receipt before deleting it.'
            : 'This file action is unavailable with the current lifecycle authority.'
      );
  }
  check();
}
