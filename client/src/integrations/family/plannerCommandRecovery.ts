import { hasReadOnlySession } from '../../db/readOnlySession';
import {
  nativeStayCommandQualificationEnabled,
  nativeStayWriteQualificationEnabled,
} from './coherentStayQualification';
import { costsPlanningRemovalQualified } from './costsPlanningRemovalQualification';
import { expenseBundleRecoveryQualificationEnabled } from './expenseBundleRecovery';
import type { ExpenseCommandEnvironment } from './expenseCommandSession';
import type { ExpenseFinancialCurrentEnvironment } from './expenseFinancialCurrent';
import type { ExpenseFxCommandEnvironment } from './expenseFxCommandSession';
import { expenseFxRecoveryQualificationEnabled } from './expenseFxQualification';
import type { ExpensePlanningDeleteWorkspaceEnvironment } from './expensePlanningDeleteWorkspaceOwner';
import { expenseCommandQualificationEnabled } from './expenseReadQualification';
import type { ExpenseReviewEnvironment } from './expenseReviewSession';
import type { FileCommandEnvironment } from './fileCommandSession';
import type { MetadataRecoveryEnvironment } from './fileMetadataRecoverySession';
import type { FileSelectionEnvironment } from './fileSelectionSession';
import type { NativeStaySessionEnvironment } from './nativeStayCommandSession';
import { packingRecoveryQualificationEnabled } from './offlineTripQualification';
import { paymentRecoveryQualificationEnabled } from './paymentQualification';
import type { PaymentRecoveryEnvironment } from './paymentRecoverySession';
import { createPlannerArrangementRecovery } from './plannerArrangementRecovery';
import { createPlannerBookingCreationRecovery } from './plannerBookingCreationRecovery';
import { createPlannerBookingLifecycleRecovery } from './plannerBookingLifecycleRecovery';
import { createPlannerBookingUnitRecovery } from './plannerBookingUnitRecovery';
import { createPlannerBookingUnitReviewRecovery } from './plannerBookingUnitReviewRecovery';
import { createPlannerCreationRecovery } from './plannerCreationRecovery';
import { createPlannerEditorRecovery } from './plannerEditorRecovery';
import { createPlannerExpenseBundleRecovery } from './plannerExpenseBundleRecovery';
import { createPlannerExpenseFxRecovery } from './plannerExpenseFxRecovery';
import { createPlannerExpenseRecovery } from './plannerExpenseRecovery';
import { createPlannerExpenseUploadDraftRecovery } from './plannerExpenseUploadDraftRecovery';
import { createPlannerFileCommandRecovery } from './plannerFileCommandRecovery';
import { createPlannerFileSelectionRecovery } from './plannerFileSelectionRecovery';
import { createPlannerGovernanceOriginalRecovery } from './plannerGovernanceOriginalRecovery';
import { createPlannerNativeStayRecovery } from './plannerNativeStayRecovery';
import { createPlannerPackingRecovery } from './plannerPackingRecovery';
import { createPlannerPaymentRecovery } from './plannerPaymentRecovery';
import { createPlannerPlanningGovernanceRecovery } from './plannerPlanningGovernanceRecovery';
import { createPlannerPlanningRemovalRecovery } from './plannerPlanningRemovalRecovery';
import { createPlannerReadOnlyOriginalRecovery } from './plannerReadOnlyOriginalRecovery';
import { createPlannerReceiptRecovery } from './plannerReceiptRecovery';
import { createPlannerStayRecovery } from './plannerStayRecovery';
import { createPlannerStayWebsiteRecovery } from './plannerStayWebsiteRecovery';
import { createPlannerTaskRecovery, type PlannerTaskRecovery } from './plannerTaskRecovery';
import { createPlannerTransportConversionRecovery } from './plannerTransportConversionRecovery';
import { createPlannerTransportDocumentRecovery } from './plannerTransportDocumentRecovery';
import { createPlannerTransportRouteRecovery } from './plannerTransportRouteRecovery';
import { createPlannerTripCoverRecoveryV2 } from './plannerTripCoverRecovery';
import { createPlannerTripMetadataRecovery } from './plannerTripMetadataRecovery';
import { createPlannerTripPeopleRecovery } from './plannerTripPeopleRecovery';
import { createPlannerTripSharingRecovery } from './plannerTripSharingRecovery';
import { planningGovernanceQualificationEnabled } from './planningGovernanceQualification';
import { receiptRecoveryQualificationEnabled } from './receiptRecoverySession';
import type { FamilyFrontendRepository } from './repository';
import { tripCoverCommandsV2Qualified } from './tripCoverCommandQualification';
import { tripMetadataCommandsQualified } from './tripMetadataCommandQualification';
import { tripPeopleCommandsQualified } from './tripPeopleCommandQualification';
import { tripSharingCommandsQualified } from './tripSharingQualification';

/** One recovery surface; no snapshot or command is published while entry is blocked. */
export function createPlannerCommandRecovery(
  repo: FamilyFrontendRepository,
  trip: string,
  environment: {
    source: () => string;
    current: () => boolean;
    prepareCurrent?: NativeStaySessionEnvironment['prepareCurrent'];
    bookingLifecycle?: boolean;
    governanceOriginals?: boolean;
    expenseCommands?: boolean;
    receiptCommands?: boolean;
    expenseBundles?: boolean;
    expenseFx?: boolean;
    payments?: boolean;
    prepareFinancialPayment?: PaymentRecoveryEnvironment['prepareCurrent'];
    preparePlanningRemoval?: ExpensePlanningDeleteWorkspaceEnvironment['prepareCurrent'];
    prepareFinancialFx?: ExpenseFxCommandEnvironment['prepareCurrent'];
    prepareFinancialFxCurrent?: ExpenseFinancialCurrentEnvironment['prepareFxCurrent'];
    prepareFinancialReceipt?: ExpenseCommandEnvironment['prepareReceiptCurrent'];
    prepareExpense?: ExpenseCommandEnvironment['prepareCurrent'];
    prepareExpenseReview?: ExpenseReviewEnvironment['prepareCurrent'];
    fileCommands?: boolean;
    fileLifecycle?: boolean;
    prepareFileRecovery?: MetadataRecoveryEnvironment['prepareCurrent'];
    prepareSelection?: FileSelectionEnvironment['prepareCurrent'];
    onFileCancelled?: () => Promise<void>;
    prepareFiles?: FileCommandEnvironment['prepareCurrent'];
  }
): PlannerTaskRecovery {
  const uploads = !!(
    environment.expenseBundles &&
    environment.receiptCommands &&
    expenseBundleRecoveryQualificationEnabled()
  );
  if (hasReadOnlySession()) return createPlannerReadOnlyOriginalRecovery(repo, trip, environment, uploads);
  const planningGovernance =
    environment.expenseFx && planningGovernanceQualificationEnabled()
      ? createPlannerPlanningGovernanceRecovery(repo, trip, environment)
      : null;
  const planningRemoval =
    environment.expenseFx && costsPlanningRemovalQualified()
      ? createPlannerPlanningRemovalRecovery(repo, trip, environment)
      : null;
  const payments =
    environment.payments && paymentRecoveryQualificationEnabled()
      ? createPlannerPaymentRecovery(repo, trip, environment)
      : null;
  const fx =
    environment.expenseFx && expenseFxRecoveryQualificationEnabled()
      ? createPlannerExpenseFxRecovery(repo, trip, environment)
      : null;
  const bundles = uploads ? createPlannerExpenseBundleRecovery(repo, trip, environment) : null;
  const receipts =
    environment.receiptCommands && receiptRecoveryQualificationEnabled()
      ? createPlannerReceiptRecovery(repo, trip, environment)
      : null;
  const financial =
    environment.expenseCommands && expenseCommandQualificationEnabled()
      ? createPlannerExpenseRecovery(repo, trip, environment)
      : null;
  const selections = environment.fileLifecycle ? createPlannerFileSelectionRecovery(repo, trip, environment) : null;
  const files = environment.fileCommands ? createPlannerFileCommandRecovery(repo, trip, environment) : null;
  const governance = environment.governanceOriginals
    ? createPlannerGovernanceOriginalRecovery(repo, trip, environment)
    : null;
  const qualified = packingRecoveryQualificationEnabled() && environment.source() === 'http://127.0.0.1:56041';
  const stays = nativeStayWriteQualificationEnabled() ? createPlannerStayRecovery(repo, trip, environment) : null;
  const nativeStays = nativeStayCommandQualificationEnabled()
    ? createPlannerNativeStayRecovery(repo, trip, environment)
    : null;
  const creation = createPlannerCreationRecovery(repo, trip, environment);
  const websiteStays = createPlannerStayWebsiteRecovery(repo, trip, environment);
  const bookings = createPlannerBookingCreationRecovery(repo, trip, environment);
  const bookingReviews = createPlannerBookingUnitReviewRecovery(repo, trip, environment);
  const bookingUnits = createPlannerBookingUnitRecovery(repo, trip, environment);
  const lifecycle =
    environment.bookingLifecycle === true ? createPlannerBookingLifecycleRecovery(repo, trip, environment) : null;
  const conversions = createPlannerTransportConversionRecovery(repo, trip, environment);
  const documents = createPlannerTransportDocumentRecovery(repo, trip, environment);
  const routes = createPlannerTransportRouteRecovery(repo, trip, environment);
  const edits = createPlannerEditorRecovery(repo, trip, environment);
  const arrangements = createPlannerArrangementRecovery(repo, trip, environment);
  const packing = createPlannerPackingRecovery(repo, trip, { ...environment, bagCommands: qualified }),
    tasks = createPlannerTaskRecovery(repo, trip, environment);
  const inspectors: Array<Pick<PlannerTaskRecovery, 'inspect'> | null> = [
    tripCoverCommandsV2Qualified() ? createPlannerTripCoverRecoveryV2(repo, trip, environment) : null,
    tripMetadataCommandsQualified() ? createPlannerTripMetadataRecovery(repo, trip, environment) : null,
    tripPeopleCommandsQualified() ? createPlannerTripPeopleRecovery(repo, trip, environment) : null,
    tripSharingCommandsQualified() ? createPlannerTripSharingRecovery(repo, trip, environment) : null,
    planningGovernance,
    payments,
    planningRemoval,
    fx,
    bundles,
    receipts,
    financial,
    selections,
    files,
    governance,
    lifecycle,
    bookingReviews,
    bookingUnits,
    websiteStays,
    conversions,
    documents,
    bookings,
    routes,
    creation,
    edits,
    arrangements,
    nativeStays,
    stays,
    packing,
    tasks,
  ];
  return {
    ...(bundles ? { expenseUploads: createPlannerExpenseUploadDraftRecovery(repo, trip, environment) } : {}),
    ...(qualified ? { replacement: packing.replacement, replacements: packing.replacements } : {}),
    async inspect(visible, signal) {
      for (const inspector of inspectors) {
        const result = await inspector?.inspect(visible, signal);
        if (result) return result;
      }
      return null;
    },
    export: tasks.export,
  };
}
