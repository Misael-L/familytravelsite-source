/** Actual Costs proposal review entry/shared composer; modeled workspace/status results and a synthetic source owner. */
import '@fontsource/poppins/400.css';
import '@fontsource/poppins/600.css';
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { FamilyCostsView } from '../../../src/components/Budget/FamilyCostsView';
import { reopenForUser } from '../../../src/db/offlineDb';
import { notifyPrivateSessionEnd } from '../../../src/db/privateSessionEvents';
import { installSourcePolicy, sourceOwner, sourceOwnerName } from '../../../src/db/sourceDatabase';
import { TranslationProvider } from '../../../src/i18n';
import '../../../src/index.css';
import { ExpenseFormLifetime } from '../../../src/integrations/family/ExpenseFormLifetime';
import { FamilyPaymentForm } from '../../../src/integrations/family/FamilyPaymentForm';
import {
  FamilyPlannerControllerContext,
  type FamilyPlannerController,
} from '../../../src/integrations/family/plannerControllerContext';
import { FamilyFrontendRepository } from '../../../src/integrations/family/repository';
import { prepareFamilyCosts } from '../../../src/integrations/family/settlementPublication';
import { useTripStore } from '../../../src/store/tripStore';
import { costsReadFixture } from '../../helpers/exactCostsRead';
import { modeledPaymentWorkspace } from '../../helpers/paymentControlsModel';
import { paymentProposalModel } from '../../helpers/paymentProposalModel';
const mode = new URLSearchParams(location.search).get('mode') ?? 'payment_approve',
  authoring = mode.startsWith('propose_'),
  model = paymentProposalModel(mode.startsWith('settlement_') || mode === 'propose_all' ? 'settlement' : 'payment', {
    author: mode.endsWith('withdraw') || authoring,
    status: mode === 'unknown' ? 'unknown' : undefined,
  }),
  scope = model.scope,
  source = 'http://127.0.0.1:58071';
let live = true;
const owner = sourceOwner({
    format: 'family.native-owner.v1',
    source,
    user_id: scope.user_id,
    person_id: scope.person_id,
    family_id: scope.family_id,
    native_user: 27519,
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
      username: 'Synthetic proposal renderer',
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
const fixture = costsReadFixture('after_quick', { raw: model.snapshot }, await repo.views()),
  p = model.selection.proposal,
  people = new Set([scope.person_id, p.author_person_id, ...fixture.publication.roster.map((r) => r.person_id)]);
if (model.selection.kind === 'payment') {
  const d = model.selection.proposal.original_business.desired;
  if (d) {
    people.add(d.from_person_id);
    people.add(d.to_person_id);
  }
} else
  for (const t of model.selection.proposal.original_business.transfers) {
    people.add(t.from_person_id);
    people.add(t.to_person_id);
  }
const members = [...people].map((person, i) => ({
    id: fixture.views.ids.register('person', person),
    username: 'Traveler ' + (i + 1),
  })),
  publication = prepareFamilyCosts(model.snapshot, fixture.views, members),
  composer = modeledPaymentWorkspace(model.snapshot, { proposals: true, direct: false }),
  controller = {
    owner: {
      repository: repo,
      paymentWorkspace: {
        open: async () => ({ current: model.current, close: model.close, reviews: () => model.session() }),
      },
    },
    publication: {
      trip: scope.trip_id,
      layer: 'published',
      ids: fixture.views.ids,
      session: actor,
      current: () => live,
    },
  } as unknown as FamilyPlannerController;
useTripStore.setState({
  familyCosts: publication,
  budgetItems: fixture.model.rows,
  files: [],
  trip: {
    id: fixture.id,
    family_uuid: scope.trip_id,
    currency: 'USD',
    family_calendar: { trip_revision: model.snapshot.trip_revision },
  } as never,
});
Object.assign(globalThis, {
  governanceFixture: {
    model: () => ({
      ...(authoring ? composer.model() : model.model()),
      actual_Costs_entry: !authoring,
      synthetic_source_owner: true,
    }),
    end: () => {
      live = false;
      model.close();
      composer.close();
      notifyPrivateSessionEnd();
    },
  },
});
window.addEventListener(
  'pagehide',
  () => {
    live = false;
    model.close();
    composer.close();
    unbind();
  },
  { once: true }
);
function Composer() {
  const [done, setDone] = useState(false);
  return done ? (
    <p role="status">Proposal submitted</p>
  ) : (
    <ExpenseFormLifetime>
      <FamilyPaymentForm
        tripId={fixture.id}
        intent={mode === 'propose_all' ? { kind: 'settlement', selection: null } : { kind: 'manual' }}
        session={composer}
        publication={publication}
        currencies={[
          { code: 'USD', minorUnit: 2 },
          { code: 'EUR', minorUnit: 2 },
          { code: 'KWD', minorUnit: 3 },
        ]}
        onClose={() => setDone(true)}
        onSaved={() => setDone(true)}
      />
    </ExpenseFormLifetime>
  );
}
const root = document.getElementById('root');
if (!root) throw Error('Missing root');
document.body.classList.add('bg-surface', 'text-content');
createRoot(root).render(
  <TranslationProvider>
    <FamilyPlannerControllerContext.Provider value={controller}>
      {authoring ? <Composer /> : <FamilyCostsView tripId={fixture.id} />}
    </FamilyPlannerControllerContext.Provider>
  </TranslationProvider>
);
