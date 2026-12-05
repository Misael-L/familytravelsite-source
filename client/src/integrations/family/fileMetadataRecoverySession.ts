import { withFamilyOperationContext } from '@family/backend/supabase/operationContext';
import type { QueuedMutation } from '../../db/offlineDb';
import { captureWriteSession } from '../../sync/writeSession';
import {
  fileCommandQueue,
  fileCommandTransport,
  fileFailure,
  fileOriginal,
  type FileOriginal,
} from './fileCommandOriginal';
import type { FileCommandReceipt } from './fileCommandV2Contract';
import { fileRecovery, type FileRecovery } from './fileWorkspaceContract';
import { readFileRecovery } from './fileWorkspaceRpc';
import {
  OriginalStayCommandSession,
  type OriginalStayEnvironment,
  type OriginalStayPreparedRefresh,
} from './originalStayCommandSession';
import { createConfirmedFileReadGuard, type PlannerReadGuard } from './plannerReadGuard';
import type { FamilyFrontendRepository } from './repository';
export type MetadataRecoveryEnvironment = OriginalStayEnvironment & {
  confirmCurrent?: (c: FileRecovery, g: PlannerReadGuard) => Promise<void>;
  prepareCurrent?: (c: FileRecovery, g: PlannerReadGuard) => Promise<OriginalStayPreparedRefresh>;
};
/** A committed metadata receipt survives later Trash/purge; the recovery read never invents an active file. */
export class FileMetadataRecoverySession extends OriginalStayCommandSession<
  FileOriginal,
  FileCommandReceipt,
  FileRecovery
> {
  constructor(
    repo: FamilyFrontendRepository,
    env: MetadataRecoveryEnvironment,
    original: FileOriginal,
    options: { expected?: QueuedMutation; cold?: boolean } = {}
  ) {
    const p = fileOriginal.parse(structuredClone(original)),
      owner = captureWriteSession();
    const perform = <T>(fn: () => T) =>
      withFamilyOperationContext(
        {
          assertCurrent: () => {
            owner.assertCurrent();
            if (env.disposed() || env.source() !== p.source_url) throw fileFailure();
          },
        },
        fn
      );
    super(
      repo,
      env,
      p,
      {
        parse: fileOriginal.parse,
        transport: {
          execute: (p) => perform(() => fileCommandTransport.execute(p)),
          outcome: (p, s, c) => perform(() => fileCommandTransport.outcome(p, s, c)),
        },
        queue: fileCommandQueue,
        checkCurrent: (raw, expected) => {
          const c = fileRecovery.parse(raw);
          if (
            c.lifecycle.file_id !== p.command.file_id ||
            Object.entries(expected).some(([k, v]) => c.lifecycle.scope[k as keyof typeof c.lifecycle.scope] !== v)
          )
            throw fileFailure();
          return c;
        },
        revision: (c) => c.lifecycle.observation.trip_revision,
        requireRefresh: true,
        confirmCurrent: env.confirmCurrent,
        prepareCurrent: env.prepareCurrent,
        readGuard: (o, t, e, b, a) => createConfirmedFileReadGuard(o, t, e, b, { original: p, acknowledgement: a }),
        changed: () => fileFailure(),
        queued: () => fileFailure('Reconnect to check the retained metadata original.'),
        outcomeOffline: () => fileFailure('Reconnect to inspect the original metadata result.'),
      },
      { ...options, readCurrent: () => perform(() => readFileRecovery(p.command.scope.trip_id, p.command.file_id)) }
    );
  }
}
