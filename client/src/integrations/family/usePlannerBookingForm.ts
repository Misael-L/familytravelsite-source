import { useLayoutEffect, useRef, useState } from 'react';
import {
  BookingCompanionUnavailable,
  currentPlannerBookingPort,
  type PlannerBookingRequest,
  type PlannerBookingSession,
} from '../../repo/plannerBookingPort';
import { openingBookingTiming, type BookingTimingDraft } from './bookingTimingDraft';
import { openingHotelBooking, type HotelBookingDraft } from './hotelBookingDraft';
import type { HotelLocationContext } from './hotelLocationUnitContract';
import type { TimedBookingContext } from './timedBookingUnitContract';
type UnitOpening = {
  identity: string | null;
  ready: boolean;
  travelers?: number[];
  publication?: 'direct' | 'propose';
  timing?: { context: TimedBookingContext; draft: BookingTimingDraft };
  hotel?: { context: HotelLocationContext; draft: HotelBookingDraft };
};
function openedUnit(session: PlannerBookingSession, identity: string | null): UnitOpening {
  return {
    identity,
    ready: true,
    ...(session.unit
      ? {
          travelers: [...session.unit.initialTravelers],
          publication: session.unit.publication,
          ...(session.unit.hotel
            ? {
                hotel: { context: structuredClone(session.unit.hotel), draft: openingHotelBooking(session.unit.hotel) },
              }
            : {}),
          ...(session.unit.timing
            ? {
                timing: {
                  context: structuredClone(session.unit.timing),
                  draft: openingBookingTiming(session.unit.timing),
                },
              }
            : {}),
        }
      : {}),
  };
}
/** One opening owns original context, even if props refresh or the cohort is released. */
export function usePlannerBookingForm(open: boolean, request: PlannerBookingRequest) {
  const opening = useRef<{
    closed: boolean;
    task: Promise<PlannerBookingSession>;
    close: () => void;
    failure: unknown;
  } | null>(null);
  const controlled = useRef(false);
  const identity = open ? `${request.tripId}:${request.original?.id ?? `new-${request.kind ?? 'ordinary'}`}` : null;
  const [unitOpening, setUnitOpening] = useState<UnitOpening>({ identity, ready: false });
  // Reset only when the form opening changes; an old context must never seed a new opening.
  if (unitOpening.identity !== identity) setUnitOpening({ identity, ready: false });
  const current = unitOpening.identity === identity ? unitOpening : null;
  useLayoutEffect(() => {
    if (!open) return;
    const port = currentPlannerBookingPort();
    controlled.current = port !== null;
    if (!port) return;
    const task = port.open(structuredClone(request));
    const item = {
      closed: false,
      failure: null as unknown,
      task,
      close: () => {
        item.closed = true;
        void task.then(
          (s) => s.close(),
          () => {}
        );
      },
    };
    opening.current = item;
    void task.then(
      (session) => {
        if (!item.closed) setUnitOpening(openedUnit(session, identity));
      },
      (error) => {
        item.failure = error;
        if (!item.closed) setUnitOpening({ identity, ready: true });
      }
    ); // Save reports an opening refusal; never an unhandled background rejection.
    return () => {
      item.close();
      if (opening.current === item) opening.current = null;
    };
    // Exact opening-time options are intentional; background reads must not rebase typed edits.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [identity]);
  const guard = () => {
    if (controlled.current || currentPlannerBookingPort()) throw new BookingCompanionUnavailable();
  };
  return {
    hotelMode: currentPlannerBookingPort()?.hotelMode === true,
    active: () => controlled.current || currentPlannerBookingPort() !== null,
    loading: open && currentPlannerBookingPort()?.unitMode === true && current?.ready !== true,
    initialTravelers: current?.travelers,
    publication: current?.hotel?.draft.publication ?? current?.publication,
    hotel: current?.hotel,
    changeHotel: (draft: HotelBookingDraft) =>
      setUnitOpening((old) =>
        old.identity === identity && old.hotel ? { ...old, hotel: { ...old.hotel, draft } } : old
      ),
    timing: current?.timing,
    changeTiming: (draft: BookingTimingDraft) =>
      setUnitOpening((old) =>
        old.identity === identity && old.timing ? { ...old, timing: { ...old.timing, draft } } : old
      ),
    guard,
    report: (error: unknown, report: (message: string) => void, fallback: string) => {
      if (!controlled.current && !currentPlannerBookingPort()) throw error;
      report(error instanceof Error ? error.message : fallback);
    },
    close: () => opening.current?.close(),
    save: async (
      data: Record<string, unknown>,
      effects: readonly string[] | BookingFormEffects,
      selected?: readonly number[]
    ) => {
      const item = opening.current;
      if (!item || item.closed) throw new Error('Open the booking form again before saving.');
      if (item.failure) throw item.failure;
      const session = await item.task;
      if (item.closed) throw new Error('This booking form was closed.');
      const names = Array.isArray(effects) ? effects : formEffects(effects as BookingFormEffects);
      if (session.unit && !selected) throw new Error('Use the complete explicit traveler selection.');
      const complete = completeFormData(session, current, data);
      const saved = session.unit ? await session.unit.save(complete, names, selected) : await session.save(data, names);
      if (item.closed) throw new Error('This booking form was closed.');
      return saved;
    },
  };
}

function completeFormData(session: PlannerBookingSession, current: UnitOpening | null, data: Record<string, unknown>) {
  if (session.unit?.hotel) {
    if (!current?.hotel) throw new Error('Wait for the complete hotel details before saving.');
    return { ...data, family_hotel: structuredClone(current.hotel.draft) };
  }
  if (session.unit?.timing) {
    if (!current?.timing) throw new Error('Wait for the complete booking timing before saving.');
    return { ...data, family_timing: structuredClone(current.timing.draft) };
  }
  return data;
}

export type BookingFormEffects = { travelers: boolean; files: number; cost: unknown; importing: unknown };
function formEffects(effects: BookingFormEffects) {
  return Object.entries(effects)
    .filter(([, value]) => Boolean(value))
    .map(([key]) => key);
}
