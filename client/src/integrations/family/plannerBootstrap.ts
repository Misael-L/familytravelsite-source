import { isGlobalTripReadPath } from './tripReadRouting';
import { bookingLifecycleProfileEnabled } from './bookingLifecycleProfile';
import { completeBookingProfileEnabled } from './completeBookingProfile';
import { completeFilesProfileEnabled } from './completeFilesProfile';
import { completePlannerQualificationEnabled } from './completePlannerQualification';
import { primaryCoreMode } from './corePrimaryProfile';
import { costsPaymentControlsQualified } from './costsPaymentControlsQualification';
import { costsPaymentGovernanceQualified } from './costsPaymentGovernanceQualification';
import { expenseBundleRecoveryQualificationEnabled } from './expenseBundleRecovery';
import { expenseFxRecoveryQualificationEnabled } from './expenseFxQualification';
import { expenseCommandQualificationEnabled } from './expenseReadQualification';
import {
  packingAggregateQualificationEnabled,
  packingBagQualificationEnabled,
  packingCategoryQualificationEnabled,
  packingIdentityQualificationEnabled,
  packingRecoveryQualificationEnabled,
} from './offlineTripQualification';
import { createFamilyPlannerCohort } from './plannerCohort';
import { receiptRecoveryQualificationEnabled } from './receiptRecoverySession';
import { FamilyApiError, type FamilyFrontendRepository } from './repository';
import { settlementReadQualificationEnabled } from './settlementRead';
import type { FamilyHandler } from './transport';

/** Only Trip-scoped planner contracts enter the private read/session boundary.
 * Authentication, public routes and account bootstrap remain on the application handler. */
export function isPlannerRequest(path: string): boolean {
  if (isGlobalTripReadPath(path)) return false;
  return (
    /^\/trips\/[^/]+(?:\/|$)/.test(path) ||
    /^\/(?:day-schedule|day-tints|map-markers|map-layers|trip-warnings)\/[^/]+$/.test(path) ||
    /^\/view-contributions\/[^/]+\/[^/]+$/.test(path)
  );
}

/** One composition owns transport dispatch, native ports and the route controller together. */
export function installFamilyPlanner(repo: FamilyFrontendRepository, application: FamilyHandler) {
  const complete = completePlannerQualificationEnabled();
  const bookings = completeBookingProfileEnabled();
  const lifecycle = bookingLifecycleProfileEnabled();
  const files = completeFilesProfileEnabled();
  const expenses = complete && expenseCommandQualificationEnabled();
  const receipts = expenses && files && receiptRecoveryQualificationEnabled();
  const bundles = receipts && expenseBundleRecoveryQualificationEnabled();
  const fx = bundles && expenseFxRecoveryQualificationEnabled();
  const payments = complete && files && settlementReadQualificationEnabled();
  const recovery = packingRecoveryQualificationEnabled();
  const bags = packingBagQualificationEnabled() || recovery;
  const cohort = createFamilyPlannerCohort(repo, {
    completePlanner: complete,
    expenseCommands: expenses,
    receiptCommands: receipts,
    expenseBundles: bundles,
    expenseFx: fx,
    payments,
    paymentControls: payments && expenses && costsPaymentControlsQualified(),
    paymentGovernance: payments && expenses && costsPaymentGovernanceQualified(),
    bookingAllocations: bookings,
    bookingUnits: bookings,
    nativeBookingControls: bookings,
    bookingReview: bookings,
    ordinaryBookings: bookings,
    timedBookingRead: bookings,
    timedBookings: bookings,
    hotelBookingRead: bookings,
    hotelBookings: bookings,
    bookingConversions: bookings,
    bookingLifecycle: lifecycle,
    bookingLifecycleControls: lifecycle,
    nativeLifecycle: lifecycle,
    fileUploadRecovery: files,
    fileCommands: files,
    fileLifecycle: files,
    stayManagement: complete,
    transportForms: complete,
    bagManagement: bags,
    bagRecovery: recovery,
    application,
    bookingCreation: primaryCoreMode() === 'write' ? 'native' : false,
    categoryMetadata: packingCategoryQualificationEnabled(),
    categoryIdentity: packingIdentityQualificationEnabled() || packingAggregateQualificationEnabled() || bags,
    categoryAggregates: packingAggregateQualificationEnabled() || bags,
    reportError: (error) =>
      window.alert(error instanceof Error ? error.message : 'The planner action could not complete.'),
  });
  let release: () => void;
  try {
    release = cohort.install();
  } catch (error) {
    cohort.dispose();
    throw error;
  }
  let disposed = false;
  const handle: FamilyHandler = (request) => {
    if (disposed)
      return Promise.reject(new FamilyApiError(409, 'planner_cohort_disposed', 'This planner session ended.'));
    if (request.method === 'GET' && request.pathname === '/trips/recovery') return application(request);
    if (request.method === 'POST' && /^\/trips\/[^/]+\/restore$/.test(request.pathname)) return application(request);
    if (
      request.method === 'POST' &&
      /^\/trips\/[^/]+\/copy$/.test(request.pathname) &&
      request.body &&
      typeof request.body === 'object' &&
      'operation_id' in request.body
    )
      return application(request);
    return isPlannerRequest(request.pathname) ? cohort.handle(request) : application(request);
  };
  return {
    handle,
    dispose: () => {
      if (disposed) return;
      disposed = true;
      release();
    },
  };
}
