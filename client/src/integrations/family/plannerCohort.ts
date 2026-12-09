import api from '../../api/client';
import { installPlannerAssignmentPort } from '../../repo/plannerAssignmentPort';
import { installPlannerBookingPort } from '../../repo/plannerBookingPort';
import { installPlannerCalendarPort } from '../../repo/plannerCalendarPort';
import { installPlannerCreationPort } from '../../repo/plannerCreationPort';
import { installPlannerDayNotePort } from '../../repo/plannerDayNotePort';
import { installPlannerEditorPort, type PlannerEditorRequest } from '../../repo/plannerEditorPort';
import { installPlannerFileCommandPort } from '../../repo/plannerFileCommandPort';
import { installPlannerFileLifecyclePort } from '../../repo/plannerFileLifecyclePort';
import { installPlannerFileUploadPort } from '../../repo/plannerFileUploadPort';
import { installPlannerGovernancePort } from '../../repo/plannerGovernancePort';
import { installPlannerPackingPort } from '../../repo/plannerPackingPort';
import { installPlannerReadPort } from '../../repo/plannerReadPort';
import { installPlannerStayWritePort } from '../../repo/plannerStayPort';
import { installPlannerTaskPort } from '../../repo/plannerTaskPort';
import { installFamilyCommandRetention } from '../../sync/retainedCommand';
import { createFamilyApplicationHandler } from './applicationHandler';
import { createBookingLifecycleHandler } from './bookingLifecycleHandler';
import {
  createBookingLifecycleWorkspacePort,
  type BookingLifecycleWorkspacePort,
} from './bookingLifecycleWorkspacePort';
import { createBookingReviewWorkspacePort } from './bookingReviewWorkspacePort';
import {
  coherentStayQualificationEnabled,
  nativeStayControlsQualificationEnabled,
  nativeStayWriteQualificationEnabled,
} from './coherentStayQualification';
import { RetainedFileCommandPort } from './fileCommandPort';
import { RetainedFileLifecyclePort } from './fileSelectionPort';
import { createGovernanceOriginalHandler } from './governanceOriginalHandler';
import { GovernanceOriginalPort } from './governanceOriginalPort';
import { getSupabaseUrl } from './legacy/data/supabase/env';
import { NOT_HANDLED } from './listHandler';
import { createNativeStayControls } from './nativeStayControls';
import { createNativeStayWriter } from './nativeStayWriter';
import { withOfflineTripReads } from './offlineTripReadPort';
import { PackingBagCohort } from './packingBagCohort';
import { createPackingBagCommandHandler } from './packingBagCommandHandler';
import { PackingCategoryAggregateCohort } from './packingCategoryAggregateCohort';
import { createPackingCategoryAggregateCommandHandler } from './packingCategoryAggregateCommandHandler';
import { createPackingCategoryCommandHandler } from './packingCategoryCommandHandler';
import { createPackingCategoryTransport } from './packingCategoryTransport';
import { PackingCategoryV2Cohort } from './packingCategoryV2Cohort';
import { createPackingCategoryV2CommandHandler } from './packingCategoryV2CommandHandler';
import { createPackingCategoryV2Transport } from './packingCategoryV2Transport';
import { createPackingCommandHandler } from './packingCommandHandler';
import { createPackingGroupCommandHandler } from './packingGroupCommandHandler';
import { createPlannerApplicationReads } from './plannerApplicationReads';
import { createPlannerBookingHandler, createPlannerBookingReader } from './plannerBookings';
import { PlannerBoundaryOwner, installPlannerBoundaryOwner } from './plannerBoundaryOwner';
import { PlannerCohortAssignments } from './plannerCohortAssignments';
import { PlannerCohortBookings } from './plannerCohortBookings';
import { createPlannerBundle } from './plannerCohortBundle';
import { PlannerCohortCalendar } from './plannerCohortCalendar';
import { PlannerCohortCreation } from './plannerCohortCreation';
import { PlannerCohortEditor } from './plannerCohortEditor';
import { PlannerCohortGovernance } from './plannerCohortGovernance';
import { PlannerCohortPacking } from './plannerCohortPacking';
import { PlannerCohortReads } from './plannerCohortReads';
import { PlannerCohortTasks } from './plannerCohortTasks';
import { PlannerDayNotes } from './plannerDayNotes';
import { createPlannerExpenseWorkspacePort } from './plannerExpenseWorkspacePort';
import { createPlannerPackingHandler, createPlannerPackingReader } from './plannerPacking';
import { createPlannerPaymentWorkspacePort } from './plannerPaymentWorkspacePort';
import { createPlannerTaskHandler, createPlannerTaskReader } from './plannerTasks';
import { createPlannerViewReader } from './plannerView';
import { FamilyApiError, type FamilyFrontendRepository } from './repository';
import { createStayWorkspacePort } from './stayWorkspacePort';
import { createTaskCommandHandler } from './taskCommandHandler';
import type { FamilyHandler } from './transport';
import { createTransportNativePort } from './transportNativePort';
import { createTransportProposalPort } from './transportProposalPort';
import { RetainedTripFileUploadPort } from './tripFileUploadPort';
import { familyCanDo, useFamilyUiPermissions } from './uiPermissions';

type Options = Parameters<typeof createPlannerViewReader>[1] & {
  /** Explicit local financial recovery qualification; no hosted/native editor admission. */
  expenseCommands?: boolean;
  receiptCommands?: boolean;
  expenseBundles?: boolean;
  expenseFx?: boolean;
  payments?: boolean;
  /** Explicit local payment form candidate; not inferred from complete read admission. */
  paymentControls?: boolean;
  paymentGovernance?: boolean;
  /** Explicit local Files qualification only; default startup stays closed. */
  fileUploadRecovery?: boolean;
  /** Explicit complete Files candidate; normal startup remains closed. */
  fileCommands?: boolean;
  fileLifecycle?: boolean;
  application?: FamilyHandler;
  /** Complete governance original/recovery candidate; normal startup remains held. */
  governanceOriginals?: boolean;
  /** false only for an explicitly qualified local native fixture. */
  nativeGovernanceControls?: boolean;
  reportError: (error: unknown) => void;
  /** SDK qualification only; native category controls remain gated. */
  categoryMetadata?: boolean;
  categoryIdentity?: boolean;
  categoryAggregates?: boolean;
  bagManagement?: boolean;
  bagRecovery?: boolean;
  /** true is the explicit protocol fixture; native also requires the backend declaration. */
  bookingCreation?: boolean | 'native';
  /** Complete conversion protocol qualification; full native form admission stays separate. */
  transportConversion?: boolean;
  /** Shared website stay dialog qualification; normal App/native admission stays held. */
  stayManagement?: boolean;
  /** Complete native form candidate only; normal App admission remains held. */
  transportForms?: boolean;
  /** Complete transport Direct/Propose and review candidate; default startup remains closed. */
  transportProposals?: boolean;
  /** Complete published read candidate; no change to default startup admission. */
  completePlanner?: boolean;
  /** Allocation facts in the qualified complete read; no writer admission. */
  bookingAllocations?: boolean;
  /** Explicit form qualification only; normal website startup does not set this. */
  bookingUnits?: boolean;
  /** Ordinary App startup requires explicit server qualification, independent of permission. */
  nativeBookingControls?: boolean;
  /** Shared proposal UI candidate, held from normal startup pending full booking acceptance. */
  bookingReview?: boolean;
  ordinaryBookings?: boolean;
  /** Timing read qualification only. Does not admit the v3 writer or form controls. */
  timedBookingRead?: boolean;
  /** Explicit local hotel read qualification only; no website writer admission. */
  hotelBookingRead?: boolean;
  /** Shared hotel forms/review candidate; held from normal startup. */
  hotelBookings?: boolean;
  /** Explicit local conversion form candidate; held from normal startup. */
  bookingConversions?: boolean;
  /** Complete timing forms/recovery candidate, held from normal startup. */
  timedBookings?: boolean;
  /** Complete lifecycle candidate only. Default startup and native admission stay held. */
  bookingLifecycle?: boolean;
  /** Explicit lifecycle UI qualification; normal bootstrap remains closed. */
  bookingLifecycleControls?: boolean;
  /** Versioned native server/read boundary; never inferred from a candidate fixture toggle. */
  nativeLifecycle?: boolean;
};
function plannerBundleOptions(options: Options, source: () => string) {
  return {
    source,
    expenseCommands: options.expenseCommands,
    receiptCommands: options.receiptCommands,
    expenseBundles: options.expenseBundles,
    expenseFx: options.expenseFx,
    payments: options.payments,
    categoryMetadata: options.categoryMetadata,
    categoryIdentity: options.categoryIdentity,
    bagManagement: options.bagManagement,
    completeTransport: options.transportForms === true || options.transportConversion === true,
    completePlanner: options.completePlanner,
    fileCommands: options.fileCommands,
    fileLifecycle: options.fileLifecycle,
    bookingAllocations: options.bookingAllocations,
    ordinaryBookings: options.ordinaryBookings,
    timedBookingRead: options.timedBookingRead,
    hotelBookingRead: options.hotelBookingRead,
    bookingConversionRead: options.bookingConversions,
    bookingLifecycleRead: options.bookingLifecycle,
    nativeLifecycle: options.nativeLifecycle,
  };
}
function checkHotelBookings(options: Options) {
  if (options.bookingConversions && !options.hotelBookings)
    throw new FamilyApiError(
      409,
      'booking_conversion_read_required',
      'Conversions require the complete hotel/timing form candidate.'
    );
  if (
    options.hotelBookings &&
    (!options.hotelBookingRead ||
      !options.timedBookings ||
      !options.bookingUnits ||
      !options.bookingReview ||
      !options.completePlanner ||
      !options.bookingAllocations ||
      !options.ordinaryBookings)
  )
    throw new FamilyApiError(
      409,
      'hotel_booking_forms_required',
      'Hotel forms require the complete hotel read, ordinary/timing save and review candidate.'
    );
}
function checkTimedBookings(options: Options) {
  checkHotelBookings(options);
  if (
    options.hotelBookingRead &&
    (!options.completePlanner || !options.bookingAllocations || !options.ordinaryBookings || !options.timedBookingRead)
  )
    throw new FamilyApiError(
      409,
      'hotel_booking_read_required',
      'Hotel facts require the complete timed booking read.'
    );
  if (
    options.timedBookings &&
    (!options.timedBookingRead ||
      !options.ordinaryBookings ||
      !options.bookingUnits ||
      !options.bookingReview ||
      !options.completePlanner ||
      !options.bookingAllocations)
  )
    throw new FamilyApiError(
      409,
      'timed_booking_forms_required',
      'Timing forms require the complete timed read, ordinary save and review candidate.'
    );
}
function checkLifecycleControls(options: Options) {
  if (options.nativeLifecycle && (!options.bookingLifecycleControls || !options.nativeBookingControls))
    throw new FamilyApiError(
      409,
      'booking_lifecycle_native_required',
      'Native lifecycle requires the complete server-admitted controls.'
    );
  if (options.bookingLifecycleControls && !options.bookingLifecycle)
    throw new FamilyApiError(
      409,
      'booking_lifecycle_controls_required',
      'Booking Trash controls require the complete lifecycle read.'
    );
}
function bookingIntegration(options: Options) {
  checkTimedBookings(options);
  checkLifecycleControls(options);
  if (options.bookingLifecycle && !options.bookingConversions)
    throw new FamilyApiError(
      409,
      'booking_lifecycle_read_required',
      'Booking Trash requires the complete conversion candidate.'
    );
  if (options.timedBookingRead && (!options.completePlanner || !options.ordinaryBookings))
    throw new FamilyApiError(
      409,
      'timed_booking_read_required',
      'Timing facts require the complete ordinary booking candidate.'
    );
  if (
    options.ordinaryBookings &&
    (!options.completePlanner || !options.bookingAllocations || !options.bookingUnits || !options.bookingReview)
  )
    throw new FamilyApiError(
      409,
      'ordinary_booking_read_required',
      'Ordinary booking fields require the complete v2 save, review and coherent read candidate.'
    );
  if (options.bookingReview && (!options.completePlanner || !options.bookingAllocations))
    throw new FamilyApiError(
      409,
      'booking_review_read_required',
      'Booking review requires the complete allocation read.'
    );
  if (options.bookingUnits && (!options.completePlanner || !options.bookingAllocations))
    throw new FamilyApiError(409, 'booking_unit_read_required', 'Booking saves require the complete allocation read.');
  return {
    bookingUnits: options.bookingUnits,
    requireNativeControls: options.nativeBookingControls,
    timedBookings: options.timedBookings,
    hotelBookings: options.hotelBookings,
    bookingConversions: options.bookingConversions,
    ordinaryBookings: options.ordinaryBookings,
    creation: options.bookingCreation ?? false,
    transportConversion: options.transportConversion || options.transportForms,
    transportDocument: options.transportForms === true,
  };
}
/** Native planner composition: the same ports and handler serve explicit fixtures and normal bootstrap. */
export function createFamilyPlannerCohort(repo: FamilyFrontendRepository, options: Options) {
  let installed = false,
    disposed = false;
  const source = options.source ?? getSupabaseUrl;
  const coherentStays = options.completePlanner === true || coherentStayQualificationEnabled();
  const reader = createPlannerViewReader(repo, options),
    app = cohortApplication(repo, options.application, () => disposed, source);
  const editor = new PlannerCohortEditor(repo, reader, refreshPlanner, () => disposed, source);
  const creation = new PlannerCohortCreation(repo, reader, editor, refreshPlanner, source);
  const assignments = new PlannerCohortAssignments(repo, refreshPlanner, source, () => disposed);
  const dayNotes = new PlannerDayNotes(repo, hydrateTrip);
  const calendar = new PlannerCohortCalendar(repo, hydrateTrip, source, () => disposed);
  const bookings = new PlannerCohortBookings(repo, hydrateTrip, () => disposed, source, bookingIntegration(options));
  const governance = options.governanceOriginals
    ? new GovernanceOriginalPort(repo, {
        source,
        disposed: () => disposed,
        hydrate: (trip) => reads.hydrate(trip),
        changeLayer: (trip) => reads.load(trip),
        requireAdmission: options.nativeGovernanceControls !== false,
      })
    : cohortGovernance(
        repo,
        source,
        () => disposed,
        (trip, guard) => reads.hydrateGovernance(trip, guard),
        loadTrip
      );
  const stayWorkspace = createStayWorkspacePort(repo, reader, hydrateTrip, {
    qualified: options.stayManagement === true,
    completePlanner: options.completePlanner === true,
    source,
    disposed: () => disposed,
  });
  const bookingReview = createBookingReviewWorkspacePort(repo, hydrateTrip, {
    qualified: options.bookingReview,
    requireNativeControls: options.nativeBookingControls,
    ordinary: options.ordinaryBookings,
    timed: options.timedBookings,
    hotel: options.hotelBookings,
    conversion: options.bookingConversions,
    source,
    disposed: () => disposed,
  });
  const transportForms = createTransportNativePort(repo, reader, bookings, {
    qualified: options.transportForms === true,
    source,
    disposed: () => disposed,
    refresh: hydrateTrip,
  });
  if (
    options.transportProposals &&
    (!options.transportForms || !options.completePlanner || !options.bookingAllocations)
  )
    throw new FamilyApiError(
      409,
      'transport_proposal_read_required',
      'Complete transport proposals require the coherent transport/allocation form candidate.'
    );
  const transportProposals = options.transportProposals
    ? createTransportProposalPort(repo, hydrateTrip, {
        qualified: true,
        requireNativeControls: options.nativeBookingControls !== false,
        source,
        disposed: () => disposed,
      })
    : undefined;
  const bookingLifecycle = createBookingLifecycleWorkspacePort(repo, hydrateTrip, {
    qualified: options.bookingLifecycleControls,
    requireAdmission: options.nativeBookingControls !== false,
    source,
    disposed: () => disposed,
  });
  const expenseWorkspace = cohortExpenses(repo, options, {
    source,
    disposed: () => disposed,
    reads: () => reads,
    boundary: () => boundary,
  });
  if (
    (options.paymentControls || options.paymentGovernance) &&
    (!options.payments || !options.completePlanner || !options.expenseCommands)
  )
    throw new FamilyApiError(
      409,
      'payment_read_required',
      'Payment controls require the complete qualified financial read.'
    );
  const paymentWorkspace =
    options.paymentControls || options.paymentGovernance
      ? createPlannerPaymentWorkspacePort(repo, {
          authoring: options.paymentControls === true,
          governance: options.paymentGovernance === true,
          source,
          disposed: () => disposed,
          reads: () => reads,
          boundary: () => boundary,
        })
      : undefined;
  const boundary = new PlannerBoundaryOwner(repo, governance, {
    paymentWorkspace,
    expenseWorkspace,
    stayWorkspace: options.stayManagement ? stayWorkspace : undefined,
    transportForms: options.transportForms ? transportForms : undefined,
    transportProposals,
    bookingReview: options.bookingReview ? bookingReview : undefined,
    bookingLifecycle: options.bookingLifecycleControls ? bookingLifecycle : undefined,
  });
  const taskWrites = new PlannerCohortTasks(repo, {
    source: source,
    disposed: () => disposed,
    allowed: () => familyCanDo('todo_edit', useFamilyUiPermissions.getState().controller),
  });
  const packingBags = new PackingBagCohort(repo, { source, disposed: () => disposed });
  const packingCategoryAggregates = new PackingCategoryAggregateCohort(repo, { source, disposed: () => disposed });
  const packingCategoriesV2 = new PackingCategoryV2Cohort(repo, { source, disposed: () => disposed });
  const packingWrites = new PlannerCohortPacking(repo, {
    aggregates: options.categoryAggregates === true,
    bags: options.bagManagement === true,
    bagRecovery: options.bagRecovery === true,
    source,
    disposed: () => disposed,
    allowed: () => familyCanDo('packing_edit', useFamilyUiPermissions.getState().controller),
    revalidate: (trip) => (boundary.get() ? Promise.resolve() : refreshPlanner(trip)),
  });
  assertFileLifecycleConfiguration(options);
  if (options.fileCommands && !options.completePlanner)
    throw new FamilyApiError(409, 'file_complete_read_required', 'File editing requires the complete planner read.');
  const fileCommands = options.fileCommands
    ? new RetainedFileCommandPort(repo, {
        source,
        disposed: () => disposed,
        allowed: () => familyCanDo('file_edit', useFamilyUiPermissions.getState().controller),
        confirmCurrent: (context, guard) => reads.hydrateFileCommand(context, guard),
        fileLifecycle: options.fileLifecycle,
        confirmRecovery: (context, guard) => reads.hydrateFileCommand(context, guard),
        block: (trip) => reads.hydrate(trip),
      })
    : undefined;
  const fileLifecycle = options.fileLifecycle
    ? new RetainedFileLifecyclePort(repo, {
        source,
        receiptRetention: options.receiptCommands,
        disposed: () => disposed,
        allowed: () => familyCanDo('file_delete', useFamilyUiPermissions.getState().controller),
        refresh: (trip) => reads.hydrate(trip),
        block: (trip) => reads.hydrate(trip),
        confirmCurrent: (current, guard) => reads.hydrateFileCommand(current, guard),
      })
    : undefined;
  const bundle = createPlannerBundle(repo, reader, app, () => disposed, plannerBundleOptions(options, source));
  const fileUploads = options.fileUploadRecovery
    ? new RetainedTripFileUploadPort(repo, {
        source,
        disposed: () => disposed,
        allowed: () => familyCanDo('file_upload', useFamilyUiPermissions.getState().controller),
        refresh: (trip) => reads.hydrate(trip),
      })
    : undefined;
  const reads = new PlannerCohortReads(repo, reader, bundle, {
    boundary,
    coherentStays,
    bookingLifecycle: options.bookingLifecycle,
    governanceOriginals: options.governanceOriginals,
    expenseCommands: options.expenseCommands,
    receiptCommands: options.receiptCommands,
    expenseBundles: options.expenseBundles,
    expenseFx: options.expenseFx,
    payments: options.payments,
    fileCommands: options.fileCommands,
    fileLifecycle: options.fileLifecycle,
    disposed: () => disposed,
    source: source,
    tasks: (packet) => taskWrites.publish(packet),
    packing: (packet, projection, categories) => packingWrites.publish(packet, projection, true, categories),
    reset: (keepPackingDrafts = false) => {
      taskWrites.reset();
      packingCategoriesV2.reset();
      packingCategoryAggregates.reset();
      packingBags.reset();
      if (!keepPackingDrafts) packingWrites.reset();
      governance.reset();
      bookings.reset();
      stayWorkspace.reset();
      bookingReview.reset();
      bookingLifecycle.reset();
      transportForms.reset();
      transportProposals?.reset();
      editor.cancelEditor();
      creation.dispose();
      assignments.reset();
      calendar.reset();
      dayNotes.reset();
      expenseWorkspace?.reset();
      paymentWorkspace?.reset();
    },
  });
  function loadTrip(value: number | string) {
    return reads.load(value);
  }
  function hydrateTrip(value: number | string) {
    return reads.hydrate(value);
  }
  function refreshPlanner(value: number | string) {
    return reads.refresh(value);
  }
  const { packing, handlers } = createResourceHandlers(repo, reader, source, () => disposed, options);
  const handle = cohortHandler(() => disposed, bundle, reader, app, {
    ...handlers,
    lifecycle: createBookingLifecycleHandler(repo, {
      qualified: options.bookingLifecycle,
      nativeLifecycle: options.nativeLifecycle,
      source,
    }),
    governanceOriginal: createGovernanceOriginalHandler(repo, { qualified: options.governanceOriginals, source }),
    completePlanner: options.completePlanner,
  });
  function install() {
    if (installed || disposed) throw new Error('Planner cohort cannot be installed twice');
    const release = installCohortPorts({
      repo,
      reader,
      reads,
      taskWrites,
      packingWrites,
      governance,
      boundary,
      writers: {
        editor,
        creation,
        assignments,
        calendar,
        bookings,
        lifecycle: options.bookingLifecycleControls ? bookingLifecycle : undefined,
        reportError: options.reportError,
      },
      readPort: cohortReadPort(reads, coherentStays, { loadTrip, refreshPlanner, hydrateTrip }),
    });
    let releaseNotes: () => void;
    let releaseFiles = () => {};
    let releaseFileCommands = () => {};
    let releaseFileLifecycle = () => {};
    try {
      releaseNotes = installPlannerDayNotePort(dayNotes);
      if (fileUploads) releaseFiles = installPlannerFileUploadPort(fileUploads);
      if (fileCommands) releaseFileCommands = installPlannerFileCommandPort(fileCommands);
      if (fileLifecycle) releaseFileLifecycle = installPlannerFileLifecyclePort(fileLifecycle);
    } catch (error) {
      releaseFileLifecycle();
      releaseFileCommands();
      releaseFiles();
      releaseNotes?.();
      release();
      throw error;
    }
    const finish = withStayWriter(
      repo,
      source,
      reads,
      () => disposed,
      () => {
        releaseFileLifecycle();
        releaseFileCommands();
        fileCommands?.reset();
        releaseFiles();
        fileUploads?.reset();
        releaseNotes();
        dayNotes.reset();
        release();
      }
    );
    installed = true;
    return () => {
      if (!installed) return;
      installed = false;
      disposed = true;
      stayWorkspace.reset();
      bookingReview.reset();
      bookingLifecycle.reset();
      transportForms.reset();
      transportProposals?.reset();
      expenseWorkspace?.reset();
      paymentWorkspace?.reset();
      finish();
    };
  }
  return {
    dispose: () => {
      if (installed) throw new Error('Release the installed planner before disposing it');
      disposed = true;
      fileUploads?.reset();
      fileCommands?.reset();
      stayWorkspace.reset();
      bookingReview.reset();
      bookingLifecycle.reset();
      transportForms.reset();
      transportProposals?.reset();
      expenseWorkspace?.reset();
      paymentWorkspace?.reset();
      reads.cancel();
      reader.dispose();
    },
    packing,
    fileUploads,
    fileCommands,
    fileLifecycle,
    expenseWorkspace,
    tasks: taskWrites,
    packingWrites,
    packingCategoriesV2,
    packingCategoryAggregates,
    packingBags,
    governance,
    bookings,
    stayWorkspace,
    bookingReview,
    bookingLifecycle,
    transportForms,
    transportProposals,
    creation,
    assignments,
    calendar,
    handle,
    install,
    loadTrip,
    refreshPlanner,
    openTransportConversion: bookings.openTransportConversion.bind(bookings),
    hydrateNativeStay: reads.hydrateNativeStay.bind(reads),
    openEditor: (r: PlannerEditorRequest) => editor.openEditor(r),
    saveForm: (r: PlannerEditorRequest, d: Parameters<PlannerCohortEditor['saveForm']>[1]) => editor.saveForm(r, d),
    prepare: (r: PlannerEditorRequest, d: Parameters<PlannerCohortEditor['packet']>[1]) => editor.packet(r, d),
  };
}

function createResourceHandlers(
  repo: FamilyFrontendRepository,
  reader: ReturnType<typeof createPlannerViewReader>,
  source: () => string,
  disposed: () => boolean,
  options: {
    categoryMetadata?: boolean;
    categoryIdentity?: boolean;
    bagManagement?: boolean;
    transportConversion?: boolean;
    transportForms?: boolean;
  } = {}
) {
  const bookingReader = createPlannerBookingReader(
      repo,
      disposed,
      source,
      options.transportConversion === true || options.transportForms === true
    ),
    bookingHandler = createPlannerBookingHandler(repo, reader, bookingReader);
  const tasks = createPlannerTaskReader(repo, disposed, source);
  const taskReads = createPlannerTaskHandler(tasks),
    taskCommands = createTaskCommandHandler(repo, source, disposed);
  const taskHandler: FamilyHandler = async (request) => {
    const result = await taskCommands(request);
    return result === NOT_HANDLED ? taskReads(request) : result;
  };
  const packing = createPlannerPackingReader(
    repo,
    disposed,
    source,
    undefined,
    options.categoryIdentity
      ? createPackingCategoryV2Transport()
      : options.categoryMetadata
        ? createPackingCategoryTransport()
        : undefined,
    options.bagManagement
  );
  const packingReads = createPlannerPackingHandler(packing),
    packingCommands = createPackingCommandHandler(repo, source, disposed),
    packingGroups = createPackingGroupCommandHandler(repo, source, disposed),
    packingCategories = createPackingCategoryCommandHandler(repo, source, disposed),
    packingCategoriesV2 = createPackingCategoryV2CommandHandler(repo, source, disposed),
    aggregates = createPackingCategoryAggregateCommandHandler(repo, source, disposed),
    bags = createPackingBagCommandHandler(repo, source, disposed);
  const packingHandler: FamilyHandler = async (request) => {
    const bag = await bags(request);
    if (bag !== NOT_HANDLED) return bag;
    const aggregate = await aggregates(request);
    if (aggregate !== NOT_HANDLED) return aggregate;
    const v2 = await packingCategoriesV2(request);
    if (v2 !== NOT_HANDLED) return v2;
    const category = await packingCategories(request);
    if (category !== NOT_HANDLED) return category;
    const group = await packingGroups(request);
    if (group !== NOT_HANDLED) return group;
    const result = await packingCommands(request);
    return result === NOT_HANDLED ? packingReads(request) : result;
  };
  return { packing, handlers: { bookings: bookingHandler, tasks: taskHandler, packing: packingHandler } };
}

function installCohortPorts({
  repo,
  reader,
  reads,
  taskWrites,
  packingWrites,
  governance,
  boundary,
  writers,
  readPort,
}: {
  repo: FamilyFrontendRepository;
  reader: ReturnType<typeof createPlannerViewReader>;
  reads: PlannerCohortReads;
  taskWrites: PlannerCohortTasks;
  packingWrites: PlannerCohortPacking;
  governance: import('../../repo/plannerGovernancePort').PlannerGovernancePort & { reset: () => void };
  boundary: PlannerBoundaryOwner;
  writers: Parameters<typeof installCohortWrites>[0];
  readPort: Parameters<typeof installCohortReads>[0];
}) {
  const { editor, creation, assignments, calendar, bookings } = writers;
  const undoRead = installCohortReads(readPort);
  let undoWrites: () => void;
  try {
    undoWrites = installCohortWrites(writers);
  } catch (error) {
    undoRead();
    throw error;
  }
  let undoGovernance: () => void;
  try {
    undoGovernance = installPlannerGovernancePort(governance);
  } catch (error) {
    undoWrites();
    undoRead();
    throw error;
  }
  let undoTasks: () => void;
  try {
    undoTasks = installPlannerTaskPort(taskWrites);
  } catch (error) {
    undoGovernance();
    undoWrites();
    undoRead();
    throw error;
  }
  let undoPacking: () => void;
  try {
    undoPacking = installPlannerPackingPort(packingWrites);
  } catch (error) {
    undoTasks();
    undoGovernance();
    undoWrites();
    undoRead();
    throw error;
  }
  const undoController = repo.claimPlannerController();
  const undoRetention = installFamilyCommandRetention();
  let undoBoundary: () => void;
  try {
    undoBoundary = installPlannerBoundaryOwner(boundary);
  } catch (error) {
    undoRetention();
    undoController();
    undoPacking();
    undoTasks();
    undoGovernance();
    undoWrites();
    undoRead();
    throw error;
  }
  return () => {
    undoBoundary();
    taskWrites.reset();
    packingWrites.reset();
    undoPacking();
    undoTasks();
    bookings.reset();
    editor.cancelEditor();
    reads.cancel();
    creation.dispose();
    assignments.reset();
    calendar.reset();
    governance.reset();
    undoGovernance();
    undoController();
    undoRetention();
    undoWrites();
    undoRead();
    reader.dispose();
  };
}

function cohortExpenses(
  repo: FamilyFrontendRepository,
  options: Options,
  env: Omit<Parameters<typeof createPlannerExpenseWorkspacePort>[1], 'qualified'>
) {
  return options.expenseCommands && options.completePlanner
    ? createPlannerExpenseWorkspacePort(repo, {
        ...env,
        receiptCommands: options.receiptCommands,
        expenseBundles: options.expenseBundles,
        expenseFx: options.expenseFx,
        qualified: true,
      })
    : undefined;
}

function installCohortReads(
  reads: Pick<
    Parameters<typeof installPlannerReadPort>[0],
    'loadTrip' | 'refreshPlanner' | 'hydrateTrip' | 'stays' | 'currentStays' | 'reservations'
  >
) {
  return installPlannerReadPort(
    withOfflineTripReads({
      ...reads,
      budget: async (trip) => (await api.get(`/trips/${trip}/budget`)).data,
      members: async (trip) => (await api.get(`/trips/${trip}/members`)).data,
      packing: async (trip) => (await api.get(`/trips/${trip}/packing`)).data,
      reloadBudget: reads.hydrateTrip,
      reloadFiles: reads.hydrateTrip,
      reloadReservations: reads.hydrateTrip,
      reservations: reads.reservations ?? (async (trip) => (await api.get(`/trips/${trip}/reservations`)).data),
      places: async (trip, params) => (await api.get(`/trips/${trip}/places`, { params })).data,
      days: async (trip) => (await api.get(`/trips/${trip}/days`)).data,
      todos: async (trip) => (await api.get(`/trips/${trip}/todo`)).data,
    })
  );
}

function cohortHandler(
  isDisposed: () => boolean,
  bundle: ReturnType<typeof createPlannerBundle>,
  reader: ReturnType<typeof createPlannerViewReader>,
  app: FamilyHandler,
  resources: {
    bookings: FamilyHandler;
    tasks: FamilyHandler;
    packing: FamilyHandler;
    lifecycle: FamilyHandler;
    governanceOriginal: FamilyHandler;
    completePlanner?: boolean;
  }
): FamilyHandler {
  return async (request) => {
    if (isDisposed()) throw new FamilyApiError(409, 'planner_cohort_disposed', 'This planner session ended.');
    const m = request.pathname.match(/^\/trips\/([^/]+)\/bundle$/);
    if (m) {
      if (request.method !== 'GET' || request.query.size)
        throw new FamilyApiError(409, 'planner_bundle_read_only', 'Only a complete planner bundle read is supported.');
      return bundle(m[1], request.signal);
    }
    const paired = request.pathname.match(/^\/trips\/([^/]+)\/(reservations|accommodations)$/);
    if (paired && (resources.completePlanner || coherentStayQualificationEnabled()) && request.method === 'GET') {
      if (request.query.size)
        throw new FamilyApiError(400, 'coherent_full_read', 'Only complete paired reads are supported.');
      const result = await bundle(paired[1], request.signal);
      if (!result.familyStayProjection)
        throw new FamilyApiError(503, 'coherent_stays_unavailable', 'The qualified stay projection is unavailable.');
      return paired[2] === 'reservations'
        ? { reservations: result.reservations }
        : { accommodations: result.familyStayProjection?.accommodations };
    }
    if (
      request.method !== 'GET' &&
      /^\/trips\/[^/]+(?:\/|$)/.test(request.pathname) &&
      !/^\/trips\/[^/]+\/family\//.test(request.pathname)
    )
      throw new FamilyApiError(
        409,
        'planner_writer_not_cut_over',
        'This native writer is not connected to the planner cohort. Original work is retained.'
      );
    for (const handler of [
      resources.governanceOriginal,
      resources.lifecycle,
      resources.packing,
      resources.tasks,
      resources.bookings,
    ]) {
      const result = await handler(request);
      if (result !== NOT_HANDLED) return result;
    }
    const result = await reader.native(request);
    return result === NOT_HANDLED ? app(request) : result;
  };
}

function installCohortWrites({
  editor,
  creation,
  assignments,
  calendar,
  bookings,
  lifecycle,
  reportError,
}: {
  editor: PlannerCohortEditor;
  creation: PlannerCohortCreation;
  assignments: PlannerCohortAssignments;
  calendar: PlannerCohortCalendar;
  bookings: PlannerCohortBookings;
  lifecycle?: BookingLifecycleWorkspacePort;
  reportError: Options['reportError'];
}) {
  const undoEdit = installPlannerEditorPort({
    openEditor: (r) => editor.openEditor(r),
    saveForm: (r, d) => editor.saveForm(r, d),
    cancelEditor: () => editor.cancelEditor(),
    reportError: reportError,
    confirmEditor: (r) => editor.confirmEditor(r),
    selectedAssignment: (id) => editor.selectedAssignment(id),
  });
  let undoCreate: () => void;
  try {
    undoCreate = installPlannerCreationPort({
      beginForm: (c) => creation.beginForm(c),
      cancelForm: () => creation.cancelForm(),
      createForm: (c, d) => creation.createForm(c, d),
      assign: (t, d, p, i, s) => creation.assign(t, d, p, i, s),
      reportError: reportError,
    });
  } catch (error) {
    undoEdit();
    throw error;
  }
  let undoAssignment: () => void;
  try {
    undoAssignment = installPlannerAssignmentPort({
      execute: (r) => assignments.execute(r),
      bindUndo: (undo, days) => assignments.bindUndo(undo, days),
    });
  } catch (error) {
    undoCreate();
    undoEdit();
    throw error;
  }
  let undoCalendar: () => void;
  try {
    undoCalendar = installPlannerCalendarPort({
      prepareTrash: (t, d) => calendar.prepareTrash(t, d),
      prepareRemove: (t, d) => calendar.prepareRemove(t, d),
      remove: (t, d) => calendar.remove(t, d),
      insert: (t, p) => calendar.insert(t, p),
      reorder: (t, d) => calendar.reorder(t, d),
      rename: (t, d, v) => calendar.rename(t, d, v),
      append: (t, p) => calendar.append(t, p),
      extendTrip: (t, d) => calendar.extendTrip(t, d),
    });
  } catch (error) {
    undoAssignment();
    undoCreate();
    undoEdit();
    throw error;
  }
  let undoBooking: () => void;
  try {
    undoBooking = installPlannerBookingPort({
      ...(lifecycle ? { trash: lifecycle.requestTrash } : {}),
      unitMode: bookings.unitMode,
      proposalMode: bookings.proposalMode,
      hotelMode: bookings.hotelMode,
      conversionMode: bookings.conversionMode,
      openConversion: (request) => bookings.openConversion(request),
      open: (request) => bookings.open(request),
    });
  } catch (error) {
    undoCalendar();
    undoAssignment();
    undoCreate();
    undoEdit();
    throw error;
  }
  return () => {
    undoBooking();
    undoCalendar();
    undoAssignment();
    undoCreate();
    undoEdit();
  };
}

function cohortReadPort(
  reads: PlannerCohortReads,
  coherent: boolean,
  base: Pick<import('../../repo/plannerReadPort').PlannerReadPort, 'loadTrip' | 'refreshPlanner' | 'hydrateTrip'>
) {
  return {
    ...base,
    ...(coherent
      ? {
          stays: (trip: number | string) => reads.stays(trip),
          currentStays: (trip: number | string) => reads.currentStays(trip),
          reservations: async (trip: number | string) => ({ reservations: (await reads.stays(trip)).reservations }),
        }
      : {}),
  };
}

function cohortApplication(
  repo: FamilyFrontendRepository,
  app: FamilyHandler | undefined,
  disposed: () => boolean,
  source: () => string
) {
  return createPlannerApplicationReads(repo, app ?? createFamilyApplicationHandler(repo), disposed, source);
}
function cohortGovernance(
  repo: FamilyFrontendRepository,
  source: () => string,
  disposed: () => boolean,
  hydrate: (trip: string, guard: import('./plannerReadGuard').PlannerReadGuard) => Promise<void>,
  changeLayer: (trip: number | string) => Promise<void>
) {
  return new PlannerCohortGovernance(repo, { source, disposed, hydrate, changeLayer });
}

function withStayWriter(
  repo: FamilyFrontendRepository,
  source: () => string,
  reads: PlannerCohortReads,
  disposed: () => boolean,
  release: () => void
) {
  let releaseStay = () => {};
  try {
    if (nativeStayControlsQualificationEnabled())
      releaseStay = installPlannerStayWritePort(
        createNativeStayControls(repo, {
          source,
          disposed,
          confirmCurrent: (current, guard) => reads.hydrateNativeStay(current, guard),
        })
      );
    else if (nativeStayWriteQualificationEnabled())
      releaseStay = installPlannerStayWritePort(
        createNativeStayWriter(repo, {
          source,
          disposed,
          hydrate: (trip) => reads.hydrate(trip),
        })
      );
  } catch (error) {
    release();
    throw error;
  }
  return () => {
    releaseStay();
    release();
  };
}

function assertFileLifecycleConfiguration(options: Options) {
  if (options.fileLifecycle && (!options.fileCommands || !options.completePlanner))
    throw new FamilyApiError(
      409,
      'file_lifecycle_complete_read',
      'File Trash requires complete file metadata and planner reads.'
    );
}
