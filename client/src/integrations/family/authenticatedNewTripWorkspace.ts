import { withFamilyOperationContext } from '@family/backend/supabase/operationContext';
import { stayAuthIdentity } from '@family/backend/supabase/stayRpc';
import { offlineSourceOwner } from '../../db/offlineDb';
import { captureWriteSession } from '../../sync/writeSession';
import { getSupabaseUrl } from './legacy/data/supabase/env';
import { parseNewTripScope, requireNewTrip } from './newTripCommandContract';
import { newTripDialogQualified } from './newTripCommandQualification';
import {
  readNewTripDraftImage,
  readNewTripDraftRevision,
  readNewTripDrafts,
  saveNewTripDraft,
  setNewTripDraftArchived,
} from './newTripDraftStore';
import { createNewTripPhotoSelectionPort } from './newTripPhotoSelectionRpc';
import { createNewTripPort } from './newTripRpc';
import { createNewTripSubmissionController } from './newTripSubmissionController';
import type { FamilyFrontendRepository } from './repository';
/** Captures the actual Family actor and backend. Local saves already requested by
 * the editor may finish after close; network effects and UI publication may not. */
export async function openAuthenticatedNewTripWorkspace(repo: FamilyFrontendRepository, disposed: () => boolean) {
  requireNewTrip(newTripDialogQualified());
  const owner = captureWriteSession(),
    actor = repo.captureContext(undefined, { revision: false }),
    source = getSupabaseUrl();
  const local = () => {
    owner.assertCurrent();
    actor.assertCurrent();
    requireNewTrip(offlineSourceOwner()?.source === source && getSupabaseUrl() === source);
  };
  const check = () => {
    local();
    requireNewTrip(!disposed() && newTripDialogQualified());
  };
  const call = <T>(work: () => Promise<T>) => withFamilyOperationContext({ assertCurrent: check }, work);
  check();
  const opening = await call(() => stayAuthIdentity()),
    session = await repo.session();
  check();
  const scope = parseNewTripScope({
    version: 1,
    layer: 'proposal',
    family_id: session.familyId,
    user_id: session.userId,
    person_id: session.personId,
    session_id: opening.session_id,
  });
  requireNewTrip(opening.user_id === scope.user_id);
  const raw = createNewTripPort(scope, source);
  const port = {
    create: (...a: Parameters<typeof raw.create>) => call(() => raw.create(...a)),
    outcome: (...a: Parameters<typeof raw.outcome>) => call(() => raw.outcome(...a)),
    upload: (...a: Parameters<typeof raw.upload>) => call(() => raw.upload(...a)),
    coverOutcome: (...a: Parameters<typeof raw.coverOutcome>) => call(() => raw.coverOutcome(...a)),
  };
  const controller = createNewTripSubmissionController(owner, scope, port);
  return {
    scope,
    check,
    current: () => {
      try {
        check();
        return true;
      } catch {
        return false;
      }
    },
    controller,
    read: <T>(work: () => Promise<T>) => call(work),
    drafts: async () => {
      check();
      const rows = await readNewTripDrafts(owner);
      check();
      return rows;
    },
    revision: (id: string, revision: number) => readNewTripDraftRevision(owner, id, revision),
    image: (id: string, hash: string) => readNewTripDraftImage(owner, id, hash),
    save: async (...args: Parameters<typeof saveNewTripDraft> extends [unknown, ...infer A] ? A : never) => {
      local();
      const result = await saveNewTripDraft(owner, ...args);
      local();
      return result;
    },
    archive: async (...args: Parameters<typeof setNewTripDraftArchived> extends [unknown, ...infer A] ? A : never) => {
      local();
      const result = await setNewTripDraftArchived(owner, ...args);
      local();
      return result;
    },
    photo: async (draftId: string, photoId: string) => {
      check();
      const selected = await call(() => createNewTripPhotoSelectionPort(scope, draftId, source).select(photoId));
      check();
      return selected;
    },
    dispose: () => controller.dispose(),
  };
}
