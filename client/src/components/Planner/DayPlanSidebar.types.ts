import type { TourListItem } from '@trek/shared';
import type { Accommodation, AssignmentsMap, Category, Day, Place, Reservation, RouteResult, Trip } from '../../types';
import type { DayAddControls } from '../../utils/dayAdd';
import type { DayDeleteQuestion } from '../../utils/dayImpactLines';
import type { ViasByDay } from '../../utils/dayRouteVias';
import type { TourStageStops } from '../Map/dayTourProjection';
import type { TourPlannedTimes } from '../Tours/tourPresentation';
import type { PlannedTransitLeg } from './transitLeg';

export interface DayPlanSidebarProps {
  tripId: number;
  trip: Trip;
  days: Day[];
  places: Place[];
  tourPlaceIds?: ReadonlySet<number>;
  plannedTourDurations?: ReadonlyMap<number, TourPlannedTimes & { tour?: TourListItem }>;
  /** MDT-02: where the stages of the trip's multi-day tours run, so a day holding one routes to that stage. */
  tourStageStops?: TourStageStops;
  categories: Category[];
  assignments: AssignmentsMap;
  selectedDayId: number | null;
  selectedPlaceId: number | null;
  selectedAssignmentId: number | null;
  onSelectDay: (dayId: number | null, skipFit?: boolean) => void;
  onPlaceClick: (placeId: number | null, assignmentId?: number | null) => void;
  onDayDetail: (day: Day | null) => void;
  accommodations?: Accommodation[];
  onReorder: (dayId: number, orderedIds: number[]) => void | Promise<void>;
  onReorderDays?: (orderedIds: number[]) => void;
  onAddDay?: (position?: number) => void;
  /** The planner's add controls, for the second "Add with date" button on a trip with dates. */
  dayAdd?: DayAddControls;
  /** Asks to delete a day from the reorder dialog; the planner owns the question. */
  onDeleteDay?: (dayId: number) => void;
  /** The open delete question, which the reorder dialog asks in place of its list. */
  deleteDayQuestion?: DayDeleteQuestion | null;
  /** Asks to take every place off a day (#2470); the planner owns the question. */
  onClearDay?: (dayId: number) => void;
  /** Renaming lives in the day-detail panel (#1065); the sidebar only forwards the prop. */
  onUpdateDayTitle: (dayId: number, title: string) => void;
  /** The day route is computed by the planner page itself; kept for the existing call sites. */
  onRouteCalculated: (route: RouteResult | null) => void;
  onAssignToDay: (placeId: number, dayId: number, position?: number) => void;
  /**
   * Moves a stop over from another day, at a row index of that day or at its end, and
   * keeps the vias drawn on that day on their legs. Without it the list moves the stop
   * in the store and leaves the vias as they are.
   */
  onMoveToDay?: (assignmentId: number, fromDayId: number, toDayId: number, position?: number) => Promise<void>;
  onRemoveAssignment: (dayId: number, assignmentId: number) => void;
  onEditPlace: (place: Place, assignmentId?: number) => void;
  onDeletePlace: (placeId: number) => void;
  reservations?: Reservation[];
  visibleConnectionIds?: number[];
  onToggleConnection?: (reservationId: number) => void;
  allConnectionsShown?: boolean;
  onToggleAllConnections?: () => void;
  externalTransportDetail?: Reservation | null;
  onExternalTransportDetailHandled?: () => void;
  onAddReservation: (dayId: number) => void;
  onNavigateToFiles?: () => void;
  routeShown?: boolean;
  routeProfile?: string;
  roadtripViasByDay?: ViasByDay;
  onToggleRoute?: () => void;
  onSetRouteProfile?: (profile: string) => void;
  onAddPlace?: () => void;
  onAddPlaceToDay?: (placeId: number, dayId: number) => void;
  /** Open the place form already pointed at this day, to create a new place there. */
  onCreatePlaceForDay?: (dayId: number) => void;
  onExpandedDaysChange?: (expandedDayIds: Set<number>) => void;
  /** `dayIds`: the days the step acts on, so deleting one of them drops it. */
  pushUndo?: (label: string, undoFn: () => Promise<void> | void, dayIds?: number[], placeIds?: number[]) => void;
  canUndo?: boolean;
  lastActionLabel?: string | null;
  onUndo?: () => void;
  onRouteRefresh?: () => void;
  onAddTransport?: (dayId: number) => void;
  /** Opens the day's details with the stay editor up, to add an accommodation from the day's "+". */
  onAddAccommodation?: (day: Day) => void;
  /** Opens the public-transit route search for a day (#1065). */
  onPlanTransit?: (dayId: number) => void;
  /**
   * Opens the public-transit search pre-filled for a single leg (#1281 follow-up):
   * the leg's origin and destination endpoints plus the origin's departure time,
   * so "public transport" becomes an option on any connector, not just the day header.
   * Between two city walks it carries what the search says of them (CW-08).
   */
  onPlanTransitLeg?: (leg: PlannedTransitLeg) => void;
  /** Opens the journey view for a saved transit entry (#1065). */
  onOpenTransit?: (reservation: Reservation) => void;
  onEditTransport?: (reservation: Reservation) => void;
  onEditReservation?: (reservation: Reservation) => void;
  /**
   * Shows a booking's detail. Given, a booking row and a rental pill open that
   * detail for every booking, transit included, and its Edit leads on to the
   * editor; without it they open what they always opened.
   */
  onOpenBooking?: (reservation: Reservation) => void;
  onAddBookingToAssignment?: (dayId: number, assignmentId: number) => void;
  initialScrollTop?: number;
  onScrollTopChange?: (top: number) => void;
  /** Mobile: show the route tools footer (Route toggle / Optimize / travel profile) on expanded days, since selecting a day closes the sheet */
  showRouteToolsWhenExpanded?: boolean;
  isMobile?: boolean;
}
