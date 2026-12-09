/** Actual shared payment form. Synthetic source owner and modeled workspace; no Auth/RPC/journal qualification. */
import { calculateSettlementSnapshot } from '@family/backend/lib/costs/settlementSnapshot';
import '@fontsource/poppins/400.css';
import '@fontsource/poppins/600.css';
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { reopenForUser } from '../../../src/db/offlineDb';
import { notifyPrivateSessionEnd } from '../../../src/db/privateSessionEvents';
import { installSourcePolicy, sourceOwner, sourceOwnerName } from '../../../src/db/sourceDatabase';
import { TranslationProvider, useTranslation } from '../../../src/i18n';
import '../../../src/index.css';
import { ExpenseFormLifetime } from '../../../src/integrations/family/ExpenseFormLifetime';
import { FamilyPaymentForm, type PaymentFormIntent } from '../../../src/integrations/family/FamilyPaymentForm';
import {
  FamilyPlannerControllerContext,
  type FamilyPlannerController,
} from '../../../src/integrations/family/plannerControllerContext';
import { FamilyFrontendRepository } from '../../../src/integrations/family/repository';
import { activateFamilyFrontend } from '../../../src/integrations/family/runtime';
import { useSettingsStore } from '../../../src/store/settingsStore';
import { costsReadFixture } from '../../helpers/exactCostsRead';
import { modeledPaymentWorkspace } from '../../helpers/paymentControlsModel';
activateFamilyFrontend();
const query = new URLSearchParams(location.search);
useSettingsStore.getState().setLanguageTransient(query.get('lang') ?? 'en');
const mode = query.get('mode') ?? 'manual_wide',
  fixture = costsReadFixture(mode === 'all' ? 'funded_and_planned' : 'after_quick'),
  scope = fixture.snapshot.scope,
  source = 'http://127.0.0.1:58071';
let live = true;
const owner = sourceOwner({
    format: 'family.native-owner.v1',
    source,
    user_id: scope.user_id,
    person_id: scope.person_id,
    family_id: scope.family_id,
    native_user: 27514,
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
      username: 'Synthetic payment renderer',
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
await repo.views();
const summary = calculateSettlementSnapshot(fixture.snapshot);
if (summary.status !== 'known') throw Error('Known synthetic summary required');
let release = () => {};
const pending = new Promise<void>((resolve) => {
  release = resolve;
});
const session = modeledPaymentWorkspace(fixture.snapshot, {
    status: mode === 'unknown' ? 'unknown' : undefined,
    proposals: mode === 'propose' || mode === 'proposal_refresh',
    direct: !(mode === 'propose' || mode === 'proposal_refresh'),
    fail: mode === 'submit_failure',
    prepare:
      mode === 'review_failure'
        ? async () => {
            throw Error('Opaque preparation diagnostic');
          }
        : undefined,
    submit: mode === 'pause' ? async () => pending : undefined,
  }),
  prior = fixture.snapshot.payments[0],
  flow = summary.money.flows[0];
const intent: PaymentFormIntent =
  mode === 'undo'
    ? { kind: 'undo', payment: prior.id }
    : mode === 'edit_preserve'
      ? { kind: 'manual', payment: prior.id }
      : mode === 'quick'
        ? { kind: 'settlement', selection: { from_person_id: flow.from_person_id, to_person_id: flow.to_person_id } }
        : mode === 'all' || mode === 'oversized'
          ? { kind: 'settlement', selection: null }
          : { kind: 'manual' };
const controller = {
  owner: { repository: repo },
  publication: { trip: scope.trip_id, layer: 'published', ids: fixture.views.ids, session: actor, current: () => live },
} as unknown as FamilyPlannerController;
Object.assign(globalThis, {
  paymentFixture: {
    release: () => release(),
    language: (lang: string) => useSettingsStore.getState().setLanguageTransient(lang),
    model: () => ({ ...session.model(), synthetic_source_owner: true, actual_Costs_entry: false }),
    end: () => {
      live = false;
      session.close();
      notifyPrivateSessionEnd();
    },
  },
});
window.addEventListener(
  'pagehide',
  () => {
    live = false;
    session.close();
    unbind();
  },
  { once: true }
);
function Harness() {
  const { t } = useTranslation();
  const [done, setDone] = useState('');
  return done ? (
    <p role="status">{done}</p>
  ) : (
    <ExpenseFormLifetime endedMessage={t('costs.paymentForm.ended')}>
      <FamilyPaymentForm
        tripId={fixture.id}
        intent={intent}
        session={session}
        publication={fixture.publication}
        currencies={[
          { code: 'USD', minorUnit: 2 },
          { code: 'EUR', minorUnit: 2 },
          { code: 'KWD', minorUnit: 3 },
        ]}
        onClose={() => setDone('Closed')}
        onSaved={() => {
          if (mode === 'proposal_refresh') throw Error('Opaque refresh diagnostic');
          setDone('Saved fixture');
        }}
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
      <Harness />
    </FamilyPlannerControllerContext.Provider>
  </TranslationProvider>
);
