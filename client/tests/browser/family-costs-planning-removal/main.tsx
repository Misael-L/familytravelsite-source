/** Actual Costs/list/table/detail/removal entry. Synthetic owner, modeled workspace/status results, no business writes. */
import { parseSettlementSnapshot } from '@family/backend/lib/costs/settlementSnapshot';
import '@fontsource/poppins/400.css';
import '@fontsource/poppins/600.css';
import { createRoot } from 'react-dom/client';
import base from '../../../../family-backend/tests/settlementBatchesSqlFixture.json';
import { FamilyCostsView } from '../../../src/components/Budget/FamilyCostsView';
import { reopenForUser } from '../../../src/db/offlineDb';
import { notifyPrivateSessionEnd } from '../../../src/db/privateSessionEvents';
import { installSourcePolicy, sourceOwner, sourceOwnerName } from '../../../src/db/sourceDatabase';
import { TranslationProvider } from '../../../src/i18n';
import '../../../src/index.css';
import {
  FamilyPlannerControllerContext,
  type FamilyPlannerController,
} from '../../../src/integrations/family/plannerControllerContext';
import { FamilyFrontendRepository } from '../../../src/integrations/family/repository';
import { activateFamilyFrontend } from '../../../src/integrations/family/runtime';
import { useSettingsStore } from '../../../src/store/settingsStore';
import { useTripStore } from '../../../src/store/tripStore';
import { costsReadFixture } from '../../helpers/exactCostsRead';
import { planningRemovalUiModel } from '../../helpers/planningRemovalUi';
activateFamilyFrontend();
const params = new URLSearchParams(location.search),
  language = params.get('lang') ?? 'en';
useSettingsStore.getState().setLanguageTransient(language);
const mode = new URLSearchParams(location.search).get('mode') ?? 'direct_list',
  model = planningRemovalUiModel({
    proposeOnly: mode === 'propose_table',
    unknown: mode === 'unknown_details',
    author: mode === 'withdraw',
  }),
  scope = model.baseline.snapshot.scope,
  source = 'http://127.0.0.1:58071';
let live = true;
const owner = sourceOwner({
    format: 'family.native-owner.v1',
    source,
    user_id: scope.user_id,
    person_id: scope.person_id,
    family_id: scope.family_id,
    native_user: 27516,
  }),
  name = await sourceOwnerName(owner),
  binding = { name, owner, current: () => live, writable: () => live, initialize: () => live };
const unbind = installSourcePolicy({ select: async () => binding, read: async () => binding });
await reopenForUser(owner.native_user);
const actor = {
    userId: scope.user_id,
    personId: scope.person_id,
    familyId: scope.family_id,
    user: {
      username: 'Synthetic removal renderer',
      email: 'renderer@fixture.invalid',
      avatar_url: null,
      created_at: '2026-01-01',
    },
  },
  repo = new FamilyFrontendRepository(
    async () => actor,
    undefined,
    () => ({ ...actor, source })
  );
await repo.session();
const snapshot = parseSettlementSnapshot({
    ...base.cohorts.after_quick.snapshot,
    scope,
    trip_revision: model.baseline.snapshot.trip_revision,
    currency: { currency_code: 'USD', minor_unit: 2 },
    expenses: model.baseline.snapshot,
    payments: [],
    payment_count: 0,
  }),
  views = await repo.views(),
  trip = views.ids.register('trip', scope.trip_id),
  files = snapshot.expenses.receipts.map((r) => {
    const id = views.ids.register('file', r.file_id);
    return {
      id,
      trip_id: trip,
      filename: 'receipt.pdf',
      original_name: 'Original receipt.pdf',
      url: `/api/family/files/${id}/open`,
    };
  }),
  fixture = costsReadFixture('after_quick', { raw: snapshot, files }, views);
const controller = {
  owner: {
    repository: repo,
    expenseWorkspace: {
      open: async () => ({
        current: model.current,
        close: model.close,
        planningRemoval: { ...model.port, deleteForm: () => model.draft() },
        fx: {
          reviews: { list: async () => ({ payload: { proposals: [] } }) },
          deletionReviews: { list: async () => ({ payload: { proposals: [] } }) },
        },
      }),
    },
  },
  publication: { trip: scope.trip_id, layer: 'published', ids: fixture.views.ids, session: actor, current: () => live },
} as unknown as FamilyPlannerController;
useTripStore.setState({
  familyCosts: fixture.publication,
  budgetItems: fixture.model.rows,
  files: fixture.files.map((file) => ({
    ...file,
    created_at: '2026-12-01T00:00:00.000Z',
    mime_type: file.mime_type ?? 'application/pdf',
    file_size: file.file_size ?? 12,
  })),
  trip: {
    id: fixture.id,
    family_uuid: scope.trip_id,
    currency: 'USD',
    family_calendar: { trip_revision: snapshot.trip_revision },
  } as never,
});
Object.assign(globalThis, {
  deletionFixture: {
    model: () => ({
      attempts: model.attempts,
      reviews: model.reviews,
      observations: model.observations,
      real_services: false,
      durable_business_writes: false,
    }),
    end: () => {
      live = false;
      model.close();
      notifyPrivateSessionEnd();
    },
  },
});
window.addEventListener(
  'pagehide',
  () => {
    live = false;
    model.close();
    unbind();
  },
  { once: true }
);
const root = document.getElementById('root');
if (!root) throw Error('Missing fixture root');
createRoot(root).render(
  <TranslationProvider>
    <FamilyPlannerControllerContext.Provider value={controller}>
      <FamilyCostsView tripId={fixture.id} />
    </FamilyPlannerControllerContext.Provider>
  </TranslationProvider>
);
