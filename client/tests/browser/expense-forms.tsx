// Real renderer, owned browser DB and strict input parsers; all business host
// workspaces/results below are modeled. No Auth/RPC or durable-write admission.
import type { ExactExpenseDesired } from '@family/backend/lib/costs/expenseContract';
import '@fontsource/poppins/400.css';
import '@fontsource/poppins/600.css';
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { detachOfflineDatabase, reopenAnonymous, reopenForUser } from '../../src/db/offlineDb';
import { notifyPrivateSessionEnd } from '../../src/db/privateSessionEvents';
import { installSourcePolicy, sourceOwnerName } from '../../src/db/sourceDatabase';
import { TranslationProvider } from '../../src/i18n';
import '../../src/index.css';
import { checkedExpenseEditBaseline } from '../../src/integrations/family/existingExpenseForm';
import { FamilyEditExpenseForm } from '../../src/integrations/family/FamilyEditExpenseForm';
import { FamilyFxExpenseForm } from '../../src/integrations/family/FamilyFxExpenseForm';
import { FamilyNewExpenseForm } from '../../src/integrations/family/FamilyNewExpenseForm';
import {
  FamilyPlannerControllerContext,
  type FamilyPlannerController,
} from '../../src/integrations/family/plannerControllerContext';
import type { PlannerExpenseWorkspace } from '../../src/integrations/family/plannerExpenseWorkspacePort';
import { FamilyFrontendRepository } from '../../src/integrations/family/repository';
import { activateFamilyFrontend } from '../../src/integrations/family/runtime';
import type { SelectedFxExpenseFormInput } from '../../src/integrations/family/selectedFxExpenseFormSession';
import { useSettingsStore } from '../../src/store/settingsStore';
import { useTripStore } from '../../src/store/tripStore';
import { setAuthed } from '../../src/sync/authGate';
import { costsReadFixture } from '../helpers/exactCostsRead';
activateFamilyFrontend();
const query = new URLSearchParams(location.search),
  kind = query.get('kind') ?? 'fx',
  mode = query.get('mode') ?? 'save',
  raw = costsReadFixture('after_quick'),
  scope = raw.snapshot.scope,
  source = 'http://127.0.0.1:58071';
let live = true,
  opens = 0,
  commands = 0,
  callbacks = 0,
  closes = 0,
  release = () => {},
  pause = () => {};
const captured: SelectedFxExpenseFormInput[] = [];
const pending = new Promise<void>((resolve) => {
  release = resolve;
});
const owner = {
  format: 'family.native-owner.v1' as const,
  source,
  native_user: 299614,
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
  active = costsReadFixture('after_quick', {}, views),
  trip = active.id;
const people = [...new Set([...active.publication.roster, ...active.publication.people].map((p) => p.person_id))].map(
  (id, i) => ({ id, name: ['Alex', 'ليلى', 'Riley'][i] ?? 'Traveler' })
);
const baseline = checkedExpenseEditBaseline({
  snapshot: active.snapshot.expenses,
  expense_id: active.snapshot.expenses.entries[1].state.id,
});
const desired: ExactExpenseDesired = {
  format: 'family.expense-aggregate.v1',
  name: 'Meal',
  category: 'food',
  currency_code: kind === 'plain' ? 'USD' : 'EUR',
  total: kind === 'plain' ? '90071992547409.93' : '10.01',
  expense_date: '2026-02-03',
  note: 'Synthetic note',
  reservation_id: null,
  exchange_rate: kind === 'plain' ? '1' : '1.25',
  split_mode: 'unallocated',
  shares: [],
  payers: [],
  items: [],
};
const submit = async (input: SelectedFxExpenseFormInput) => {
  commands++;
  captured.push(input);
  if (mode === 'pause' || mode === 'private') await pending;
  if (mode === 'fail') throw Error('Opaque save diagnostic');
  return { status: mode === 'unknown' ? 'unknown' : input.publication === 'propose' ? 'proposed' : 'committed' };
};
const port = {
  repository: repo,
  expenseWorkspace: {
    open: async () => {
      opens++;
      let closed = false;
      return {
        current: () => live && !closed,
        close: () => {
          if (!closed) closes++;
          closed = true;
        },
        bundles: { newForm: () => ({ submit }) },
        fx: { newForm: () => ({ submit }), editForm: () => ({ submit }) },
      } as unknown as PlannerExpenseWorkspace;
    },
  },
};
useTripStore.setState({ trip: { id: trip, currency: 'USD' } as never, files: [], familyCosts: active.publication });
useSettingsStore.getState().setLanguageTransient(query.get('lang') ?? 'en');
Object.assign(window, {
  __expenseForms: {
    release: () => release(),
    pause: () => pause(),
    language: (lang: string) => useSettingsStore.getState().setLanguageTransient(lang),
    expire: () => {
      live = false;
      notifyPrivateSessionEnd();
    },
    metrics: async () => ({
      opens,
      commands,
      callbacks,
      closes,
      inputs: await Promise.all(
        captured.map(async (input) => ({
          desired: input.desired,
          selection: input.selection,
          publication: input.publication,
          file_ids: input.file_ids,
          files: await Promise.all(input.files.map(async (file) => ({ name: file.name, text: await file.text() }))),
        }))
      ),
    }),
  },
});
function App() {
  const [done, setDone] = useState(false),
    [paused, setPaused] = useState(false);
  pause = () => setPaused(true);
  const publication = paused
    ? null
    : { trip: scope.trip_id, layer: 'published', ids: views.ids, session: actor, current: () => live };
  const controller = { owner: port, publication } as unknown as FamilyPlannerController;
  const saved = () => {
    callbacks++;
    if (mode === 'refresh') throw Error('Opaque refresh diagnostic');
    setDone(true);
  };
  const common = {
    tripId: trip,
    people,
    currencies: [
      { code: 'USD', minorUnit: 2 },
      { code: 'EUR', minorUnit: 2 },
      { code: 'JPY', minorUnit: 0 },
    ],
    onClose: () => setDone(true),
    onSaved: saved,
  };
  const form =
    kind === 'edit' ? (
      <FamilyEditExpenseForm
        {...common}
        baseline={baseline}
        target={{ code: 'USD', minorUnit: 2 }}
        receipts={[]}
        allowed={['direct', 'propose']}
      />
    ) : kind === 'plain' ? (
      <FamilyNewExpenseForm {...common} initial={desired} />
    ) : (
      <FamilyFxExpenseForm {...common} initial={desired} targetCurrency={{ code: 'USD', minorUnit: 2 }} />
    );
  return (
    <TranslationProvider>
      <FamilyPlannerControllerContext.Provider value={controller}>
        {done ? <p>Saved fixture</p> : form}
      </FamilyPlannerControllerContext.Provider>
    </TranslationProvider>
  );
}
createRoot(document.getElementById('root')!).render(<App />);
