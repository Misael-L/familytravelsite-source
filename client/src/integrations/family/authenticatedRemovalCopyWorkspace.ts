import {
  createRemovalCopyClient,
  parseRemovalCopyWriteContext,
  prepareRemovalCopyOriginal,
} from '@family/backend/lib/costs/removalCopy';
import { createRemovalCopyCancellationClient } from '@family/backend/lib/costs/removalCopyCancellation';
import { withFamilyOperationContext } from '@family/backend/supabase/operationContext';
import { createRemovalCopyCancellationRpc } from '@family/backend/supabase/removalCopyCancellationRpc';
import { createRemovalCopyRpc, removalCopyPort, type RemovalCopyRpc } from '@family/backend/supabase/removalCopyRpc';
import {
  createAuthenticatedRetainedCopyWorkspace,
  type RetainedCopyWorkspaceEnvironment,
} from './authenticatedRetainedCopyWorkspace';
import { removalCopyJournal } from './removalCopyJournal';
import { removalCopyProtocol } from './removalCopyProtocol';
import { removalCopyQualificationEnabled } from './removalCopyRecovery';
import { removalCopyWorkspaceQualified } from './removalCopyWorkspaceQualification';
import type { FamilyFrontendRepository } from './repository';
export function createAuthenticatedRemovalCopyWorkspace(
  repo: FamilyFrontendRepository,
  env: RetainedCopyWorkspaceEnvironment,
  selector: number | string
) {
  return createAuthenticatedRetainedCopyWorkspace(repo, env, selector, {
    qualified: removalCopyWorkspaceQualified,
    recoveryQualified: removalCopyQualificationEnabled,
    protocol: removalCopyProtocol,
    journal: removalCopyJournal,
    client(opening, check, owner) {
      const rpc = createRemovalCopyRpc(opening),
        call: RemovalCopyRpc = (name, args) =>
          withFamilyOperationContext({ assertCurrent: check }, () => rpc(name, args)),
        port = removalCopyPort(call),
        cancelRpc = createRemovalCopyCancellationRpc(opening),
        copy = createRemovalCopyClient(port, owner),
        cancellation = createRemovalCopyCancellationClient(
          {
            outcome: (command, cancel) =>
              withFamilyOperationContext({ assertCurrent: check }, () => cancelRpc(command, cancel)),
          },
          owner
        );
      return {
        ...copy,
        ...cancellation,
        writeContext: port.writeContext,
        prepare: (input) =>
          prepareRemovalCopyOriginal({ ...input, write_context: parseRemovalCopyWriteContext(input.write_context) }),
      };
    },
  });
}
