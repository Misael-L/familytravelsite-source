/** Synthetic frontend fixture. Real React, source-owned IndexedDB and journal;
 * injected Auth/catalogue/remote ports. This does not qualify SQL or hosted use. */
import '@fontsource/poppins/400.css';
import '@fontsource/poppins/500.css';
import '@fontsource/poppins/600.css';
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { ack, coverAck, id } from '../../../../supabase/tests/new_trip_protocol338_corpus.mjs';
import { detachOfflineDatabase, offlineDb, reopenForUser } from '../../../src/db/offlineDb';
import { notifyPrivateSessionEnd } from '../../../src/db/privateSessionEvents';
import { installSourcePolicy, sourceOwnerName } from '../../../src/db/sourceDatabase';
import { TranslationProvider } from '../../../src/i18n';
import '../../../src/index.css';
import { FamilyNewTripDialog } from '../../../src/integrations/family/FamilyNewTripDialog';
import { TranslationProvider as LegacyTranslations } from '../../../src/integrations/family/legacy/i18n';
import { readNewTripSubmissions } from '../../../src/integrations/family/newTripSubmissionJournal';
import { FamilyFrontendRepository } from '../../../src/integrations/family/repository';
import { activateFamilyFrontend } from '../../../src/integrations/family/runtime';
import { useSettingsStore } from '../../../src/store/settingsStore';
import { setAuthed } from '../../../src/sync/authGate';
import { captureWriteSession } from '../../../src/sync/writeSession';
import { importOwner } from '../../helpers/familyImportIdentity';
import { newTripPhoto } from '../../helpers/newTripPhoto';
import { selectionFixture } from '../../helpers/tripCoverSelection';
const owner = { ...importOwner, source: 'http://127.0.0.1:58071' };
const session = () => ({
  userId: owner.user_id,
  familyId: owner.family_id,
  personId: owner.person_id,
  user: {
    username: 'Synthetic planner',
    email: 'fixture@example.invalid',
    avatar_url: null,
    created_at: '2026-12-10T00:00:00Z',
  },
});
const repo = new FamilyFrontendRepository(
  async () => session(),
  undefined,
  () => ({ ...session(), source: owner.source })
);
repo.core = async () => ({}) as never;
const auth = () => ({ user_id: owner.user_id, session_id: localStorage.getItem('new-trip-sid') ?? id(1) });
const scope = () => ({
  version: 1 as const,
  layer: 'proposal' as const,
  family_id: owner.family_id,
  user_id: owner.user_id,
  person_id: owner.person_id,
  session_id: auth().session_id,
});
const count = (key: string) => Number(localStorage.getItem('new-trip-' + key) ?? 0);
const inc = (key: string) => localStorage.setItem('new-trip-' + key, String(count(key) + 1));
const ledger = () =>
  JSON.parse(localStorage.getItem('new-trip-ledger') ?? '{}') as Record<string, ReturnType<typeof ack>>;
const fixture = {
  ready: false,
  auth,
  port: () => ({
    context: async () => ({ scope: scope() }),
    create: async (c: Parameters<typeof ack>[0]) => {
      inc('creates');
      const l = ledger();
      l[c.operation_id] = ack(c);
      localStorage.setItem('new-trip-ledger', JSON.stringify(l));
      if (localStorage.getItem('new-trip-mode') === 'lost') throw Error('Synthetic lost creation reply');
      return l[c.operation_id];
    },
    outcome: async (c: Parameters<typeof ack>[0], cancel: boolean) => {
      inc('inspects');
      const a = ledger()[c.operation_id];
      return {
        format: 'family.new-trip-outcome.v1',
        operation_id: c.operation_id,
        current_scope: scope(),
        status: a ? 'committed' : cancel ? 'cancelled' : 'unknown',
        acknowledgement:
          a ??
          (cancel
            ? { ...ack(c), status: 'cancelled', trip_id: null, proposal_id: null, revision_after: null, calendar: null }
            : null),
        cover_outcome: a && c.cover.kind === 'upload' ? { status: 'pending', acknowledgement: null } : null,
      };
    },
    upload: async (c: Parameters<typeof coverAck>[0]) => {
      inc('uploads');
      return coverAck(c);
    },
    coverOutcome: async (c: Parameters<typeof coverAck>[0], parent: { trip_id: string }, cancel: boolean) => ({
      format: 'family.new-trip-cover-outcome.v2',
      operation_id: c.operation_id,
      trip_id: parent.trip_id,
      current_scope: scope(),
      status: cancel ? 'cancelled' : 'pending',
      acknowledgement: cancel ? { ...coverAck(c), status: 'cancelled', file_id: null, revision_after: null } : null,
    }),
  }),
  select: async (s: ReturnType<typeof scope>, draft: string) => {
    inc('selections');
    return newTripPhoto(s, draft);
  },
  search: async () => [
    {
      id: 'SyntheticPhoto1',
      url: selectionFixture().image_url,
      thumb: selectionFixture().thumb_url,
      photographer: 'Synthetic Créatrice 東京',
      description: 'Synthetic destination',
    },
  ],
  mode: (v: string) => localStorage.setItem('new-trip-mode', v),
  newSignIn: () => localStorage.setItem('new-trip-sid', id(70)),
  expire: () => notifyPrivateSessionEnd(),
  model: async () => ({
    drafts: await offlineDb.familyNewTripDrafts.toArray(),
    revisions: await offlineDb.familyNewTripDraftRevisions.toArray(),
    images: await offlineDb.familyNewTripDraftImages.count(),
    originals: await readNewTripSubmissions(captureWriteSession()),
    creates: count('creates'),
    uploads: count('uploads'),
    inspects: count('inspects'),
    selections: count('selections'),
  }),
};
Object.assign(window, { newTripBrowser: fixture });
export function Shell() {
  const [open, setOpen] = useState(true),
    [trip, setTrip] = useState('');
  return (
    <MemoryRouter>
      <main className="p-4">
        <h1>Local New Trip qualification</h1>
        <button onClick={() => setOpen(true)}>Reopen New Trip</button>
        {trip && <p role="status">Trip created</p>}
        {open && (
          <FamilyNewTripDialog
            repo={repo}
            onClose={() => setOpen(false)}
            onSubmitted={(id) => {
              setTrip(id);
              setOpen(false);
            }}
          />
        )}
      </main>
    </MemoryRouter>
  );
}
activateFamilyFrontend();
const name = await sourceOwnerName(owner);
installSourcePolicy({
  select: async () => ({ name, owner, current: () => true, writable: () => true, initialize: () => true }),
  read: async () => ({ name, owner, current: () => true, writable: () => true, initialize: () => true }),
});
detachOfflineDatabase();
setAuthed(true);
await reopenForUser(owner.native_user);
await repo.session();
useSettingsStore.setState((s) => ({ settings: { ...s.settings, language: 'en', default_currency: 'EUR' } }));
const host = document.getElementById('root');
if (!host) throw Error('Synthetic fixture root missing');
createRoot(host).render(
  <TranslationProvider>
    <LegacyTranslations>
      <Shell />
    </LegacyTranslations>
  </TranslationProvider>
);
fixture.ready = true;
