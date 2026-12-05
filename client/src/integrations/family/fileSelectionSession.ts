import { withFamilyOperationContext } from '@family/backend/supabase/operationContext';
import type { QueuedMutation } from '../../db/offlineDb';
import { captureWriteSession } from '../../sync/writeSession';
import { fileFailure } from './fileCommandOriginal';
import {
  bindFileSelectionReceipt,
  fileSelectionCurrent,
  type FileSelectionCurrent,
  type FileSelectionReceipt,
} from './fileSelectionContract';
import {
  fileSelectionOriginal,
  fileSelectionQueue,
  preserveFileSelectionResult,
  type FileSelectionOriginal,
} from './fileSelectionOriginal';
import { executeFileSelection, readFileSelectionCurrent, readFileSelectionOutcome } from './fileWorkspaceRpc';
import {
  OriginalStayCommandSession,
  type OriginalStayEnvironment,
  type OriginalStayPreparedRefresh,
} from './originalStayCommandSession';
import { createConfirmedSelectionReadGuard, type PlannerReadGuard } from './plannerReadGuard';
import type { FamilyFrontendRepository } from './repository';
export type FileSelectionEnvironment = OriginalStayEnvironment & {
  confirmCurrent?: (c: FileSelectionCurrent, g: PlannerReadGuard) => Promise<void>;
  prepareCurrent?: (c: FileSelectionCurrent, g: PlannerReadGuard) => Promise<OriginalStayPreparedRefresh>;
};
export class FileSelectionSession extends OriginalStayCommandSession<
  FileSelectionOriginal,
  FileSelectionReceipt,
  FileSelectionCurrent
> {
  constructor(
    repo: FamilyFrontendRepository,
    env: FileSelectionEnvironment,
    original: FileSelectionOriginal,
    options: { expected?: QueuedMutation; cold?: boolean } = {}
  ) {
    const p = fileSelectionOriginal.parse(structuredClone(original)),
      owner = captureWriteSession();
    let ack: FileSelectionReceipt | undefined;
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
    const confirmed = (r: FileSelectionReceipt) => (ack = bindFileSelectionReceipt(r, p.command));
    super(
      repo,
      env,
      p,
      {
        parse: fileSelectionOriginal.parse,
        transport: {
          execute: async () => confirmed(await perform(() => executeFileSelection(p.command))),
          outcome: async (_p, _s, c) => {
            const r = await perform(() => readFileSelectionOutcome(p.command, c));
            return r.status === 'committed' ? { ...r, acknowledgement: confirmed(r.acknowledgement) } : r;
          },
        },
        queue: {
          ...fileSelectionQueue,
          acknowledge: async (o, packet, n, row) => {
            if (ack && row) await preserveFileSelectionResult(o, packet, ack, row);
            await fileSelectionQueue.acknowledge(o, packet, n, row);
          },
        },
        checkCurrent: (raw, expected) => {
          const c = fileSelectionCurrent.parse(raw);
          if (
            Object.entries(expected).some(([k, v]) => c.workspace.scope[k as keyof typeof c.workspace.scope] !== v) ||
            JSON.stringify(c.selected.map((f) => f.file_id)) !== JSON.stringify(p.command.files.map((f) => f.file_id))
          )
            throw fileFailure();
          return c;
        },
        revision: (c) => c.workspace.trip_revision,
        requireRefresh: true,
        confirmCurrent: env.confirmCurrent,
        prepareCurrent: env.prepareCurrent,
        readGuard: (o, t, e, b, r) =>
          createConfirmedSelectionReadGuard(o, t, e, b, { original: p, acknowledgement: r }),
        changed: () => fileFailure(),
        queued: () => fileFailure('Reconnect to check the retained file selection.'),
        outcomeOffline: () => fileFailure('Reconnect to inspect every original selected result.'),
      },
      { ...options, readCurrent: () => perform(() => readFileSelectionCurrent(p.command)) }
    );
  }
}
