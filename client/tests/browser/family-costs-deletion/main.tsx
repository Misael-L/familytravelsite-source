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
import { FamilyPlannerTaskRecovery } from '../../../src/integrations/family/FamilyPlannerTaskRecovery';
import {
  FamilyPlannerControllerContext,
  type FamilyPlannerController,
} from '../../../src/integrations/family/plannerControllerContext';
import type { PlannerTaskRecovery } from '../../../src/integrations/family/plannerTaskRecovery';
import { FamilyFrontendRepository } from '../../../src/integrations/family/repository';
import { activateFamilyFrontend } from '../../../src/integrations/family/runtime';
import { useSettingsStore } from '../../../src/store/settingsStore';
import { useTripStore } from '../../../src/store/tripStore';
import { setForcedOffline } from '../../../src/sync/networkMode';
import { costsReadFixture } from '../../helpers/exactCostsRead';
import { expenseDeleteModel } from '../../helpers/expenseDeleteModel';
activateFamilyFrontend();
const params = new URLSearchParams(location.search),
  language = params.get('lang') ?? 'en';
useSettingsStore.getState().setLanguageTransient(language);
const mode = new URLSearchParams(location.search).get('mode') ?? 'direct_list',
  model = expenseDeleteModel({
    proposeOnly: mode === 'propose_table',
    status: mode === 'unknown_details' ? 'unknown' : undefined,
    amount: mode === 'wide' ? 'wide' : mode === 'three' ? 'three' : undefined,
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
  fixture = costsReadFixture('after_quick', { raw: snapshot }, await repo.views());
const controller = {
  owner: {
    repository: repo,
    expenseWorkspace: {
      open: async () => ({
        current: model.current,
        close: model.close,
        fx: { deletion: model.workspace.deletion, deleteForm: () => model.draft() },
      }),
    },
  },
  publication: { trip: scope.trip_id, layer: 'published', ids: fixture.views.ids, session: actor, current: () => live },
} as unknown as FamilyPlannerController;
useTripStore.setState({
  familyCosts: fixture.publication,
  budgetItems: fixture.model.rows,
  files: [],
  trip: {
    id: fixture.id,
    family_uuid: scope.trip_id,
    currency: 'USD',
    family_calendar: { trip_revision: snapshot.trip_revision },
  } as never,
});
Object.assign(globalThis, {
  deletionFixture: {
    model: model.model,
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
const draftMetrics = {
  checked: 0,
  withdrawn: 0,
  continued: 0,
  prepared: 0,
  reloaded: 0,
  authenticated_requests: 0,
  submitted: 0,
};
let draftVisible = true,
  registered = mode === 'draft_prepare' ? 1 : 0;
setForcedOffline(mode === 'draft_offline');
const recovery = {
  inspect: async () => null,
  export: async () => {},
  expenseUploads: {
    inspect: async () =>
      draftVisible
        ? {
            name: 'Private original ' + 'long'.repeat(70),
            total: '90071992547409.93',
            currency: 'EUR',
            receipts: 1,
            registered,
            conversion: '1 EUR = 1.25000000 USD',
            canWithdraw: mode !== 'draft_readonly',
            check: async () => {
              draftMetrics.checked++;
            },
            withdraw: async () => {
              draftMetrics.withdrawn++;
              draftVisible = false;
            },
            continueUploads: async () => {
              draftMetrics.continued++;
              registered = 1;
            },
            prepareExpense: async () => {
              draftMetrics.prepared++;
              draftVisible = false;
            },
          }
        : null,
  },
} as unknown as PlannerTaskRecovery;
Object.assign(globalThis, {
  draftFixture: {
    model: () => draftMetrics,
    language: (value: string) => useSettingsStore.getState().setLanguageTransient(value),
  },
});
const root = document.getElementById('root');
if (!root) throw Error('Missing root');
document.body.classList.add('bg-surface', 'text-content');
createRoot(root).render(
  <TranslationProvider>
    <FamilyPlannerControllerContext.Provider value={controller}>
      {mode.startsWith('draft_') ? (
        <div className="mx-auto max-w-2xl p-4">
          <FamilyPlannerTaskRecovery
            recovery={recovery}
            problem={{
              current: () => live,
              retry: async () => {
                draftMetrics.reloaded++;
              },
            }}
          />
        </div>
      ) : (
        <FamilyCostsView tripId={fixture.id} />
      )}
    </FamilyPlannerControllerContext.Provider>
  </TranslationProvider>
);
