import { parsePaymentProposal } from '@family/backend/lib/costs/paymentGovernance';
import { parseSettlementProposal } from '@family/backend/lib/costs/settlementGovernance';
import { afterEach, beforeEach, expect, it } from 'vitest';
import payment from '../../../../family-backend/tests/paymentGovernanceSqlFixture.json';
import settlement from '../../../../family-backend/tests/settlementGovernanceSqlFixture.json';
import { cleanup, render, screen } from '../../../tests/helpers/render';
import { resetAllStores } from '../../../tests/helpers/store';
import { useSettingsStore } from '../../store/settingsStore';
import { FinancialProposalDetails } from './FinancialProposalDetails';
import { activateFamilyFrontend } from './runtime';
const person = () => 'Alex';
beforeEach(() => {
  activateFamilyFrontend();
  resetAllStores();
});
afterEach(cleanup);
it('labels the loaded observation without claiming fresh post-decision state', () => {
  const proposal = parsePaymentProposal(payment.records.replace_proposal);
  render(<FinancialProposalDetails selection={{ kind: 'payment', proposal }} person={person} />);
  expect(screen.getByText('Saved payment when loaded')).toBeTruthy();
  expect(screen.queryByText('Currently saved payment')).toBeNull();
  expect(screen.getByText('1.23 USD').tagName).toBe('BDI');
  for (const amount of screen.getAllByText('2.34 USD')) expect(amount.getAttribute('dir')).toBe('ltr');
});
it('keeps legacy conversion unknown without inventing a rate or source currency', () => {
  const proposal = parsePaymentProposal(payment.records.legacy_proposal);
  render(<FinancialProposalDetails selection={{ kind: 'payment', proposal }} person={person} />);
  expect(screen.getByText('Preserve the recorded conversion and original target.')).toBeTruthy();
  expect(screen.getByText('in the original payment currency')).toBeTruthy();
  expect(screen.getByText('3.21 EUR').getAttribute('dir')).toBe('ltr');
  expect(screen.queryByText(/NaN/)).toBeNull();
  expect(screen.queryByText(/Converted total/)).toBeNull();
});
it('shows a payment removal and its exact captured amount', () => {
  const proposal = parsePaymentProposal(payment.records.delete_proposal);
  render(<FinancialProposalDetails selection={{ kind: 'payment', proposal }} person={person} />);
  expect(screen.getByRole('heading', { name: 'Proposed payment removal' })).toBeTruthy();
  expect(screen.getByText('2.34 USD').tagName).toBe('BDI');
  expect(
    screen.getByText('Approval removes the recorded payment and refreshes balances. Expenses stay saved.')
  ).toBeTruthy();
});
it.each(['all_proposal', 'cent_proposal', 'wide_proposal', 'noop_proposal'] as const)(
  'renders exact settlement facts from %s',
  (record) => {
    const proposal = parseSettlementProposal(settlement.records[record]);
    render(<FinancialProposalDetails selection={{ kind: 'settlement', proposal }} person={person} />);
    expect(screen.getByRole('region', { name: 'Proposal details' })).toBeTruthy();
    expect(screen.queryByText(/costs.paymentReview/)).toBeNull();
    if (record === 'noop_proposal') expect(screen.getByText('No transfers in this proposal.')).toBeTruthy();
    else {
      const expected = { all_proposal: '2.01 USD', cent_proposal: '0.01 USD', wide_proposal: '90071992547409.93 USD' }[
        record
      ];
      const exact = screen.getByText(expected);
      expect(exact.tagName).toBe('BDI');
      expect(exact.getAttribute('dir')).toBe('ltr');
    }
  }
);
it('localizes captured civil dates without converting them to an instant', async () => {
  useSettingsStore.getState().setLanguageTransient('es');
  const proposal = parsePaymentProposal(payment.records.replace_proposal);
  render(<FinancialProposalDetails selection={{ kind: 'payment', proposal }} person={person} />);
  expect(screen.getAllByText(/3 feb 2026/).length).toBe(2);
  expect(await screen.findByRole('region', { name: 'Detalles de la propuesta' })).toBeTruthy();
});

it.each(['proposal', 'replace_proposal', 'delete_proposal'] as const)(
  'keeps ordered payer-to-recipient direction for mixed Arabic/Latin names in %s',
  async (record) => {
    useSettingsStore.getState().setLanguageTransient('ar');
    const proposal = parsePaymentProposal(payment.records[record]),
      person = (id: string) => (id === proposal.author_person_id ? 'ليلى' : 'Alex');
    render(<FinancialProposalDetails selection={{ kind: 'payment', proposal }} person={person} />);
    await screen.findByRole('region', { name: 'تفاصيل المقترح' });
    for (const name of screen.getAllByText('Alex')) {
      const flow = name.closest('bdi[dir="ltr"]');
      expect(flow).toBeTruthy();
      expect(flow!.textContent).toBe('ليلى → Alex');
    }
  }
);
