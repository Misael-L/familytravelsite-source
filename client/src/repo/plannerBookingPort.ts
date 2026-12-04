import type { BookingConversionContext } from '../integrations/family/bookingConversionContextContract';
import type { BookingConversionDraft } from '../integrations/family/bookingConversionDraft';
import type { HotelLocationContext } from '../integrations/family/hotelLocationUnitContract';
import type { TimedBookingContext } from '../integrations/family/timedBookingUnitContract';
import type { Accommodation, Place, Reservation } from '../types';
export type PlannerBookingRequest = {
  tripId: number | string;
  original: Reservation | null;
  /** Explicit create domain; edits remain bound to the original domain. */
  kind?: 'hotel' | 'ordinary';
  accommodations: Accommodation[];
  places: Pick<Place, 'id' | 'address'>[];
  withCheckInEnd: boolean;
  people?: readonly { id: number; username: string }[];
};
export type PlannerBookingSession = {
  save: (data: Record<string, unknown>, effects: readonly string[]) => Promise<Reservation>;
  unit?: {
    initialTravelers: number[];
    timing?: TimedBookingContext;
    hotel?: HotelLocationContext;
    publication: 'direct' | 'propose';
    save: (
      data: Record<string, unknown>,
      effects: readonly string[],
      travelers: readonly number[]
    ) => Promise<{ status: 'committed'; reservation: Reservation } | { status: 'proposed'; operationId: string }>;
  };
  close: () => void;
};
export type PlannerBookingConversionSession = {
  context: BookingConversionContext;
  people: readonly { person_id: string; label: string }[];
  save: (draft: BookingConversionDraft) => ReturnType<NonNullable<PlannerBookingSession['unit']>['save']>;
  close: () => void;
};
export type PlannerBookingPort = {
  /** Opens a retained lifecycle confirmation; never performs physical deletion. */
  trash?: (trip: number | string, reservation: number) => void;
  /** Opens complete observed proposal forms; it never grants direct mutations. */
  proposalMode?: boolean;
  conversionMode?: boolean;
  openConversion?: (request: PlannerBookingRequest) => Promise<PlannerBookingConversionSession>;
  unitMode?: boolean;
  hotelMode?: boolean;
  open: (request: PlannerBookingRequest) => Promise<PlannerBookingSession>;
};
let port: PlannerBookingPort | null = null;
export const currentPlannerBookingPort = () => port;
export function installPlannerBookingPort(next: PlannerBookingPort) {
  if (port) throw new Error('A planner booking port is already installed');
  port = next;
  return () => {
    if (port === next) port = null;
  };
}
/** Preserve parked native writers; form actions must use the observed session first. */
export function assertRawBookingSaveAllowed(latched = false) {
  if (latched || port) throw new Error('Open the booking form again before saving.');
}
export class BookingCompanionUnavailable extends Error {
  constructor() {
    super('Booking file and cost changes are not available in this planner session yet.');
    this.name = 'BookingCompanionUnavailable';
  }
}
export function assertBookingCompanionAllowed() {
  if (port) throw new BookingCompanionUnavailable();
}
