import {
  budgetItemSchema,
  categorySchema,
  reservationSchema,
  tagSchema,
  tripFileSchema,
  tripMemberSchema,
} from '@trek/shared';
import { z } from 'zod';
import { isEffectivelyOffline } from '../../sync/networkMode';
import { captureReadSession } from '../../sync/readSession';
import type { Category, Tag } from '../../types';
import type { BookingLifecycleSnapshot } from './bookingLifecycleReadContract';
import { createCoherentPlannerBundle } from './coherentPlannerBundle';
import { coherentStayQualificationEnabled } from './coherentStayQualification';
import { bookingTravelerPresentation } from './completePlannerProjection';
import { createCompletePlannerReader } from './completePlannerRead';
import { projectExactExpenses } from './exactExpenseProjection';
import { projectExpenseFxExpenses } from './expenseFxPublication';
import { expenseFxRecoveryQualificationEnabled } from './expenseFxQualification';
import { createFamilyExpenseFxReader } from './expenseFxRead';
import { createFamilyExpenseDisplayReader } from './expenseRead';
import { expenseCommandQualificationEnabled } from './expenseReadQualification';
import { createFileCommandReader } from './fileCommandView';
import { retainedOrdinaryBookingLinks } from './ordinaryBookingRelations';
import { createPackingCategoryTransport } from './packingCategoryTransport';
import { createPackingCategoryV2Transport } from './packingCategoryV2Transport';
import { projectPlannerBookingLifecycle } from './plannerBookingLifecycleProjection';
import { assertBookingCalendar, createPlannerBookingReader } from './plannerBookings';
import { reconcilePlannerResources } from './plannerCohortRelations';
import { captureCompleteTrip, completeTripCapture, retireRefusedCompleteTrip } from './plannerCompleteCapture';
import { createPlannerPackingReader } from './plannerPacking';
import { guardedPlannerRead, type PlannerReadGuard } from './plannerReadGuard';
import { createPlannerTaskReader } from './plannerTasks';
import type { createPlannerViewReader } from './plannerView';
import { projectReceiptExpenses } from './receiptCurrentPublication';
import { createFamilyReceiptExpenseReader } from './receiptRead';
import { receiptRecoveryQualificationEnabled } from './receiptRecoverySession';
import { FamilyApiError, type FamilyFrontendRepository } from './repository';
import { projectSettlementExpenses } from './settlementProjection';
import { prepareFamilyCosts } from './settlementPublication';
import { createFamilySettlementReader, settlementReadQualificationEnabled } from './settlementRead';
import type { FamilyHandler } from './transport';
import { projectTripPeople, projectTripPeopleRoster } from './tripPeopleContract';
import { createTripPeopleSnapshotReader } from './tripPeopleRead';
import { tripPeopleReadSelected } from './tripPeopleReadQualification';
import { checkedTripBundlePeople } from './tripBundlePeople';

type StayProjection = Pick<
  import('../../repo/plannerReadPort').PlannerStayRead,
  'accommodations' | 'generation' | 'familyLodgings' | 'unplacedStayIds'
>;
type BundleOptions = {
  expenseBundles?: boolean;
  expenseFx?: boolean;
  payments?: boolean;
  expenseCommands?: boolean;
  receiptCommands?: boolean;
  fileCommands?: boolean;
  fileLifecycle?: boolean;
  source: () => string;
  categoryMetadata?: boolean;
  categoryIdentity?: boolean;
  bagManagement?: boolean;
  completeTransport?: boolean;
  completePlanner?: boolean;
  /** Explicit local allocation-read qualification; no default website admission. */
  bookingAllocations?: boolean;
  ordinaryBookings?: boolean;
  timedBookingRead?: boolean;
  hotelBookingRead?: boolean;
  bookingConversionRead?: boolean;
  bookingLifecycleRead?: boolean;
  nativeLifecycle?: boolean;
};
function qualifiedCompleteReader(repo: FamilyFrontendRepository, disposed: () => boolean, options: BundleOptions) {
  if (options.bookingLifecycleRead && (!options.completePlanner || !options.bookingConversionRead))
    throw new FamilyApiError(
      409,
      'booking_lifecycle_read_required',
      'Booking Trash requires the complete conversion read.'
    );
  if (options.bookingConversionRead && (!options.hotelBookingRead || !options.completePlanner))
    throw new FamilyApiError(
      409,
      'booking_conversion_read_required',
      'Conversions require the complete hotel/timing read.'
    );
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
    options.timedBookingRead &&
    (!options.completePlanner || !options.ordinaryBookings || !options.bookingAllocations)
  )
    throw new FamilyApiError(
      409,
      'timed_booking_read_required',
      'Timing facts require the complete ordinary booking read.'
    );
  if (options.bookingAllocations && !options.completePlanner)
    throw new FamilyApiError(409, 'booking_allocations_read', 'Booking allocations require the complete planner read.');
  return options.completePlanner
    ? createCompletePlannerReader(repo, disposed, options.source, options.bookingAllocations, {
        ordinaryBookings: options.ordinaryBookings,
        timedBookingRead: options.timedBookingRead,
        hotelBookingRead: options.hotelBookingRead,
        bookingConversionRead: options.bookingConversionRead,
        bookingLifecycleRead: options.bookingLifecycleRead,
        nativeLifecycle: options.nativeLifecycle,
      })
    : null;
}
function bookingMemberResources(reservations: unknown, members: unknown, lifecycle?: BookingLifecycleSnapshot) {
  const people = resource(members, 'members', tripMemberSchema.passthrough());
  return {
    reservations: bookingTravelerPresentation(
      [
        ...resource(reservations, 'reservations', reservationSchema.passthrough()),
        ...(lifecycle?.retainedReservations ?? []),
      ],
      people
    ),
    members: people,
  };
}
/** Planner pool/days/visits come from one checked view. Ancillary tabs remain separate authenticated reads. */
export function createPlannerBundle(
  repo: FamilyFrontendRepository,
  reader: ReturnType<typeof createPlannerViewReader>,
  app: FamilyHandler,
  disposed: () => boolean,
  sourceOrOptions: (() => string) | BundleOptions
) {
  const options = typeof sourceOrOptions === 'function' ? { source: sourceOrOptions } : sourceOrOptions;
  const source = options.source;
  if (!options.payments && options.expenseCommands && !expenseCommandQualificationEnabled())
    throw new FamilyApiError(503, 'expense_recovery_unqualified', 'Expense recovery is not qualified for this source.');
  if (
    !options.payments &&
    options.receiptCommands &&
    (!options.expenseCommands ||
      !options.completePlanner ||
      !options.fileCommands ||
      !receiptRecoveryQualificationEnabled())
  )
    throw new FamilyApiError(
      503,
      'receipt_bundle_unqualified',
      'Receipts require the qualified complete financial and Files read.'
    );
  if (
    !options.payments &&
    options.expenseFx &&
    (!options.receiptCommands ||
      !options.expenseBundles ||
      !options.completePlanner ||
      !options.fileCommands ||
      !expenseFxRecoveryQualificationEnabled())
  )
    throw new FamilyApiError(
      503,
      'expense_fx_bundle_unqualified',
      'FX requires the qualified complete financial and Files read.'
    );
  if (options.payments && (!options.completePlanner || !options.fileCommands || !settlementReadQualificationEnabled()))
    throw new FamilyApiError(
      503,
      'settlement_read_unqualified',
      'Complete financial reads are not qualified for this source.'
    );
  const expenseReader = options.payments
    ? createFamilySettlementReader(repo, { source })
    : options.expenseFx
      ? createFamilyExpenseFxReader(repo, { source })
      : options.receiptCommands
        ? createFamilyReceiptExpenseReader(repo, { source })
        : options.expenseCommands
          ? createFamilyExpenseDisplayReader(repo, { source })
          : null;
  const complete = qualifiedCompleteReader(repo, disposed, options);
  const filesReader = options.fileCommands
    ? createFileCommandReader(repo, { source, disposed, lifecycle: options.fileLifecycle })
    : null;
  const coherent =
    !complete && coherentStayQualificationEnabled() ? createCoherentPlannerBundle(repo, disposed, source) : null;
  const bookings = createPlannerBookingReader(repo, disposed, source, options.completeTransport === true);
  const tasks = createPlannerTaskReader(repo, disposed, source);
  const packingReader = bundlePackingReader(repo, disposed, options);
  return async (value: number | string, signal?: AbortSignal, inherited?: PlannerReadGuard) => {
    if (coherent)
      return { ...(await coherent(value, signal, inherited)), familyFileWorkspace: null, familyCosts: null };
    const privateSession = captureReadSession();
    requireBundleConnection();
    const session = await repo.session(),
      trip = await repo.tripUuid(value),
      ids = (await repo.views()).ids,
      layer = repo.getLayer(trip),
      origin = source();
    return guardedPlannerRead(
      privateSession,
      {
        uuid: trip,
        native: ids.register('trip', trip),
        blockUploads: options.expenseBundles === true || options.payments === true,
        blockImports: options.payments === true,
      },
      () => new FamilyApiError(409, 'planner_local_work', 'Trip refresh is held to preserve local work.'),
      async (guard) => {
        const revision = watchBundleRevision(repo, trip);
        const combined = complete?.read(trip, signal, guard);
        const viewTask = combined?.then((value) => value.planner) ?? reader.read(trip, layer, signal, guard);
        try {
          const get = bundleGet(app, trip, signal);
          const financialTask = expenseReader ? expenseReader(trip, signal) : Promise.resolve(null);
          const observedFiles = readBundleFiles(filesReader, trip, () => get('files'));
          const peopleTask = tripPeopleReadSelected() ? createTripPeopleSnapshotReader(repo)(trip) : null;
          const [view, header, packing, todo, budget, reservations, files, members, categories, tags, financial] =
            await Promise.all([
              viewTask,
              repo.tripHeader(trip),
              packingReader.read(trip, signal, guard),
              tasks.read(trip, signal, guard),
              expenseReader ? Promise.resolve(null) : get('budget'),
              combined?.then((value) => value.booking) ?? bookings.read(trip, signal),
              observedFiles.files,
              peopleTask !== null
                ? peopleTask.then((p) => ({
                    ...projectTripPeople(p.value, (id) => ids.register('person', id)),
                    members: projectTripPeopleRoster(p.value, (id) => ids.register('person', id)),
                  }))
                : get('members'),
              repo.categories(),
              app({ method: 'GET', pathname: '/tags', query: new URLSearchParams(), body: undefined, signal }),
              financialTask,
            ]);
          const fence = combineBundleFences(
            () =>
              checkBundleContext(
                repo,
                { session, trip, ids, layer, origin },
                { disposed, source, invalidated: revision.invalidated, signal }
              ),
            [
              async () => {
                const people = await peopleTask;
                await people?.fence();
              },
              () => financial?.fence() ?? Promise.resolve(),
              observedFiles.fence,
              todo.fence,
              packing.fence,
              reservations.fence,
              () => guard.check(),
            ]
          );
          await fence();
          assertBundleHeader(header, trip, session.familyId);
          assertFinancialBundleRead(financial, view.state.trip_revision, header.currency);
          assertBookingCalendar(reservations.packet, view.state);
          const people = await peopleTask;
          // Bind the opening header to this same planner/people revision before
          // starting later work. A settled header is never evidence of freshness.
          if (people) checkedTripBundlePeople(header, people.value, view.state.trip_revision, session,
            (person) => ids.register('person', person));
          const [fileLocations, current] = await Promise.all([
            observedFiles.locations(view.state.trip_revision),
            combined,
          ]);
          const related = reconcilePlannerResources(
            {
              packingItems: packing.items,
              todoItems: todo.items, // Already checked and projected from the canonical task packet.
              budgetItems: financialBudgetRows(budget, financial, await repo.views(), fileRows(files)),
              ...bookingMemberResources(reservations, members, current?.lifecycle),
              files: fileRows(files),
              categories: resource(categories, 'categories', categorySchema) as Category[],
              tags: resource(tags, 'tags', tagSchema.passthrough()) as Tag[],
            },
            view.state,
            ids,
            retainedOrdinaryBookingLinks(current?.view, ids),
            fileLocations
          );
          // The header read includes signing/enrichment awaits. Re-read after all
          // companions, so a remote header/ownership change cannot publish a mixed bundle.
          if (people) repo.retireTripHeaderRead(trip);
          const latestHeader = people ? await repo.tripHeader(trip) : header;
          const canonicalPeople = people
            ? checkedTripBundlePeople(latestHeader, people.value, view.state.trip_revision, session,
                (person) => ids.register('person', person))
            : null;
          await fence();
          const result = checkedBundleResult({
            ...(financial ? { familyExpenseSnapshot: financial.snapshot } : {}),
            familyCosts:
              financial && 'settlement' in financial
                ? prepareFamilyCosts(financial.settlement, await repo.views(), related.members)
                : null,
            familyStayProjection: current?.stays as StayProjection | undefined,
            familyFileWorkspace: await observedFiles.workspace(),
            ...resourceSnapshots(todo, packing),
            trip: { ...tripCalendarHeader(latestHeader, ids, view.state.trip_revision),
              ...(canonicalPeople ? canonicalPeople.ownership : {}) },
            days: view.state.native.days,
            places: view.state.native.places,
            ...related,
            ...(canonicalPeople ? {
              members: canonicalPeople.members,
              familyTripPeopleSnapshot: canonicalPeople.familyTripPeopleSnapshot,
            } : {}),
            ...projectPlannerBookingLifecycle(current?.lifecycle, related.reservations, ids),
          });
          if (!complete)
            await captureCompleteTrip({
              capture: view[completeTripCapture],
              source: origin,
              header,
              tasks: todo.packet,
              packing: packing.packet,
              ...(packing.categoryPacket ? { packingCategories: packing.categoryPacket } : {}),
              booking: reservations.packet,
              tags: related.tags ?? [],
              fence,
            });
          await fence();
          return result;
        } catch (error) {
          await retireRefusedCompleteTrip(viewTask, error);
          throw error;
        } finally {
          revision.unsubscribe();
        }
      },
      inherited
    );
  };
}
type FinancialRead =
  | Awaited<ReturnType<ReturnType<typeof createFamilySettlementReader>>>
  | Awaited<ReturnType<ReturnType<typeof createFamilyExpenseFxReader>>>
  | Awaited<ReturnType<ReturnType<typeof createFamilyExpenseDisplayReader>>>
  | Awaited<ReturnType<ReturnType<typeof createFamilyReceiptExpenseReader>>>;
function combineBundleFences(owner: () => Promise<void>, fences: Array<() => Promise<void>>) {
  return async () => {
    await owner();
    for (const fence of fences) await fence();
  };
}
function assertFinancialBundleRead(financial: FinancialRead | null, revision: number, currency: string) {
  if (
    financial &&
    (financial.snapshot.trip_revision !== revision || (financial.snapshot.trip_currency_code ?? 'USD') !== currency)
  )
    throw new FamilyApiError(409, 'planner_bundle_changed', 'The complete planner and expenses changed between reads.');
}
function financialBudgetRows(
  budget: unknown,
  financial: FinancialRead | null,
  views: Awaited<ReturnType<FamilyFrontendRepository['views']>>,
  files: ReturnType<typeof fileRows>
) {
  if (financial && 'settlement' in financial) return projectSettlementExpenses(financial.snapshot, views, files);
  if (financial?.snapshot.format === 'family.expense-snapshot.v3')
    return projectExpenseFxExpenses(financial.snapshot, views, files);
  if (financial?.snapshot.format === 'family.expense-snapshot.v2')
    return projectReceiptExpenses(financial.snapshot, views, files);
  return financial
    ? projectExactExpenses(financial.snapshot, views)
    : resource(budget, 'items', budgetItemSchema.passthrough());
}
function watchBundleRevision(repo: FamilyFrontendRepository, trip: string) {
  let invalidated = false;
  const unsubscribe = repo.subscribe((id) => {
    if (id === trip) invalidated = true;
  });
  return { invalidated: () => invalidated, unsubscribe };
}
function readBundleFiles(
  reader: ReturnType<typeof createFileCommandReader> | null,
  trip: string,
  fallback: () => Promise<unknown>
) {
  if (!reader)
    return {
      files: fallback(),
      fence: async () => {},
      workspace: async () => null,
      locations: async (_revision: number) => undefined,
    };
  const observed = reader(trip);
  return {
    files: observed.then((v) => ({ files: v.files })),
    workspace: async () => (await observed).workspace ?? null,
    fence: async () => (await observed).fence(),
    locations: async (revision: number) => {
      const result = await observed;
      if (result.view.trip_revision !== revision)
        throw new FamilyApiError(409, 'planner_bundle_changed', 'File and planner observations changed.');
      return new Map(result.files.map((f) => [f.id, new Set(f.linked_place_ids ?? [])]));
    },
  };
}
function checkedBundleResult<T>(result: T): T {
  if (new TextEncoder().encode(JSON.stringify(result)).byteLength > 16777216)
    throw new FamilyApiError(502, 'planner_bundle_too_large', 'The full Trip bundle exceeds its bound.');
  return result;
}
function idsTrip(
  header: NonNullable<Awaited<ReturnType<FamilyFrontendRepository['readers']['trips']['fetchTripById']>>>,
  ids: import('./identity').FamilyIdentityRegistry
) {
  // Zero means no native Nest creator; Family permissions remain authoritative.
  return {
    ...header,
    user_id: 0,
    id: ids.register('trip', header.id),
    is_owner: header.is_owner ?? 0,
    family_uuid: header.id,
    hub_members: header.hub_members?.map((m) => ({ ...m, id: ids.register('person', m.personId) })),
  };
}
function resource<T>(value: unknown, key: string, schema: z.ZodType<T>): T[] {
  const parsed = z.object({ [key]: z.array(schema).max(10000) }).safeParse(value);
  if (!parsed.success)
    throw new FamilyApiError(502, 'planner_bundle_resource', 'A required Trip resource returned an invalid response.');
  return parsed.data[key];
}

function fileRows(files: unknown) {
  return resource(files, 'files', tripFileSchema.passthrough()).map((f) => ({
    ...f,
    mime_type: f.mime_type ?? '',
    created_at: f.created_at ?? '',
    starred: f.starred ?? undefined,
    reservation_title: f.reservation_title ?? undefined,
  }));
}

async function checkBundleContext(
  repo: FamilyFrontendRepository,
  original: {
    session: import('./repository').FamilySession;
    trip: string;
    ids: import('./identity').FamilyIdentityRegistry;
    layer: import('./plannerViewContract').PlannerLayer;
    origin: string;
  },
  current: { disposed: () => boolean; source: () => string; invalidated: () => boolean; signal?: AbortSignal }
) {
  const session = await repo.session();
  if (current.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
  if (
    current.disposed() ||
    current.source() !== original.origin ||
    current.invalidated() ||
    original.ids !== (await repo.views()).ids ||
    session.userId !== original.session.userId ||
    session.familyId !== original.session.familyId ||
    session.personId !== original.session.personId ||
    repo.getLayer(original.trip) !== original.layer
  )
    throw new FamilyApiError(
      409,
      'planner_bundle_changed',
      'The original Trip/Family/layer changed before the bundle completed.'
    );
}

function tripCalendarHeader(
  header: Parameters<typeof idsTrip>[0],
  ids: Parameters<typeof idsTrip>[1],
  revision: number
) {
  return {
    ...idsTrip(header, ids),
    family_calendar: {
      trip_revision: revision,
      start_date: header.start_date ?? null,
      end_date: header.end_date ?? null,
    },
  };
}

function requireBundleConnection() {
  if (isEffectivelyOffline())
    throw new FamilyApiError(
      503,
      'planner_full_load_needs_connection',
      'A complete Trip reload needs a connection; scoped planner refresh can use its current cache.'
    );
}

function bundlePackingReader(
  repo: FamilyFrontendRepository,
  disposed: () => boolean,
  options: { source: () => string; categoryMetadata?: boolean; categoryIdentity?: boolean; bagManagement?: boolean }
) {
  return createPlannerPackingReader(
    repo,
    disposed,
    options.source,
    undefined,
    options.categoryIdentity
      ? createPackingCategoryV2Transport()
      : options.categoryMetadata
        ? createPackingCategoryTransport()
        : undefined,
    options.bagManagement
  );
}
function bundleGet(app: FamilyHandler, trip: string, signal?: AbortSignal) {
  return (suffix: string) =>
    app({ method: 'GET', pathname: `/trips/${trip}/${suffix}`, query: new URLSearchParams(), body: undefined, signal });
}

function packingProjection(packing: Awaited<ReturnType<ReturnType<typeof createPlannerPackingReader>['read']>>) {
  return {
    items: packing.items,
    bags: packing.bags,
    assignees: packing.assignees,
    ...(packing.categoryViews ? { categoryViews: packing.categoryViews } : {}),
  };
}

function resourceSnapshots(
  todo: Awaited<ReturnType<ReturnType<typeof createPlannerTaskReader>['read']>>,
  packing: Parameters<typeof packingProjection>[0]
) {
  return {
    familyTaskSnapshot: todo.packet,
    familyPackingSnapshot: packing.packet,
    ...(packing.categoryPacket ? { familyPackingCategorySnapshot: packing.categoryPacket } : {}),
    familyPackingProjection: packingProjection(packing),
  };
}

function assertBundleHeader<T extends { id: string; family_id: string }>(
  header: T | null | undefined,
  trip: string,
  family: string
): asserts header is T {
  if (!header || header.id !== trip || header.family_id !== family)
    throw new FamilyApiError(403, 'planner_bundle_scope', 'Trip header scope is unavailable.');
}
