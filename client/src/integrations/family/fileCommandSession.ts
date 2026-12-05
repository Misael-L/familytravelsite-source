import { withFamilyOperationContext } from '@family/backend/supabase/operationContext';
import { stayAuthIdentity } from '@family/backend/supabase/stayRpc';
import type { QueuedMutation } from '../../db/offlineDb';
import { captureWriteSession } from '../../sync/writeSession';
import {
  checkedFileContext,
  fileCommandQueue,
  fileCommandTransport,
  fileFailure,
  fileOriginal,
  type FileOriginal,
} from './fileCommandOriginal';
import { fileCommandContext, type FileCommandContext, type FileCommandReceipt } from './fileCommandV2Contract';
import { readFileCommandContext } from './fileCommandV2Rpc';
import {
  OriginalStayCommandSession,
  type OriginalStayEnvironment,
  type OriginalStayPreparedRefresh,
} from './originalStayCommandSession';
import { createConfirmedFileReadGuard, type PlannerReadGuard } from './plannerReadGuard';
import type { FamilyFrontendRepository } from './repository';
export type FileCommandEnvironment = OriginalStayEnvironment & {
  confirmCurrent?: (c: FileCommandContext, g: PlannerReadGuard) => Promise<void>;
  prepareCurrent?: (c: FileCommandContext, g: PlannerReadGuard) => Promise<OriginalStayPreparedRefresh>;
};
export class FileCommandSession extends OriginalStayCommandSession<
  FileOriginal,
  FileCommandReceipt,
  FileCommandContext
> {
  constructor(
    repo: FamilyFrontendRepository,
    env: FileCommandEnvironment,
    original: FileOriginal,
    options: {
      expected?: QueuedMutation;
      cold?: boolean;
      auth?: typeof stayAuthIdentity;
      readCurrent?: () => Promise<unknown>;
      transport?: typeof fileCommandTransport;
    } = {}
  ) {
    original = fileOriginal.parse(structuredClone(original));
    const local = captureWriteSession(),
      context = repo.captureContext(original.command.scope.trip_id, { revision: false });
    const check = () => {
      local.assertCurrent();
      context.assertCurrent();
      if (env.disposed() || env.source() !== original.source_url) throw fileFailure();
    };
    const perform = <T>(fn: () => T) => withFamilyOperationContext({ assertCurrent: check }, fn),
      transport = options.transport ?? fileCommandTransport;
    super(
      repo,
      env,
      original,
      {
        parse: fileOriginal.parse,
        transport: {
          execute: (p) => perform(() => transport.execute(p)),
          outcome: (p, s, c) => perform(() => transport.outcome(p, s, c)),
        },
        queue: fileCommandQueue,
        checkCurrent: (raw, expected) => {
          const c = checkedFileContext(raw, expected);
          if (c.file_id !== original.command.file_id) throw fileFailure();
          return c;
        },
        revision: (c) => c.observation.trip_revision,
        requireRefresh: true,
        readGuard: (owner, trip, expected, blocked, ack) =>
          createConfirmedFileReadGuard(owner, trip, expected, blocked, { original, acknowledgement: ack }),
        confirmCurrent: env.confirmCurrent,
        prepareCurrent: env.prepareCurrent,
        changed: () => fileFailure(),
        queued: () => fileFailure('Reconnect to confirm the retained original file change.'),
        outcomeOffline: () => fileFailure('Reconnect to inspect the original file change.'),
      },
      {
        ...options,
        readCurrent:
          options.readCurrent ??
          (() =>
            perform(() =>
              readFileCommandContext(original.command.scope.trip_id, original.command.file_id).then((c) =>
                fileCommandContext.parse(c)
              )
            )),
      }
    );
  }
}
