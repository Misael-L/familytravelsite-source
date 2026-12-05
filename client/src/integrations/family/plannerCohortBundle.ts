import { createFileCommandReader } from './fileCommandView';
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
import { FamilyApiError, type FamilyFrontendRepository } from './repository';
import type { FamilyHandler } from './transport';

type StayProjection = Pick<
  import('../../repo/plannerReadPort').PlannerStayRead,
  'accommodations' | 'generation' | 'familyLodgings' | 'unplacedStayIds'
>;
type BundleOptions = {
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
  const complete = qualifiedCompleteReader(repo, disposed, options);
  const filesReader = options.fileCommands ? createFileCommandReader(repo, { source, disposed, lifecycle:options.fileLifecycle }) : null;
  const coherent =
    !complete && coherentStayQualificationEnabled() ? createCoherentPlannerBundle(repo, disposed, source) : null;
  const bookings = createPlannerBookingReader(repo, disposed, source, options.completeTransport === true);
  const tasks = createPlannerTaskReader(repo, disposed, source);
  const packingReader = bundlePackingReader(repo, disposed, options);
  return async (value: number | string, signal?: AbortSignal, inherited?: PlannerReadGuard) => {
    if (coherent) return {...await coherent(value, signal, inherited),familyFileWorkspace:null};
    const privateSession = captureReadSession();
    requireBundleConnection();
    const session = await repo.session(),
      trip = await repo.tripUuid(value),
      ids = (await repo.views()).ids,
      layer = repo.getLayer(trip),
      origin = source();
    return guardedPlannerRead(
      privateSession,
      { uuid: trip, native: ids.register('trip', trip) },
      () => new FamilyApiError(409, 'planner_local_work', 'Trip refresh is held to preserve local work.'),
      async (guard) => {
        const revision = watchBundleRevision(repo, trip);
        const combined = complete?.read(trip, signal, guard);
        const viewTask = combined?.then((value) => value.planner) ?? reader.read(trip, layer, signal, guard);
        try {
          const get = bundleGet(app, trip, signal);
          const observedFiles = readBundleFiles(filesReader, trip, () => get('files'));
          const [view, header, packing, todo, budget, reservations, files, members, categories, tags] =
            await Promise.all([
              viewTask,
              repo.tripHeader(trip),
              packingReader.read(trip, signal, guard),
              tasks.read(trip, signal, guard),
              get('budget'),
              combined?.then((value) => value.booking) ?? bookings.read(trip, signal),
              observedFiles.files,
              get('members'),
              repo.categories(),
              app({ method: 'GET', pathname: '/tags', query: new URLSearchParams(), body: undefined, signal }),
            ]);
          const fence = async () => {
            await checkBundleContext(
              repo,
              { session, trip, ids, layer, origin },
              {
                disposed,
                source,
                invalidated: revision.invalidated,
                signal,
              }
            );
            await observedFiles.fence();
            await todo.fence();
            await packing.fence();
            await reservations.fence();
            await guard.check();
          };
          await fence();
          assertBundleHeader(header,trip,session.familyId);
          assertBookingCalendar(reservations.packet, view.state);
          const [fileLocations, current] = await Promise.all([observedFiles.locations(view.state.trip_revision), combined]);
          const related = reconcilePlannerResources(
            {
              packingItems: packing.items,
              todoItems: todo.items, // Already checked and projected from the canonical task packet.
              budgetItems: resource(budget, 'items', budgetItemSchema.passthrough()),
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
          const result = checkedBundleResult({
            familyStayProjection: current?.stays as StayProjection | undefined,
            familyFileWorkspace: await observedFiles.workspace(),
            ...resourceSnapshots(todo, packing),
            trip: tripCalendarHeader(header, ids, view.state.trip_revision),
            days: view.state.native.days,
            places: view.state.native.places,
            ...related,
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
function watchBundleRevision(repo: FamilyFrontendRepository, trip: string) {
  let invalidated = false;
  const unsubscribe = repo.subscribe(id => { if (id === trip) invalidated = true; });
  return { invalidated: () => invalidated, unsubscribe };
}
function readBundleFiles(reader: ReturnType<typeof createFileCommandReader> | null, trip: string, fallback: () => Promise<unknown>) {
  if (!reader) return { files: fallback(), fence: async () => {}, workspace:async()=>null, locations: async (_revision: number) => undefined };
  const observed = reader(trip);
  return {
    files: observed.then(v => ({files: v.files})),
    workspace:async()=>(await observed).workspace??null,
    fence: async () => (await observed).fence(),
    locations: async (revision: number) => {
      const result = await observed;
      if (result.view.trip_revision !== revision) throw new FamilyApiError(409, 'planner_bundle_changed', 'File and planner observations changed.');
      return new Map(result.files.map(f => [f.id, new Set(f.linked_place_ids ?? [])]));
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

function assertBundleHeader<T extends {id:string;family_id:string}>(header:T|null|undefined,trip:string,family:string):asserts header is T{
 if(!header||header.id!==trip||header.family_id!==family)throw new FamilyApiError(403,'planner_bundle_scope','Trip header scope is unavailable.');
}
