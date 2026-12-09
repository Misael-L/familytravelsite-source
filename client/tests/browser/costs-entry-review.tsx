// Isolated UI qualification: actual domain parsers and browser source ownership,
// synthetic financial cohorts and modeled host ports. No Auth/RPC admission.
import { parseExpenseFxReviewerOutcome } from '@family/backend/lib/costs/expenseFxReview';
import { createExpenseFxReviewClient } from '@family/backend/lib/costs/expenseFxReviewClient';
import '@fontsource/poppins/400.css';
import '@fontsource/poppins/600.css';
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import recordsWire from '../../../family-backend/tests/expenseFxReviewSqlFixture.json';
import CostsPanel from '../../src/components/Budget/CostsPanel';
import { detachOfflineDatabase, reopenAnonymous, reopenForUser } from '../../src/db/offlineDb';
import { notifyPrivateSessionEnd } from '../../src/db/privateSessionEvents';
import { installSourcePolicy, sourceOwnerName } from '../../src/db/sourceDatabase';
import { TranslationProvider } from '../../src/i18n';
import '../../src/index.css';
import { FamilyFxExpenseReview } from '../../src/integrations/family/FamilyFxExpenseReview';
import {
  FamilyPlannerControllerContext,
  type FamilyPlannerController,
} from '../../src/integrations/family/plannerControllerContext';
import type { PlannerExpenseWorkspace } from '../../src/integrations/family/plannerExpenseWorkspacePort';
import { FamilyFrontendRepository } from '../../src/integrations/family/repository';
import { activateFamilyFrontend } from '../../src/integrations/family/runtime';
import MCostsTab from '../../src/mobile/screens/trip/tabs/MCostsTab';
import { useSettingsStore } from '../../src/store/settingsStore';
import { useTripStore } from '../../src/store/tripStore';
import { setAuthed } from '../../src/sync/authGate';
import { costsReadFixture } from '../helpers/exactCostsRead';
activateFamilyFrontend();
const query = new URLSearchParams(location.search),
  language = query.get('lang') ?? 'en',
  mode = query.get('mode') ?? 'approved',
  parent = mode === 'parent',
  records = recordsWire.records as Record<string, any>,
  label = mode === 'rejected' ? 'rejected' : 'approved',
  selected = costsReadFixture(),
  scope = parent ? selected.snapshot.scope : records['save_' + label + '_detail'].payload.scope,
  source = 'http://127.0.0.1:58071';
let live = true,
  pause: () => void = () => {},
  release: () => void = () => {},
  commands = 0,
  opens = 0,
  closes = 0;
const pending = new Promise<void>((r) => (release = r)),
  owner = {
    format: 'family.native-owner.v1' as const,
    source,
    native_user: 299611,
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
  },
  repo = new FamilyFrontendRepository(
    async () => actor,
    undefined,
    () => ({ ...actor, source })
  );
await repo.session();
const views = await repo.views(),
  trip = views.ids.register('trip', scope.trip_id);
function dialect(deletion: boolean) {
  const prefix = (deletion ? 'delete' : 'save') + '_' + label,
    access = structuredClone(records[prefix + '_detail']),
    client = createExpenseFxReviewClient(
      {
        list: async () => structuredClone(records[prefix + '_list']),
        detail: async () => access,
        review: async () => {
          throw Error('Unexpected direct transport');
        },
        outcome: async () => {
          throw Error('Unexpected direct transport');
        },
      },
      {
        scope: () => access.payload.scope,
        source: () => source,
        surface: 'web',
        assertCurrent: () => {
          if (!live) throw Error('Retired fixture');
        },
      },
      deletion
    );
  return {
    list: () => client.list(scope.trip_id),
    detail: (id: string) => client.detail(scope.trip_id, id),
    prepare: (observed: any, args: any) =>
      client.prepare(observed, { ...args, operation_id: records[prefix + '_review'].operation_id }),
    command: async (original: any) => {
      commands++;
      if (mode === 'lost') throw Error('Opaque backend diagnostic');
      if (mode === 'pause') await pending;
      const outcome = parseExpenseFxReviewerOutcome(records[prefix + '_outcome'], original.command, original.proposal);
      return { status: outcome.status, outcome };
    },
  };
}
const workspace = {
  current: () => live,
  close: () => {
    closes++;
  },
  fx: parent
    ? {
        reviews: { list: async () => ({ payload: { proposals: [] } }) },
        deletionReviews: { list: async () => ({ payload: { proposals: [] } }) },
      }
    : { reviews: dialect(false), deletionReviews: dialect(true) },
} as unknown as PlannerExpenseWorkspace;
const ownerPort = {
  repository: repo,
  expenseWorkspace: {
    open: async () => {
      opens++;
      return workspace;
    },
  },
};
const financial = parent ? costsReadFixture('after_quick', {}, views) : null;
useTripStore.setState(
  parent
    ? {
        familyCosts: financial!.publication,
        budgetItems: financial!.model.rows,
        trip: {
          id: financial!.id,
          currency: financial!.snapshot.currency?.currency_code ?? 'USD',
          family_uuid: scope.trip_id,
          family_calendar: { trip_revision: financial!.snapshot.trip_revision },
        } as never,
      }
    : { trip: { id: trip } as never }
);
useSettingsStore.getState().setLanguageTransient(language);
const author = records['save_' + label + '_detail'].payload.author_person_id,
  people = [{ id: views.ids.register('person', author), username: 'Alex' }];
Object.assign(window, {
  __costsEntryReview: {
    release: () => release(),
    pause: () => pause(),
    expire: () => {
      live = false;
      notifyPrivateSessionEnd();
    },
    metrics: () => ({ opens, commands, closes }),
  },
});
function App() {
  const [paused, setPaused] = useState(false);
  pause = () => setPaused(true);
  const publication = paused
    ? null
    : { trip: scope.trip_id, layer: 'published', ids: views.ids, session: actor, current: () => live };
  const controller = { owner: ownerPort, publication } as unknown as FamilyPlannerController;
  return (
    <TranslationProvider>
      <FamilyPlannerControllerContext.Provider value={controller}>
        {parent ? (
          query.get('surface') === 'phone' ? (
            <MCostsTab planner={{ tripId: financial!.id } as never} shell={{} as never} />
          ) : (
            <CostsPanel tripId={financial!.id} />
          )
        ) : (
          <main className="p-4">
            <FamilyFxExpenseReview tripId={trip} people={people} />
          </main>
        )}
      </FamilyPlannerControllerContext.Provider>
    </TranslationProvider>
  );
}
createRoot(document.getElementById('root')!).render(<App />);
