import type { TripFile } from '../../types';
import { fileWorkspace, type FileWorkspace } from './fileWorkspaceContract';
import type { FamilyIdentityRegistry } from './identity';
export type FileWorkspaceSnapshot = { view: FileWorkspace; trash: TripFile[] };
export function projectWorkspace(raw: FileWorkspace, ids: FamilyIdentityRegistry): FileWorkspaceSnapshot {
  const view = fileWorkspace.parse(raw);
  return {
    view,
    trash: view.trash.files.map((c) => {
      const f = c.state.file;
      if (!f) throw Error('Retained file required.');
      return {
        family_file_lifecycle: {
          phase: c.state.phase,
          restore: c.admission.restore,
          purge: c.admission.purge && c.state.phase === 'trashed',
        },
        id: ids.register('file', f.id),
        trip_id: ids.register('trip', f.trip_id),
        filename: f.storage_path,
        original_name: f.original_name,
        mime_type: f.mime_type ?? 'application/octet-stream',
        file_size: f.size_bytes,
        description: f.description,
        starred: f.starred ? 1 : 0,
        deleted_at: f.deleted_at,
        created_at: f.created_at,
        place_id: null,
        reservation_id: null,
        note_id: null,
        reservation_title: null,
        uploaded_by_name: null,
        uploaded_by_avatar: null,
        linked_place_ids: f.links.filter((l) => l.kind === 'location').map((l) => ids.register('place', l.target_id)),
        linked_reservation_ids: f.links
          .filter((l) => l.kind === 'reservation')
          .map((l) => ids.register('reservation', l.target_id)),
        linked_assignment_ids: [],
        family_linked_day_ids: f.links.filter((l) => l.kind === 'day').map((l) => ids.register('day', l.target_id)),
        uploaded_by: f.uploaded_by ? ids.register('person', f.uploaded_by) : null,
        url: '',
      };
    }),
  };
}
