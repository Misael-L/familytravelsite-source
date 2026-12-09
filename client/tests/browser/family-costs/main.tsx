import '@fontsource/poppins/400.css';
import '@fontsource/poppins/600.css';
import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import wire from '../../../../family-backend/tests/settlementBatchesSqlFixture.json';
import CostsPanel from '../../../src/components/Budget/CostsPanel';
import { BookingCostsSection } from '../../../src/components/Planner/BookingCostsSection';
import { planCosts } from '../../../src/components/Planner/planCosts';
import { TranslationProvider } from '../../../src/i18n';
import '../../../src/index.css';
import { FamilyIdentityRegistry } from '../../../src/integrations/family/identity';
import { projectSettlementExpenses } from '../../../src/integrations/family/settlementProjection';
import { prepareFamilyCosts } from '../../../src/integrations/family/settlementPublication';
import { FamilyViews } from '../../../src/integrations/family/views';
import MLinkedCosts from '../../../src/mobile/screens/trip/sheets/MLinkedCosts';
import MCostsTab from '../../../src/mobile/screens/trip/tabs/MCostsTab';
import { useTripStore } from '../../../src/store/tripStore';
import { formatMoneySum } from '../../../src/utils/formatters';
const query = new URLSearchParams(location.search),
  sample = query.get('sample') ?? 'after_quick',
  surface = query.get('surface') ?? 'desktop';
const selected = (wire.cohorts as Record<string, { snapshot: unknown }>)[sample];
if (!selected) throw Error('Unknown synthetic Costs sample');
const raw = structuredClone(selected.snapshot) as typeof wire.cohorts.after_quick.snapshot;
// Synthetic link only: preserve the same source amounts/facts and bind both tested surfaces to it.
const booking = 'f2811c17-e7c7-491d-b185-a3f64ea921d9';
for (const entry of raw.expenses.entries) entry.state.reservation_id = booking;
const views = new FamilyViews(new FamilyIdentityRegistry(raw.scope.family_id)),
  publication = prepareFamilyCosts(raw, views, []),
  id = views.ids.register('trip', raw.scope.trip_id),
  linkedId = views.ids.register('reservation', booking),
  rows = projectSettlementExpenses(publication.snapshot.expenses, views, []),
  currency = publication.snapshot.currency?.currency_code ?? 'USD',
  totals = planCosts({
    days: [],
    assignments: {},
    reservations: [],
    budgetItems: rows,
    costsEnabled: true,
    tripCurrency: currency,
  });
useTripStore.setState({
  familyCosts: publication,
  budgetItems: rows,
  trip: {
    id,
    currency,
    family_uuid: raw.scope.trip_id,
    family_calendar: { trip_revision: raw.trip_revision },
  } as never,
});
document.body.classList.add('bg-surface', 'text-content');
const frame = document.getElementById('root');
if (!frame) throw Error('Missing renderer frame');
frame.style.height = '100dvh';
frame.style.overflowY = 'auto';
const refuse = () => {
  throw Error('Unexpected unqualified Costs action');
};
createRoot(frame).render(
  createElement(
    TranslationProvider,
    null,
    surface === 'phone'
      ? createElement(MCostsTab, { planner: { tripId: id }, shell: {} } as never)
      : createElement(CostsPanel, { tripId: id }),
    createElement(
      'section',
      { 'aria-label': 'Planner totals', className: 'p-4' },
      formatMoneySum(totals.total, currency, 'en') ?? 'No total'
    ),
    surface === 'phone'
      ? createElement(MLinkedCosts, {
          reservationId: linkedId,
          hintKey: 'reservations.createExpenseHint',
          createDisabled: false,
          onCreate: refuse,
          onEdit: refuse,
        })
      : createElement(BookingCostsSection, {
          reservationId: linkedId,
          onCreate: refuse,
          onEdit: refuse,
          onRemove: refuse,
        })
  )
);
