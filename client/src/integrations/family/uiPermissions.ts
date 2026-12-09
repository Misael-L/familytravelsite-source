import { isTransportReservationType } from '@trek/shared';
import { create } from 'zustand';
import { hasReadOnlySession } from '../../db/readOnlySession';
import { currentPlannerBookingPort } from '../../repo/plannerBookingPort';
import type { FamilyControllerValue } from './controllerContext';
import { writeModeForCapability } from './legacy/pages/familyTripWorkspace/workspaceGovernanceModel';
import { isFamilyFrontendActive } from './runtime';
const directOnlyActions = new Set(['todo_edit', 'packing_edit']);
const capabilities: Record<string, string> = {
  day_edit: 'trip.schedule.manage',
  place_edit: 'trip.places.manage',
  reservation_edit: 'trip.reservations.manage',
  budget_edit: 'trip.costs.manage',
  budget_create: 'trip.costs.manage',
  packing_edit: 'trip.packing.manage',
  todo_edit: 'trip.todos.manage',
  file_upload: 'trip.files.upload',
  file_edit: 'trip.files.metadata',
  file_delete: 'trip.files.trash',
  trip_edit: 'trip.metadata.edit',
  trip_delete: 'trip.archive',
  trip_title_edit: 'trip.metadata.edit',
  trip_dates_edit: 'trip.metadata.edit',
  trip_assign_dates: 'trip.metadata.edit',
};
export type FamilyPermissionController = Pick<FamilyControllerValue, 'gov'> &
  Partial<Pick<FamilyControllerValue, 'core' | 'partialLoad'>> & {
    isCurrent?: () => boolean;
    supportsAction?: (action: string) => boolean;
    manualTransport?: () => boolean;
    transportProposals?: () => boolean;
  };
export const useFamilyUiPermissions = create<{ controller: FamilyPermissionController | null }>(() => ({
  controller: null,
}));
function publishedDirect(gov: FamilyPermissionController['gov'], key: string) {
  return gov.layer === 'published' && gov.actionOutcomes[key] === 'direct';
}
export function familyCanDo(action: string, controller: FamilyPermissionController | null) {
  if (hasReadOnlySession()) return false;
  if (!controller || controller.isCurrent?.() === false || controller.supportsAction?.(action) === false) return false;
  const key = capabilities[action];
  if (!key) return false;
  const gov = controller.gov;
  if (action === 'budget_create')
    return gov.layer === 'published' && ['direct', 'propose'].includes(gov.actionOutcomes[key]);
  if (['file_upload', 'file_edit'].includes(action)) return publishedDirect(gov, key);
  if (
    action === 'reservation_edit' &&
    gov.layer === 'published' &&
    gov.actionOutcomes[key] === 'propose' &&
    currentPlannerBookingPort()?.proposalMode === true
  )
    return true;
  if (action === 'trip_assign_dates')
    return (
      gov.layer === 'published' &&
      gov.actionOutcomes['trip.metadata.edit'] === 'direct' &&
      gov.actionOutcomes['trip.schedule.manage'] === 'direct'
    );
  if (directOnlyActions.has(action)) return gov.actionOutcomes[key] === 'direct';
  const mode = writeModeForCapability({
    layer: gov.layer,
    outcome: gov.actionOutcomes[key] ?? 'deny',
    key,
    isHof: gov.canMutate,
  });
  return mode === 'direct' || mode === 'draft';
}

// The explicit candidate admits manual forms; automated transit remains a separate integration.
export function transportPlannerActionsAvailable(): boolean {
  if (!isFamilyFrontendActive()) return true;
  const c = useFamilyUiPermissions.getState().controller;
  return (
    !hasReadOnlySession() &&
    c?.isCurrent?.() === true &&
    c.manualTransport?.() === true &&
    c.gov.layer === 'published' &&
    (c.transportProposals?.() === true
      ? ['direct', 'propose'].includes(c.gov.actionOutcomes['trip.reservations.manage'])
      : c.gov.actionOutcomes['trip.schedule.manage'] === 'direct' &&
        c.gov.actionOutcomes['trip.reservations.manage'] === 'direct')
  );
}
export const automatedTransportActionsAvailable = () => !isFamilyFrontendActive();

/** Complete proposal forms do not admit legacy inline status, title or delete mutations. */
export function familyBookingProposalOnly(): boolean {
  const c = useFamilyUiPermissions.getState().controller;
  return (
    currentPlannerBookingPort()?.proposalMode === true &&
    c?.gov.layer === 'published' &&
    c.gov.actionOutcomes['trip.reservations.manage'] === 'propose'
  );
}

export function familyReservationEditable(reservation: { type: string; family_transport_document?: unknown }): boolean {
  if (isTransportReservationType(reservation.type)) {
    if (reservation.type === 'transit' || !transportPlannerActionsAvailable()) return false;
    const c = useFamilyUiPermissions.getState().controller;
    if (c?.transportProposals?.() === true && c.gov.actionOutcomes['trip.reservations.manage'] === 'propose')
      return !!reservation.family_transport_document;
  }
  return familyCanDo('reservation_edit', useFamilyUiPermissions.getState().controller);
}
