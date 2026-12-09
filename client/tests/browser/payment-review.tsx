// Real renderer, source-owned IndexedDB and strict domain parsers; synthetic
// financial cohorts and modeled host ports. No Auth/RPC/durable acceptance.
import '@fontsource/poppins/400.css';
import '@fontsource/poppins/600.css';
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { detachOfflineDatabase, reopenAnonymous, reopenForUser } from '../../src/db/offlineDb';
import { notifyPrivateSessionEnd } from '../../src/db/privateSessionEvents';
import { installSourcePolicy, sourceOwnerName } from '../../src/db/sourceDatabase';
import { TranslationProvider } from '../../src/i18n';
import '../../src/index.css';
import { FamilyPaymentProposalEntry } from '../../src/integrations/family/FamilyPaymentProposalEntry';
import {
  FamilyPlannerControllerContext,
  type FamilyPlannerController,
} from '../../src/integrations/family/plannerControllerContext';
import { FamilyFrontendRepository } from '../../src/integrations/family/repository';
import { activateFamilyFrontend } from '../../src/integrations/family/runtime';
import { useSettingsStore } from '../../src/store/settingsStore';
import { useTripStore } from '../../src/store/tripStore';
import { setAuthed } from '../../src/sync/authGate';
import { costsReadFixture } from '../helpers/exactCostsRead';
import { paymentProposalModel } from '../helpers/paymentProposalModel';
activateFamilyFrontend();
const query = new URLSearchParams(location.search),
  kind = query.get('kind') === 'settlement' ? 'settlement' : 'payment',
  mode = query.get('mode') ?? 'approve';
const status = mode === 'unknown' || mode === 'cancelled' || mode === 'superseded' ? mode : 'committed';
const m = paymentProposalModel(kind, { author: mode === 'withdraw', status, fail: mode === 'fail' }),
  scope = m.scope,
  source = 'http://127.0.0.1:58071';
let live = true,
  opens = 0,
  closes = 0,
  commands = 0,
  release = () => {},
  pause = () => {};
const pending = new Promise<void>((r) => {
  release = r;
});
const submit = m.port.submit;
m.port.submit = async (original) => {
  commands++;
  if (mode === 'pause' || mode === 'language') await pending;
  return submit(original);
};
const owner = {
  format: 'family.native-owner.v1' as const,
  source,
  native_user: 299612,
  user_id: scope.user_id,
  person_id: scope.person_id,
  family_id: scope.family_id,
};
await reopenAnonymous();
const name = await sourceOwnerName(owner),
  binding = { name, owner, current: () => live, writable: () => live, initialize: () => live };
installSourcePolicy({ select: async () => binding, read: async () => binding });
detachOfflineDatabase();
setAuthed(true);
await reopenForUser(owner.native_user);
const actor = {
  userId: scope.user_id,
  personId: scope.person_id,
  familyId: scope.family_id,
  user: { username: 'Fixture', email: 'fixture@example.invalid', avatar_url: null, created_at: '2026-01-01' },
};
const repo = new FamilyFrontendRepository(
  async () => actor,
  undefined,
  () => ({ ...actor, source })
);
await repo.session();
const views = await repo.views(),
  financial = costsReadFixture('after_quick', { raw: m.snapshot }, views);
useTripStore.setState({
  familyCosts: financial.publication,
  budgetItems: financial.model.rows,
  files: [],
  trip: {
    id: financial.id,
    family_uuid: scope.trip_id,
    currency: 'USD',
    family_calendar: { trip_revision: m.snapshot.trip_revision },
  } as never,
});
useSettingsStore.getState().setLanguageTransient(query.get('lang') ?? 'en');
const ownerPort = {
  repository: repo,
  paymentWorkspace: {
    open: async () => {
      opens++;
      return {
        current: () => live,
        close: () => {
          closes++;
        },
        reviews: () => m.session(),
      };
    },
  },
};
Object.assign(window, {
  __paymentReview: {
    release: () => release(),
    pause: () => pause(),
    language: (language: string) => useSettingsStore.getState().setLanguageTransient(language),
    expire: () => {
      live = false;
      notifyPrivateSessionEnd();
    },
    metrics: () => ({ opens, closes, commands, attempts: m.model().attempts.length, reads: m.model().reads }),
  },
});
function App() {
  const [open, setOpen] = useState(false),
    [paused, setPaused] = useState(false);
  pause = () => setPaused(true);
  const publication = paused
    ? null
    : { trip: scope.trip_id, layer: 'published', ids: views.ids, session: actor, current: () => live };
  const controller = { owner: ownerPort, publication } as unknown as FamilyPlannerController;
  return (
    <TranslationProvider>
      <FamilyPlannerControllerContext.Provider value={controller}>
        <main className="p-4">
          <button onClick={() => setOpen(true)}>Open fixture</button>
          {open && <FamilyPaymentProposalEntry tripId={financial.id} onClose={() => setOpen(false)} />}
        </main>
      </FamilyPlannerControllerContext.Provider>
    </TranslationProvider>
  );
}
createRoot(document.getElementById('root')!).render(<App />);
