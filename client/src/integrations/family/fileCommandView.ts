import { readFileWorkspace } from './fileWorkspaceRpc';
import { projectWorkspace } from './fileWorkspaceView';
import { withFamilyOperationContext } from '@family/backend/supabase/operationContext';
import { stayAuthIdentity } from '@family/backend/supabase/stayRpc';
import { useTripStore } from '../../store/tripStore';
import { isEffectivelyOffline } from '../../sync/networkMode';
import { captureReadSession } from '../../sync/readSession';
import type { TripFile } from '../../types';
import { checkedFileContext, fileFailure } from './fileCommandOriginal';
import type { FileCommandContext, FileListView } from './fileCommandV2Contract';
import { readFileListView } from './fileCommandV2Rpc';
import type { FamilyFrontendRepository } from './repository';
export type ObservedFile = TripFile & {
  message_id: null;
  family_file_context: FileCommandContext;
  family_legacy_places: { id: string; name: string }[];
};
/** One locked SQL view owns Files metadata and every attachment kind. No legacy reader fallback. */
export function createFileCommandReader(
  repo: FamilyFrontendRepository,
  env: { source: () => string; disposed: () => boolean; lifecycle?:boolean }
) {
  return async (trip: string) => {
    const owner = captureReadSession(),
      context = repo.captureContext(trip, { revision: false }),
      source = env.source(),
      opening = useTripStore.getState().trip?.id;
    const check = () => {
      owner.assertCurrent();
      context.assertCurrent();
      if (
        env.disposed() ||
        env.source() !== source ||
        opening !== useTripStore.getState().trip?.id ||
        isEffectivelyOffline()
      )
        throw fileFailure();
    };
    check();
    const session = await repo.session();
    check();
    const auth = await stayAuthIdentity();
    check();
    const ids = (await repo.views()).ids;
    check();
    const actor = { trip_id: trip, family_id: session.familyId, user_id: session.userId, person_id: session.personId };
    const fence = async () => {
      check();
      const now = await repo.session();
      check();
      const a = await stayAuthIdentity();
      check();
      if (
        a.user_id !== actor.user_id ||
        a.session_id !== auth.session_id ||
        now.userId !== actor.user_id ||
        now.familyId !== actor.family_id ||
        now.personId !== actor.person_id ||
        repo.knownViews()?.ids !== ids ||
        repo.getLayer(trip) !== 'published'
      )
        throw fileFailure();
    };
    await fence();
    const workspace=env.lifecycle ? await withFamilyOperationContext({assertCurrent:check},()=>readFileWorkspace(trip)):undefined;
    const view = workspace?.active ?? await withFamilyOperationContext({ assertCurrent: check }, () => readFileListView(trip));
    await fence();
    if (
      view.scope.session_id !== auth.session_id ||
      Object.entries(actor).some(([key, value]) => view.scope[key as keyof typeof view.scope] !== value)
    )
      throw fileFailure();
    for (const row of view.files) checkedFileContext(row.context, actor);
    repo.rememberObservedFiles(
      trip,
      view.files.map((row) => ({ id: row.context.file_id, tripId: trip, storagePath: row.context.state.storage_path }))
    );
    const files: ObservedFile[] = view.files.map((row) => projectFile(row, ids));
    return { files, view, fence, workspace:workspace?projectWorkspace(workspace,ids):undefined };
  };
}
export function projectFile(
  row: FileListView['files'][number],
  ids: Awaited<ReturnType<FamilyFrontendRepository['views']>>['ids']
): ObservedFile {
  const c = row.context,
    s = c.state;
  return {
    id: ids.register('file', s.id),
    trip_id: ids.register('trip', s.trip_id),
    filename: s.storage_path,
    original_name: s.original_name,
    mime_type: s.mime_type ?? 'application/octet-stream',
    file_size: s.size_bytes,
    description: s.description,
    starred: s.starred ? 1 : 0,
    deleted_at: null,
    created_at: row.created_at,
    place_id: null,
    reservation_id: null,
    note_id: null,
    message_id: null,
    reservation_title: null,
    uploaded_by_name: null,
    uploaded_by_avatar: null,
    linked_place_ids: s.links.filter((l) => l.kind === 'location').map((l) => ids.register('place', l.target_id)),
    linked_reservation_ids: s.links
      .filter((l) => l.kind === 'reservation')
      .map((l) => ids.register('reservation', l.target_id)),
    linked_assignment_ids: [],
    family_linked_day_ids: s.links.filter((l) => l.kind === 'day').map((l) => ids.register('day', l.target_id)),
    uploaded_by: s.uploaded_by ? ids.register('person', s.uploaded_by) : null,
    url: `/api/family/files/${ids.register('file', s.id)}/open`,
    family_file_context: c,
    family_legacy_places: row.legacy_places,
  };
}
