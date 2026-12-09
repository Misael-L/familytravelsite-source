/** Isolated renderer with a modeled workspace and synthetic source owner. No Auth/RPC/business write qualification. */
import { parseSettlementSnapshot } from '@family/backend/lib/costs/settlementSnapshot';
import '@fontsource/poppins/400.css';
import '@fontsource/poppins/600.css';
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import wire from '../../../../family-backend/tests/settlementBatchesSqlFixture.json';
import { reopenForUser } from '../../../src/db/offlineDb';
import { installSourcePolicy, sourceOwner, sourceOwnerName } from '../../../src/db/sourceDatabase';
import '../../../src/index.css';
import { FamilyEditExpenseForm } from '../../../src/integrations/family/FamilyEditExpenseForm';
import { checkedExpenseEditBaseline } from '../../../src/integrations/family/existingExpenseForm';
import {
  FamilyPlannerControllerContext,
  type FamilyPlannerController,
} from '../../../src/integrations/family/plannerControllerContext';
import { FamilyFrontendRepository } from '../../../src/integrations/family/repository';
import { createSelectedFxExpenseEditSession } from '../../../src/integrations/family/selectedFxExpenseEditSession';
import { useTripStore } from '../../../src/store/tripStore';
const query = new URLSearchParams(location.search),
  sample = query.get('sample') ?? 'after_quick',
  mode = query.get('mode') ?? 'save';
const selected = wire.cohorts[sample as keyof typeof wire.cohorts];
if (!selected) throw Error('Unknown synthetic edit sample');
const snapshot = parseSettlementSnapshot(selected.snapshot),
  scope = snapshot.scope,
  source = 'http://127.0.0.1:58071';
const owner = sourceOwner({
    format: 'family.native-owner.v1',
    source,
    user_id: scope.user_id,
    person_id: scope.person_id,
    family_id: scope.family_id,
    native_user: 27509,
  }),
  name = await sourceOwnerName(owner);
const binding = { name, owner, current: () => true, writable: () => true, initialize: () => true };
const unbind = installSourcePolicy({ select: async () => binding, read: async () => binding });
await reopenForUser(owner.native_user);
window.addEventListener('pagehide', unbind, { once: true });
const actor = {
  userId: scope.user_id,
  personId: scope.person_id,
  familyId: scope.family_id,
  user: {
    username: 'Synthetic renderer',
    email: 'renderer@fixture.invalid',
    avatar_url: null,
    created_at: '2026-01-01',
  },
};
const repo = new FamilyFrontendRepository(
  async () => actor,
  undefined,
  () => ({ source, userId: actor.userId, personId: actor.personId, familyId: actor.familyId })
);
await repo.session();
const views = await repo.views(),
  id = views.ids.register('trip', scope.trip_id);
const entry = sample === 'after_quick' ? snapshot.expenses.entries[1] : snapshot.expenses.entries[0];
if (!entry) throw Error('No synthetic expense');
const baseline = checkedExpenseEditBaseline({ snapshot: snapshot.expenses, expense_id: entry.state.id }),
  people = [
    ...new Set(
      snapshot.expenses.entries.flatMap((e) => [...e.state.shares, ...e.state.payers].map((p) => p.person_id))
    ),
  ].map((id, i) => ({ id, name: 'Traveler ' + (i + 1) }));
useTripStore.setState({ trip: { id, currency: snapshot.currency?.currency_code ?? 'USD' } as never });
const attempts: unknown[] = [];
const model = {
  observe: async () => ({
    payload: {
      money: { scope, expense_id: entry.state.id, state: entry.state },
      fx_state: entry.fx,
      receipts: baseline.receipts,
    },
  }),
  prepare: (_access: unknown, args: unknown) => ({ args }),
  command: async (command: unknown) => {
    attempts.push(command);
    return { status: mode === 'unknown' ? 'unknown' : mode === 'propose' ? 'proposed' : 'committed' };
  },
};
const workspace = {
  current: () => true,
  close: () => {},
  fx: {
    editForm: (b: typeof baseline) =>
      createSelectedFxExpenseEditSession(
        model as never,
        { trip: scope.trip_id, ready: () => {}, check: () => {}, submit: (work) => work() },
        b
      ),
  },
};
const controller = {
  owner: { repository: repo, expenseWorkspace: { open: async () => workspace } },
  publication: { trip: scope.trip_id, layer: 'published', ids: views.ids },
} as unknown as FamilyPlannerController;
const inputs: unknown[] = [];
const original = workspace.fx.editForm;
workspace.fx.editForm = (b) => {
  const session = original(b);
  return {
    ...session,
    submit: (input) => {
      inputs.push(input);
      return session.submit(input);
    },
  };
};
Object.assign(globalThis, {
  costsEditFixture: {
    model: () => ({
      attempts,
      inputs,
      mode,
      source_owner_synthetic: true,
      workspace_modeled: true,
      real_services: false,
    }),
  },
});
function Harness() {
  const [done, setDone] = useState('');
  return done ? (
    <p role="status">{done === 'proposed' ? 'Proposal saved' : 'Changes saved'}</p>
  ) : (
    <FamilyEditExpenseForm
      tripId={id}
      baseline={baseline}
      people={people}
      currencies={[
        { code: 'USD', minorUnit: 2 },
        { code: 'EUR', minorUnit: 2 },
        { code: 'KWD', minorUnit: 3 },
      ]}
      target={{ code: 'USD', minorUnit: 2 }}
      receipts={[]}
      allowed={mode === 'propose' ? ['propose'] : ['direct', 'propose']}
      onClose={() => setDone('closed')}
      onSaved={setDone}
    />
  );
}
const root = document.getElementById('root');
if (!root) throw Error('Missing root');
document.body.classList.add('bg-surface', 'text-content');
createRoot(root).render(
  <FamilyPlannerControllerContext.Provider value={controller}>
    <Harness />
  </FamilyPlannerControllerContext.Provider>
);
