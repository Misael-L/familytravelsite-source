import { minorToDecimal } from '@family/backend/lib/costs/exactMoney';
import { calculateSettlementSnapshot } from '@family/backend/lib/costs/settlementSnapshot';
import { createElement } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import wire from '../../../../family-backend/tests/settlementBatchesSqlFixture.json';
import { cleanup, render, screen, waitFor, within } from '../../../tests/helpers/render';
import { resetAllStores } from '../../../tests/helpers/store';
import { FamilyIdentityRegistry } from '../../integrations/family/identity';
import { prepareFamilyCosts } from '../../integrations/family/settlementPublication';
import { FamilyViews } from '../../integrations/family/views';
import MCostsTab from '../../mobile/screens/trip/tabs/MCostsTab';
import { useSettingsStore } from '../../store/settingsStore';
import { useTripStore } from '../../store/tripStore';
import CostsPanel from './CostsPanel';
import { FamilyCostsView } from './FamilyCostsView';
vi.mock('./useCostsLedger', () => ({
  useCostsLedger: () => {
    throw Error('Legacy settlement/rate reader invoked');
  },
}));
function select(key: string) {
  const snapshot: any = structuredClone((wire.cohorts as any)[key].snapshot),
    views = new FamilyViews(new FamilyIdentityRegistry(snapshot.scope.family_id)),
    native = views.ids.register('trip', snapshot.scope.trip_id);
  const publication = prepareFamilyCosts(snapshot, views, []);
  useTripStore.setState({
    familyCosts: publication,
    trip: {
      id: native,
      family_uuid: snapshot.scope.trip_id,
      family_calendar: { trip_revision: snapshot.trip_revision },
    } as never,
  });
  return { snapshot, native, publication };
}
beforeEach(() => resetAllStores());
afterEach(() => cleanup());
it.each(Object.keys(wire.cohorts))('renders the exact %s source and honest balance availability', (key) => {
  const { snapshot, native } = select(key);
  render(createElement(FamilyCostsView, { tripId: native }));
  const summary = calculateSettlementSnapshot(snapshot);
  if (summary.status === 'known')
    expect(
      screen.getAllByText(
        `${minorToDecimal(summary.money.funded_minor, summary.currency!.minor_unit)} ${summary.currency!.currency_code}`
      ).length
    ).toBeGreaterThan(0);
  else {
    expect(screen.getByRole('status').textContent).toContain('Balances are unavailable');
    expect(screen.queryByText('No payments are needed.')).toBeNull();
  }
  for (const e of snapshot.expenses.entries)
    expect(
      screen.getAllByText(
        `${minorToDecimal(e.state.total_minor, e.state.currency_minor_unit)} ${e.state.currency_code}`
      ).length
    ).toBeGreaterThan(0);
  expect(screen.queryByRole('button')).toBeNull();
  expect(document.body.textContent).not.toContain(snapshot.scope.user_id);
  expect(document.body.textContent).not.toContain(snapshot.scope.session_id);
});
it.each(['desktop', 'phone'] as const)(
  'the actual %s Costs entry uses the published cohort without legacy reads',
  (surface) => {
    const { native } = select('after_quick');
    render(
      surface === 'desktop'
        ? createElement(CostsPanel, { tripId: native })
        : createElement(MCostsTab, { planner: { tripId: native }, shell: {} } as never)
    );
    expect(screen.getByRole('region', { name: 'Trip Costs' })).toBeTruthy();
    expect(screen.getByText('Read only')).toBeTruthy();
  }
);
it('historical and unnamed People keep their balances and saved payments', () => {
  const { native, publication } = select('after_quick');
  render(createElement(FamilyCostsView, { tripId: native }));
  expect(screen.getByText('Some traveler names are unavailable. Their saved amounts are still included.')).toBeTruthy();
  for (const p of publication.people) expect(document.body.textContent).toContain(p.name);
  expect(screen.getByRole('region', { name: 'Payments' }).textContent).not.toContain('No payments saved.');
});
it.each(['trip', 'revision', 'missing'] as const)(
  'refuses stale %s display rather than a legacy or empty-balance fallback',
  (kind) => {
    const { native } = select('after_quick');
    if (kind === 'missing') useTripStore.setState({ familyCosts: null });
    else
      useTripStore.setState({
        trip: {
          ...useTripStore.getState().trip,
          ...(kind === 'trip' ? { id: native - 999 } : { family_calendar: { trip_revision: 0 } }),
        } as never,
      });
    render(createElement(FamilyCostsView, { tripId: native }));
    expect(screen.getByRole('alert').textContent).toContain('Reload this trip');
    expect(screen.queryByText('No payments are needed.')).toBeNull();
  }
);
it('a private Trip reset removes the complete financial state', () => {
  select('after_quick');
  useTripStore.getState().resetTrip();
  expect(useTripStore.getState().familyCosts).toBeNull();
});

it('isolates the saved minus sign, exact digits and currency in an Arabic balance summary', async () => {
  const { native } = select('wide_minor');
  useSettingsStore.getState().setLanguageTransient('ar');
  render(createElement(FamilyCostsView, { tripId: native }));
  await waitFor(() => expect(document.documentElement.dir).toBe('rtl'));
  const balances = await screen.findByRole('region', { name: 'الأرصدة' });
  const negative = within(balances).getByText('-90071992547409.93 USD');
  expect(negative.tagName).toBe('BDI');
  expect(negative).toHaveAttribute('dir', 'ltr');
  const source = screen.getByRole('region', { name: 'المصروفات' });
  expect(within(source).getByText('90071992547409.93 USD')).toHaveAttribute('dir', 'ltr');
});

it.each([
  ['es', 'wide_minor', 'Gastos del viaje', 'Solo lectura', 'Saldos', 'Planificado', 'Financiado'],
  ['ar', 'wide_minor', 'مصروفات الرحلة', 'للقراءة فقط', 'الأرصدة', 'المخطط', 'الممول'],
  ['es', 'unknown_legacy_FX', 'Gastos del viaje', 'Solo lectura', 'Saldos', 'Planificado', 'Financiado'],
  ['ar', 'unknown_legacy_FX', 'مصروفات الرحلة', 'للقراءة فقط', 'الأرصدة', 'المخطط', 'الممول'],
])(
  'localizes the %s %s summary/default read without admitting financial writes',
  async (language, sample, title, readonly, balances, planned, funded) => {
    const { native, snapshot } = select(sample);
    useSettingsStore.getState().setLanguageTransient(language);
    render(createElement(FamilyCostsView, { tripId: native }));
    const region = await screen.findByRole('region', { name: title });
    expect(within(region).getByText(readonly)).toBeTruthy();
    expect(within(region).queryByRole('button')).toBeNull();
    expect(region.textContent).not.toMatch(
      /costs\.exact\.|Read only|Planned|Funded|Balances are unavailable|Conversion details not recorded/
    );
    if (sample === 'wide_minor') {
      expect(within(region).getByRole('region', { name: balances })).toBeTruthy();
      expect(within(region).getByText(planned)).toBeTruthy();
      expect(within(region).getByText(funded)).toBeTruthy();
    } else {
      expect(within(region).queryByRole('region', { name: balances })).toBeNull();
      expect(within(region).getByRole('status').textContent).toContain(
        language === 'es' ? 'Los saldos no están disponibles' : 'الأرصدة غير متاحة'
      );
    }
    for (const entry of snapshot.expenses.entries)
      expect(region.textContent).toContain(
        minorToDecimal(entry.state.total_minor, entry.state.currency_minor_unit) + ' ' + entry.state.currency_code
      );
  }
);
it('keeps new summary text on English fallback while reusing existing French labels', async () => {
  const { native } = select('wide_minor');
  useSettingsStore.getState().setLanguageTransient('fr');
  render(createElement(FamilyCostsView, { tripId: native }));
  await screen.findByRole('region', { name: 'Soldes' });
  expect(screen.getByText('Read only')).toBeTruthy();
  expect(screen.getByText('Planned')).toBeTruthy();
  expect(document.body.textContent).not.toContain('costs.exact.');
});
