import { withFamilyOperationContext } from '@family/backend/supabase/operationContext';
import {
  createAuthenticatedRetainedCopyWorkspace,
  type RetainedCopyWorkspaceEnvironment,
} from './authenticatedRetainedCopyWorkspace';
import { createGuestCopyClient } from './guestCopyClient';
import { prepareGuestCopyOriginal } from './guestCopyContract';
import { guestCopyJournal } from './guestCopyJournal';
import { guestCopyFailure } from './guestCopyOriginal';
import { guestCopyProtocol } from './guestCopyProtocol';
import { guestCopyQualified } from './guestCopyQualification';
import { createGuestCopyRpc } from './guestCopyRpc';
import type { FamilyFrontendRepository } from './repository';
import { createTripPeopleSnapshotReader } from './tripPeopleRead';
export function createAuthenticatedGuestCopyWorkspace(
  repo: FamilyFrontendRepository,
  env: RetainedCopyWorkspaceEnvironment,
  selector: number | string
) {
  return createAuthenticatedRetainedCopyWorkspace(repo, env, selector, {
    qualified: guestCopyQualified,
    recoveryQualified: guestCopyQualified,
    protocol: guestCopyProtocol,
    journal: guestCopyJournal,
    client(opening, check, owner) {
      const rpc = createGuestCopyRpc(opening),
        copy = createGuestCopyClient(
          (name, args) => withFamilyOperationContext({ assertCurrent: check }, () => rpc(name, args)),
          owner
        );
      return { ...copy, prepare: prepareGuestCopyOriginal };
    },
    async confirmDestination(repo, ack, check) {
      check();
      const snapshot = await createTripPeopleSnapshotReader(repo)(ack.destination_trip_id);
      check();
      // Current names/participation may legitimately change after Copy. Immutable identity mappings must still resolve.
      for (const m of ack.receipt.identities.person_mappings) {
        const row = snapshot.value.roster.find((row) => row.person_id === m.destination_person_id);
        if (!row || row.roster_id !== m.destination_roster_id || row.kind !== m.identity_kind) throw guestCopyFailure();
      }
      await snapshot.fence();
      check();
    },
  });
}
