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
  }
): PlannerTaskRecovery {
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
  return {
    ...(qualified ? { replacement: packing.replacement, replacements: packing.replacements } : {}),
    async inspect(visible, signal) {
      return (
        (await lifecycle?.inspect(visible, signal)) ??
        (await bookingReviews.inspect(visible, signal)) ??
        (await bookingUnits.inspect(visible, signal)) ??
        (await websiteStays.inspect(visible, signal)) ??
        (await conversions.inspect(visible, signal)) ??
        (await documents.inspect(visible, signal)) ??
        (await bookings.inspect(visible, signal)) ??
        (await routes.inspect(visible, signal)) ??
        (await creation.inspect(visible)) ??
        (await edits.inspect(visible)) ??
        (await arrangements.inspect(visible)) ??
        (await nativeStays?.inspect(visible)) ??
        (await stays?.inspect(visible)) ??
        (await packing.inspect(visible)) ??
        tasks.inspect(visible)
      );
    },
    export: tasks.export,
  };
}
