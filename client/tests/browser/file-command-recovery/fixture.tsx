import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import api from '../../../src/api/client';
import FileManager from '../../../src/components/Files/FileManager';
import { ToastContainer, useToast } from '../../../src/components/shared/Toast';
import { offlineDb, reopenAnonymous, reopenForUser } from '../../../src/db/offlineDb';
import { installSourcePolicy, sourceOwnerName, type SourceDatabaseOwner } from '../../../src/db/sourceDatabase';
import { TranslationProvider, useTranslation } from '../../../src/i18n';
import '../../../src/index.css';
import { RetainedFileCommandPort } from '../../../src/integrations/family/fileCommandPort';
import { FileCommandSession } from '../../../src/integrations/family/fileCommandSession';
import {
  bindFileReceipt,
  fileCommand,
  fileCommandContext,
} from '../../../src/integrations/family/fileCommandV2Contract';
import type { PlannerReadGuard } from '../../../src/integrations/family/plannerReadGuard';
import { FamilyFrontendRepository } from '../../../src/integrations/family/repository';
import { activateFamilyFrontend } from '../../../src/integrations/family/runtime';
import { useFamilyUiPermissions } from '../../../src/integrations/family/uiPermissions';
import '../../../src/mobile/mobile.css';
import MFileLinkSheet from '../../../src/mobile/screens/trip/tabs/MFileLinkSheet';
import MFileMenuSheet from '../../../src/mobile/screens/trip/tabs/MFileMenuSheet';
import { installPlannerFileCommandPort } from '../../../src/repo/plannerFileCommandPort';
import { installPlannerReadPort } from '../../../src/repo/plannerReadPort';
import { useAuthStore } from '../../../src/store/authStore';
import { usePluginStore } from '../../../src/store/pluginStore';
import { useTripStore } from '../../../src/store/tripStore';
import { setAuthed } from '../../../src/sync/authGate';
import wire from '../../helpers/fixtures/fileLocationCommandWire.json';
const source = 'https://file.fixture.invalid',
  initial = fileCommandContext.parse(wire.context),
  scope = initial.scope;
const owner: SourceDatabaseOwner = {
  format: 'family.native-owner.v1',
  source,
  user_id: scope.user_id,
  family_id: scope.family_id,
  person_id: scope.person_id,
  native_user: 441122,
};
const repo = new FamilyFrontendRepository(
  async () => ({
    userId: scope.user_id,
    familyId: scope.family_id,
    personId: scope.person_id,
    user: { username: 'Fixture', email: 'fixture@example.invalid', avatar_url: null, created_at: '2026-01-01' },
  }),
  undefined,
  () => ({ userId: scope.user_id, familyId: scope.family_id, personId: scope.person_id, source })
);
const ids = (await repo.views()).ids,
  trip = ids.register('trip', scope.trip_id),
  file = ids.register('file', initial.file_id),
  location = '99999999-9999-4999-8999-999999999999',
  place = ids.register('place', location);
const current = structuredClone(initial);
let executions = 0,
  mode = 'normal';
const receipts = new Map<string, unknown>();
current.state.original_name = 'ticket.pdf';
current.state.description = 'Original note';
current.state.links = [];
const publish = () =>
  useTripStore.setState({
    trip: {
      id: trip,
      title: 'File controls',
      family_calendar: { trip_revision: current.observation.trip_revision },
    } as never,
    places: [{ id: place, trip_id: trip, name: 'Museum' } as never],
    reservations: [],
    files: [
      {
        id: file,
        trip_id: trip,
        filename: current.state.storage_path,
        original_name: current.state.original_name,
        mime_type: current.state.mime_type ?? 'application/octet-stream',
        file_size: current.state.size_bytes,
        description: current.state.description,
        starred: current.state.starred ? 1 : 0,
        deleted_at: null,
        place_id: null,
        reservation_id: null,
        created_at: '2026-12-04T00:00:00Z',
        linked_place_ids: current.state.links
          .filter((l) => l.kind === 'location')
          .map((l) => ids.register('place', l.target_id)),
        linked_reservation_ids: [],
        family_file_context: structuredClone(current),
      } as never,
    ],
  });
const confirm = async (_c: typeof current, g: PlannerReadGuard) => {
  await g.commit(publish);
};
const port = new RetainedFileCommandPort(repo, {
  source: () => source,
  disposed: () => false,
  allowed: () => true,
  confirmCurrent: confirm,
  block: async () => {},
});
api.defaults.adapter = async (config) => ({
  data: config.url === '/plugins' || config.url?.includes('/docsync/') ? [] : {},
  status: 200,
  statusText: 'OK',
  headers: {},
  config,
});
await reopenAnonymous();
installSourcePolicy({
  select: async () => ({
    name: await sourceOwnerName(owner),
    owner,
    current: () => true,
    writable: () => true,
    initialize: () => true,
  }),
  read: async () => ({
    name: await sourceOwnerName(owner),
    owner,
    current: () => true,
    writable: () => true,
    initialize: () => true,
  }),
});
setAuthed(true);
activateFamilyFrontend();
await reopenForUser(owner.native_user);
publish();
usePluginStore.setState({ plugins: [], loaded: true });
useAuthStore.setState({
  user: { id: owner.native_user, role: 'admin', username: 'Fixture' } as never,
  isAuthenticated: true,
});
installPlannerReadPort({
  places: async () => ({ places: useTripStore.getState().places }),
  days: async () => ({ days: [] }),
  reloadFiles: async () => {
    publish();
  },
});
installPlannerFileCommandPort(port);
useFamilyUiPermissions.setState({
  controller: {
    isCurrent: () => true,
    supportsAction: (a) => a === 'file_edit',
    gov: { layer: 'published', canMutate: true, actionOutcomes: { 'trip.files.metadata': 'direct' } } as never,
  },
});
const rpc = async (name: string, args: unknown) => {
  if (name === 'get_family_trip_file_context_v2') return { data: structuredClone(current), error: null };
  const input = args as { p_command: unknown; p_cancel?: boolean },
    p = fileCommand.parse(input.p_command);
  if (name === 'get_family_trip_file_command_outcome_v2')
    return {
      data: {
        status: receipts.has(p.operation_id) ? 'committed' : input.p_cancel ? 'cancelled' : 'unknown',
        acknowledgement: receipts.get(p.operation_id) ?? null,
      },
      error: null,
    };
  if (name !== 'execute_family_trip_file_command_v2') throw Error('Unexpected fixture RPC');
  if (!receipts.has(p.operation_id)) {
    if (
      p.observation.file_sha256 !== current.observation.file_sha256 ||
      p.observation.trip_revision !== current.observation.trip_revision
    )
      throw Error('Stale UI observation');
    executions++;
    const before = current.observation.trip_revision;
    if ('description' in p.changes.metadata) current.state.description = p.changes.metadata.description ?? null;
    if ('starred' in p.changes.metadata) current.state.starred = p.changes.metadata.starred === true;
    for (const l of p.changes.links) {
      current.state.links = current.state.links.filter((x) => x.kind !== l.kind || x.target_id !== l.target_id);
      if (l.present) current.state.links.push({ id: crypto.randomUUID(), kind: l.kind, target_id: l.target_id });
    }
    current.observation = { trip_revision: before + 1, file_sha256: executions.toString(16).padStart(64, '0') };
    receipts.set(
      p.operation_id,
      bindFileReceipt(
        {
          format: 'family.trip-file-receipt.v2',
          state: 'published',
          operation_id: p.operation_id,
          file_id: p.file_id,
          trip_id: scope.trip_id,
          changed: true,
          trip_revision_before: before,
          trip_revision_after: before + 1,
          file_sha256_after: current.observation.file_sha256,
          read_current_required: true,
        },
        p
      )
    );
    if (mode === 'lost') {
      mode = 'normal';
      throw new TypeError('Synthetic lost committed reply');
    }
  }
  return { data: receipts.get(p.operation_id), error: null };
};
const browser = {
  ready: true,
  rpc,
  mode: (v: string) => {
    mode = v;
  },
  model: async () => ({
    files: useTripStore.getState().files,
    queue: await offlineDb.mutationQueue.toArray(),
    executions,
  }),
  recover: async () => {
    const row = (await offlineDb.mutationQueue.toArray())[0];
    if (!row) throw Error('Expected retained original');
    const s = new FileCommandSession(
      repo,
      { source: () => source, disposed: () => false, confirmCurrent: confirm },
      row.body as never
    );
    return s.reconcile();
  },
};
(window as unknown as { fileCommandBrowser: typeof browser }).fileCommandBrowser = browser;
export function App() {
  const files = useTripStore((s) => s.files),
    places = useTripStore((s) => s.places),
    { t } = useTranslation(),
    toast = useToast(),
    [links, setLinks] = useState(false);
  const phone = window.innerWidth < 768;
  const planner = {
    t,
    tripId: trip,
    trip: useTripStore.getState().trip,
    places,
    reservations: [],
    TRANSPORT_TYPES: new Set(),
    can: (action: string) => action === 'file_edit',
    tripActions: useTripStore.getState(),
    toast,
  };
  return (
    <MemoryRouter>
      <main>
        <h1>Files</h1>
        {phone ? (
          <>
            <MFileMenuSheet
              planner={planner as never}
              file={links ? null : files[0]}
              onClose={() => {}}
              onOpenLinks={() => setLinks(true)}
            />
            <MFileLinkSheet planner={planner as never} file={links ? files[0] : null} onClose={() => setLinks(false)} />
          </>
        ) : (
          <FileManager
            tripId={trip}
            files={files}
            places={places}
            reservations={[]}
            onUpload={async () => {
              throw Error('Upload not admitted');
            }}
            onDelete={async () => {
              throw Error('Trash not admitted');
            }}
          />
        )}
      </main>
      <ToastContainer />
    </MemoryRouter>
  );
}
const root = document.getElementById('root');
if (!root) throw Error('Fixture root missing');
createRoot(root).render(
  <TranslationProvider>
    <App />
  </TranslationProvider>
);
