import Dexie from 'dexie';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import {
  detachOfflineDatabase,
  invalidateOfflineSession,
  reopenAnonymous,
  reopenForUser,
} from '../../../src/db/offlineDb';
import { installSourcePolicy, sourceOwnerName, type SourceDatabaseOwner } from '../../../src/db/sourceDatabase';
import '../../../src/index.css';
import { FamilyImportReviewWorkspace } from '../../../src/integrations/family/FamilyImportReviewWorkspace';
import {
  openFamilyImportStore,
  type RetainedFamilyImport,
} from '../../../src/integrations/family/bookingImportRetention';
import { importSourceFields } from '../../../src/integrations/family/bookingImportSourceReview';
import { nativeImportConfirmationTargets } from '../../../src/integrations/family/importNativeConfirmation';
import type { ImportNativeDraft } from '../../../src/integrations/family/importNativeDraftContract';
import { importItemContinued } from '../../../src/integrations/family/importReviewLineage';
import { FamilyFrontendRepository } from '../../../src/integrations/family/repository';
import '../../../src/mobile/mobile.css';
import { useTripStore } from '../../../src/store/tripStore';
import { setAuthed } from '../../../src/sync/authGate';
import { setForcedOffline } from '../../../src/sync/networkMode';
import { importOwner, importTrip } from '../../helpers/familyImportIdentity';
import {
  createImportNativeEditorSimulation,
  type ImportNativeEditorSimulation,
} from '../../helpers/importNativeEditorSimulation';

type Kind = 'ordinary' | 'hotel' | 'transport' | 'transport_proposal';
const host = document.getElementById('root');
if (!host) throw new Error('Fixture root missing');
const root = createRoot(host);
let f: ImportNativeEditorSimulation, reference: { jobId: string; itemId: string; revision: number };
async function base() {
  let current = importOwner,
    active = true;
  const names = new Set<string>();
  const select = async () => {
    const owner = current,
      name = await sourceOwnerName(owner);
    names.add(name);
    return {
      name,
      owner,
      current: () => active && current === owner,
      writable: () => active && current === owner,
      initialize: () => active && current === owner,
    };
  };
  await reopenAnonymous();
  const release = installSourcePolicy({ select, read: select });
  detachOfflineDatabase();
  setAuthed(true);
  await reopenForUser(current.native_user);
  const session = () => ({
    userId: current.user_id,
    familyId: current.family_id,
    personId: current.person_id,
    user: {
      username: 'Browser fixture',
      email: 'browser@example.invalid',
      avatar_url: null,
      created_at: '2026-12-04T00:00:00Z',
    },
  });
  const repo = new FamilyFrontendRepository(
    async () => session(),
    undefined,
    () => ({ ...session(), source: current.source })
  );
  repo.core = async () => ({ trip: await repo.tripHeader(importTrip), days: [], places: [], schedule: [], notes: [] });
  return {
    repo,
    switchTo: async (owner: SourceDatabaseOwner) => {
      current = owner;
      await reopenForUser(owner.native_user);
    },
    end: () => {
      active = false;
      repo.clear();
    },
    close: async () => {
      active = false;
      release();
      detachOfflineDatabase();
      await reopenAnonymous();
      for (const name of names) await Dexie.delete(name);
      setAuthed(false);
    },
  };
}
function draw() {
  root.render(
    <StrictMode>
      <main className="mx-auto w-full max-w-4xl p-2">
        <FamilyImportReviewWorkspace
          key={`${reference.jobId}:${f.s.sid}`}
          source={f.source}
          editor={f.editor}
          tripId={importTrip}
        />
      </main>
    </StrictMode>
  );
}
async function boot(kind: Kind, resume = false, propose = false) {
  root.render(null);
  if (f) await f.close();
  setForcedOffline(false);
  f = await createImportNativeEditorSimulation(await base(), { transportProposals: kind === 'transport_proposal' });
  const sid = sessionStorage.getItem('import-fixture-session') ?? crypto.randomUUID();
  sessionStorage.setItem('import-fixture-session', sid);
  f.s.sid = sid;
  f.s.kind = kind;
  f.s.direct = !propose;
  (window as unknown as { importFixtureRpc: typeof f.rpc }).importFixtureRpc = f.rpc;
  await f.boot();
  const store = await openFamilyImportStore(f.repo, importTrip),
    jobs = await store.list();
  if (resume && jobs.length) {
    const snapshot = await store.read(jobs[0].id),
      item = snapshot.items[0];
    reference = { jobId: jobs[0].id, itemId: item.id, revision: item.revision };
  } else reference = (await f.review(kind)).ref;
  draw();
  return reference;
}
function currentItem(snapshot: RetainedFamilyImport) {
  const item = snapshot.items.find((i) => !importItemContinued(snapshot.job, i.id));
  if (!item) throw new Error('No current fixture entry');
  return item;
}
async function fields() {
  const snapshot = await (await openFamilyImportStore(f.repo, importTrip)).read(reference.jobId),
    item = currentItem(snapshot),
    draft = item.nativeDraft as ImportNativeDraft,
    targets = nativeImportConfirmationTargets(draft.payload);
  return {
    fields: importSourceFields(item.original).map((source) => {
      const field = draft.projection.fields.find((f) => f.path === source.path);
      if (!field) throw new Error('Missing source field');
      const inactive = field.targets.some((path) => {
        const t = targets.find((t) => t.path === path);
        return t && !t.active && t.value !== null && t.value !== '';
      });
      return { label: source.label, action: field.targets.length && !inactive ? 'verified' : 'source_only' };
    }),
    issues: draft.projection.issues.length,
  };
}
const bridge = {
  boot,
  fields,
  binding: async () => {
    const snap = await (await openFamilyImportStore(f.repo, importTrip)).read(reference.jobId),
      item = currentItem(snap),
      b = item.save as {
        format: string;
        original: { schemaVersion: number; body: { command: { publication: string; travelers: string[] } } };
      };
    return {
      format: b.format,
      publication: b.original.body.command.publication,
      travelers: b.original.body.command.travelers.length,
      queue_stamp: b.original.schemaVersion,
    };
  },
  sourceFields: async () => {
    const snapshot = await (await openFamilyImportStore(f.repo, importTrip)).read(reference.jobId);
    return importSourceFields(currentItem(snapshot).original).map((x) => x.label);
  },
  historyStats: async () => {
    const snapshot = await (await openFamilyImportStore(f.repo, importTrip)).read(reference.jobId),
      saved = snapshot.items
        .filter((i) => i.save !== undefined)
        .map(
          (i) =>
            (
              i.save as {
                original: {
                  id: string;
                  body: { command: { reservation_id?: string; document?: { reservation_id: string } } };
                };
              }
            ).original
        );
    return {
      entries: snapshot.items.length,
      documents: snapshot.documents.length,
      links: snapshot.job.continuations?.length ?? 0,
      bound: saved.length,
      distinctOperations: new Set(saved.map((s) => s.id)).size === saved.length,
      distinctReservations:
        new Set(saved.map((s) => s.body.command.reservation_id ?? s.body.command.document?.reservation_id)).size ===
        saved.length,
    };
  },
  blockOutcome: (blocked: boolean) => {
    f.s.failOutcome = blocked;
  },
  rejectCurrent: async () => {
    const snapshot = await (await openFamilyImportStore(f.repo, importTrip)).read(reference.jobId),
      item = currentItem(snapshot);
    f.statuses.set((item.save as { original: { id: string } }).original.id, 'rejected');
  },
  stats: () => ({
    saves: f.s.calls.filter((n) => n.startsWith('save_family_')).length,
    contexts: f.s.calls.filter((n) => n.includes('_context') || n === 'get_family_transport_form_workspace_v1').length,
    visible: useTripStore.getState().reservations.length,
  }),
  loseReply: () => {
    f.s.loseSave = true;
  },
  newSignIn: () => {
    f.s.sid = crypto.randomUUID();
    sessionStorage.setItem('import-fixture-session', f.s.sid);
    invalidateOfflineSession();
    draw();
  },
  end: () => {
    f.s.closed = true;
    invalidateOfflineSession();
  },
  close: async () => {
    root.render(null);
    await f.close();
  },
};
(window as unknown as { importBrowser: typeof bridge }).importBrowser = bridge;
