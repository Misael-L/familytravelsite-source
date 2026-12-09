import { TranslationProvider } from '../../../src/i18n';
/** Isolated actual Costs UI with a synthetic owner and modeled receipt provider. No Auth/RPC qualification. */
import '@fontsource/poppins/400.css';
import '@fontsource/poppins/600.css';
import { createRoot } from 'react-dom/client';
import CostsPanel from '../../../src/components/Budget/CostsPanel';
import { reopenForUser } from '../../../src/db/offlineDb';
import { notifyPrivateSessionEnd } from '../../../src/db/privateSessionEvents';
import { installSourcePolicy, sourceOwner, sourceOwnerName } from '../../../src/db/sourceDatabase';
import '../../../src/index.css';
import {
  FamilyPlannerControllerContext,
  type FamilyPlannerController,
} from '../../../src/integrations/family/plannerControllerContext';
import { FamilyFrontendRepository } from '../../../src/integrations/family/repository';
import MCostsTab from '../../../src/mobile/screens/trip/tabs/MCostsTab';
import { installFilePreviewPort } from '../../../src/repo/filePreview';
import { useSettingsStore } from '../../../src/store/settingsStore';
import { useTripStore } from '../../../src/store/tripStore';
import { costsReadFixture, type CostsReadSample } from '../../helpers/exactCostsRead';
const query = new URLSearchParams(location.search),
  sample = (query.get('sample') ?? 'after_quick') as CostsReadSample,
  surface = query.get('surface') ?? 'desktop',
  selected = costsReadFixture(sample),
  scope = selected.snapshot.scope,
  source = 'http://127.0.0.1:58071';
const owner = sourceOwner({
    format: 'family.native-owner.v1',
    source,
    user_id: scope.user_id,
    person_id: scope.person_id,
    family_id: scope.family_id,
    native_user: 27511,
  }),
  name = await sourceOwnerName(owner);
let live = true;
const binding = { name, owner, current: () => live, writable: () => live, initialize: () => live };
const unbind = installSourcePolicy({ select: async () => binding, read: async () => binding });
await reopenForUser(owner.native_user);
const actor = {
  userId: scope.user_id,
  personId: scope.person_id,
  familyId: scope.family_id,
  user: {
    username: 'Synthetic Costs reader',
    email: 'reader@fixture.invalid',
    avatar_url: null,
    created_at: '2026-01-01',
  },
};
const repo = new FamilyFrontendRepository(
  async () => actor,
  undefined,
  () => ({ ...actor, source })
);
await repo.session();
const raw = structuredClone(selected.snapshot);
if (query.get('dated') === '1' && raw.expenses.entries.length)
  raw.expenses.entries[0].state.expense_date = '2026-01-01';
if (query.get('ledger') === '1' && sample === 'after_quick') {
  raw.expenses.entries[0].state.expense_date = '2026-01-03';
  raw.expenses.entries[1].state.expense_date = '2026-01-01';
  raw.expenses.entries[2].state.expense_date = '2026-01-01';
  raw.expenses.entries[3].state.category = 'flights';
}
const fixture = costsReadFixture(sample, { raw, receipts: selected.model.rows.length > 0 }, await repo.views());
for (const f of fixture.files) {
  f.filename = 'receipt.png';
  f.original_name = 'Dinner receipt.png';
  f.mime_type = 'image/png';
}
// Static one-pixel test image. The provider is modeled and admits no Storage/API access.
const bytes = Uint8Array.from(
  atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jG5kAAAAASUVORK5CYII='),
  (c) => c.charCodeAt(0)
);
let leases = 0;
const stopPreview = installFilePreviewPort({
  dispose: () => {},
  acquire: async () => {
    leases++;
    const url = URL.createObjectURL(new Blob([bytes], { type: 'image/png' }));
    return { url, current: () => live, release: () => URL.revokeObjectURL(url) };
  },
});
useTripStore.setState({
  familyCosts: fixture.publication,
  budgetItems: fixture.model.rows,
  files: fixture.files as never,
  trip: {
    id: fixture.id,
    currency: fixture.snapshot.currency?.currency_code ?? 'USD',
    family_uuid: scope.trip_id,
    family_calendar: { trip_revision: fixture.snapshot.trip_revision },
  } as never,
});
const controller = {
  owner: { repository: repo },
  publication: { trip: scope.trip_id, layer: 'published', ids: fixture.views.ids, session: actor, current: () => live },
} as unknown as FamilyPlannerController;
Object.assign(globalThis, {
  costsReadFixture: {
    end: () => {
      live = false;
      notifyPrivateSessionEnd();
    },
    model: () => ({
      synthetic_owner: true,
      real_services: false,
      receipt_provider_modeled: true,
      receipt_leases: leases,
    }),
  },
});
window.addEventListener(
  'pagehide',
  () => {
    live = false;
    stopPreview();
    unbind();
  },
  { once: true }
);
useSettingsStore.getState().setLanguageTransient(query.get('lang') ?? 'en');
const root = document.getElementById('root');
if (!root) throw Error('Missing root');
root.style.height = '100dvh';
root.style.overflowY = 'auto';
document.body.classList.add('bg-surface', 'text-content');
createRoot(root).render(
  <TranslationProvider>
    <FamilyPlannerControllerContext.Provider value={controller}>
      {surface === 'phone' ? (
        <MCostsTab planner={{ tripId: fixture.id } as never} shell={{} as never} />
      ) : (
        <CostsPanel tripId={fixture.id} />
      )}
    </FamilyPlannerControllerContext.Provider>
  </TranslationProvider>
);
