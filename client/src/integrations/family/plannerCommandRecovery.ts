import { createPlannerFileSelectionRecovery } from './plannerFileSelectionRecovery';
import type { MetadataRecoveryEnvironment } from './fileMetadataRecoverySession';
import type { FileSelectionEnvironment } from './fileSelectionSession';
import { createPlannerFileCommandRecovery } from './plannerFileCommandRecovery';
import type { FileCommandEnvironment } from './fileCommandSession';
import {
  nativeStayCommandQualificationEnabled,
  nativeStayWriteQualificationEnabled,
} from './coherentStayQualification';
import type { NativeStaySessionEnvironment } from './nativeStayCommandSession';
import { packingRecoveryQualificationEnabled } from './offlineTripQualification';
import { createPlannerArrangementRecovery } from './plannerArrangementRecovery';
import { createPlannerBookingCreationRecovery } from './plannerBookingCreationRecovery';
import { createPlannerBookingLifecycleRecovery } from './plannerBookingLifecycleRecovery';
import { createPlannerBookingUnitRecovery } from './plannerBookingUnitRecovery';
import { createPlannerBookingUnitReviewRecovery } from './plannerBookingUnitReviewRecovery';
import { createPlannerCreationRecovery } from './plannerCreationRecovery';
import { createPlannerEditorRecovery } from './plannerEditorRecovery';
import { createPlannerGovernanceOriginalRecovery } from './plannerGovernanceOriginalRecovery';
import { createPlannerNativeStayRecovery } from './plannerNativeStayRecovery';
import { createPlannerPackingRecovery } from './plannerPackingRecovery';
import { createPlannerStayRecovery } from './plannerStayRecovery';
import { createPlannerStayWebsiteRecovery } from './plannerStayWebsiteRecovery';
import { createPlannerTaskRecovery, type PlannerTaskRecovery } from './plannerTaskRecovery';
import { createPlannerTransportConversionRecovery } from './plannerTransportConversionRecovery';
import { createPlannerTransportDocumentRecovery } from './plannerTransportDocumentRecovery';
import { createPlannerTransportRouteRecovery } from './plannerTransportRouteRecovery';
import type { FamilyFrontendRepository } from './repository';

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
    fileCommands?: boolean;
    fileLifecycle?:boolean;
    prepareFileRecovery?:MetadataRecoveryEnvironment['prepareCurrent'];
    prepareSelection?:FileSelectionEnvironment['prepareCurrent'];
    onFileCancelled?: () => Promise<void>;
    prepareFiles?: FileCommandEnvironment['prepareCurrent'];
  }
): PlannerTaskRecovery {
  const selections=environment.fileLifecycle?createPlannerFileSelectionRecovery(repo,trip,environment):null;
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
  const inspectors: Array<Pick<PlannerTaskRecovery, 'inspect'> | null> = [selections, files, governance, lifecycle, bookingReviews, bookingUnits, websiteStays, conversions, documents, bookings, routes, creation, edits, arrangements, nativeStays, stays, packing, tasks];
  return {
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
