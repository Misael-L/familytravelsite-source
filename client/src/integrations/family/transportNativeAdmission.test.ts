import { beforeEach, expect, it, vi } from 'vitest';
import { buildReservation } from '../../../tests/helpers/factories';
import {
  changeTransitRouteWith,
  dayPlanTransportActions,
  openTransportEditorWith,
} from '../../pages/tripPlanner/transportEditorOpeners';
import {
  automatedTransportActionsAvailable,
  familyReservationEditable,
  transportPlannerActionsAvailable,
  useFamilyUiPermissions,
} from './uiPermissions';
const state = vi.hoisted(() => ({ family: true, readOnly: false }));
vi.mock('./runtime', () => ({ isFamilyFrontendActive: () => state.family }));
vi.mock('../../db/readOnlySession', () => ({ hasReadOnlySession: () => state.readOnly }));
const controller = () => ({
  manualTransport: () => true,
  isCurrent: () => true,
  supportsAction: () => true,
  gov: {
    layer: 'published',
    canMutate: true,
    actionOutcomes: { 'trip.schedule.manage': 'direct', 'trip.reservations.manage': 'direct' },
  },
});
beforeEach(() => {
  state.family = true;
  state.readOnly = false;
  useFamilyUiPermissions.setState({ controller: null });
});
it('keeps the normal Family frontend held until its explicit candidate and current authority exist', () => {
  expect(transportPlannerActionsAvailable()).toBe(false);
  expect(automatedTransportActionsAvailable()).toBe(false);
  useFamilyUiPermissions.setState({ controller: controller() as never });
  expect(transportPlannerActionsAvailable()).toBe(true);
  expect(familyReservationEditable({ type: 'flight' })).toBe(true);
  expect(familyReservationEditable({ type: 'transit' })).toBe(false);
});
it.each(['read-only', 'stale', 'draft', 'propose', 'denied', 'no-candidate'])(
  'refuses manual transport in %s state',
  (kind) => {
    const c = controller();
    if (kind === 'read-only') state.readOnly = true;
    if (kind === 'stale') c.isCurrent = () => false;
    if (kind === 'draft') c.gov.layer = 'myDraft';
    if (kind === 'propose') c.gov.actionOutcomes['trip.schedule.manage'] = 'propose';
    if (kind === 'denied') c.gov.actionOutcomes['trip.reservations.manage'] = 'deny';
    if (kind === 'no-candidate') c.manualTransport = () => false;
    useFamilyUiPermissions.setState({ controller: c as never });
    expect(transportPlannerActionsAvailable()).toBe(false);
  }
);
it('enables manual entrypoints while all automated transit launchers stay absent', () => {
  useFamilyUiPermissions.setState({ controller: controller() as never });
  const setters = {
    setEditingTransport: vi.fn(),
    setTransportModalDayId: vi.fn(),
    setTransportModalAutomated: vi.fn(),
    setTransitPrefill: vi.fn(),
    setTransitJourney: vi.fn(),
    setShowTransportModal: vi.fn(),
  };
  const actions = dayPlanTransportActions(setters, { canEdit: true, tripHasDates: true });
  expect(actions.onAddTransport).toBeTypeOf('function');
  expect(actions.onPlanTransit).toBeUndefined();
  expect(actions.onPlanTransitLeg).toBeUndefined();
  changeTransitRouteWith(setters, buildReservation({ type: 'transit' }));
  openTransportEditorWith(setters, buildReservation({ type: 'transit' }));
  expect(setters.setShowTransportModal).not.toHaveBeenCalled();
  openTransportEditorWith(setters, buildReservation({ type: 'train' }));
  expect(setters.setShowTransportModal).toHaveBeenCalledWith(true);
});
it('preserves both manual and automated launchers in the existing non-Family frontend', () => {
  state.family = false;
  expect(transportPlannerActionsAvailable()).toBe(true);
  expect(automatedTransportActionsAvailable()).toBe(true);
});

it('admits candidate propose forms without granting unrelated schedule Direct permission', () => {
  const c = { ...controller(), transportProposals: () => true };
  c.gov.actionOutcomes['trip.reservations.manage'] = 'propose';
  c.gov.actionOutcomes['trip.schedule.manage'] = 'deny';
  useFamilyUiPermissions.setState({ controller: c as never });
  expect(transportPlannerActionsAvailable()).toBe(true);
  expect(
    familyReservationEditable({
      type: 'train',
      family_transport_document: { format: 'family.transport-document-state.v1' },
    })
  ).toBe(true);
  expect(familyReservationEditable({ type: 'train' })).toBe(false);
  expect(familyReservationEditable({ type: 'transit', family_transport_document: {} })).toBe(false);
  expect(automatedTransportActionsAvailable()).toBe(false);
});
it.each(['read-only', 'stale', 'draft', 'deny', 'candidate-off'])(
  'keeps candidate transport forms closed in %s',
  (kind) => {
    const c = { ...controller(), transportProposals: () => true };
    c.gov.actionOutcomes['trip.reservations.manage'] = 'propose';
    c.gov.actionOutcomes['trip.schedule.manage'] = 'deny';
    if (kind === 'read-only') state.readOnly = true;
    if (kind === 'stale') c.isCurrent = () => false;
    if (kind === 'draft') c.gov.layer = 'myDraft';
    if (kind === 'deny') c.gov.actionOutcomes['trip.reservations.manage'] = 'deny';
    if (kind === 'candidate-off') c.transportProposals = () => false;
    useFamilyUiPermissions.setState({ controller: c as never });
    expect(transportPlannerActionsAvailable()).toBe(false);
  }
);
