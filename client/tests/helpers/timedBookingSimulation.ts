import type { BookingReviewWorkspaceView } from '../../src/integrations/family/bookingReviewWorkspaceContract';
import { bookingReviewWorkspaceView } from '../../src/integrations/family/bookingReviewWorkspaceContract';
import { bookingTimingDraftChoice, openingBookingTiming } from '../../src/integrations/family/bookingTimingDraft';
import { ordinaryBookingTimingArithmetic } from '../../src/integrations/family/ordinaryBookingTimingContract';
import type { OrdinaryBookingTimingState } from '../../src/integrations/family/ordinaryBookingTimingStateContract';
import type { TimedBookingContext } from '../../src/integrations/family/timedBookingUnitContract';
import wire from './fixtures/ordinaryBookingWebsite.json';
type Base = typeof wire.complete;
/** Synthetic response simulation only; real SQL/browser acceptance is a later gate. */
export function timedBookingSimulation(view: Base) {
  const states = new Map<string, OrdinaryBookingTimingState>();
  const legacy = new Set<string>();
  const days = () =>
    view.planner.state.days.map((d) => ({
      id: d.id,
      trip_id: view.scope.trip_id,
      day_index: d.day_index,
      civil_day: d.civil_day ?? null,
    }));
  const entry = (id: string) => ({
    reservation_id: id,
    timing: structuredClone(states.get(id) ?? null),
    legacy_original_retained: legacy.has(id),
  });
  const command = (c: typeof wire.proposal) => ({
    ...c,
    format: 'family.booking-unit.v3',
    observation: { ...c.observation, days_sha256: '3'.repeat(64) },
    booking: {
      ...c.booking,
      timing: {
        intent: {
          format: 'family.ordinary-booking-timing.v1',
          time_zone: 'UTC',
          start: { date: { kind: 'civil', value: '2027-04-01' }, local_time: '09:00:00.123456', utc_offset_seconds: 0 },
          end: { date: { kind: 'unspecified' }, local_time: null, utc_offset_seconds: null },
        },
        legacy_replacement_reason: null,
      },
    },
  });
  const review = (v: BookingReviewWorkspaceView) =>
    bookingReviewWorkspaceView.parse({
      ...v,
      format: 'family.booking-unit-review-view.v3',
      days: days(),
      proposals: v.proposals.map((q) => {
        const full = command({
          ...wire.proposal,
          operation_id: q.operation_id,
          reservation_id: q.intent.reservation_id,
          booking: q.intent.booking as typeof wire.proposal.booking,
        });
        return {
          ...q,
          protocol: 'family.booking-unit.v3',
          intent: {
            publication: 'propose',
            reservation_id: full.reservation_id,
            action: full.action,
            booking: full.booking,
            travelers: full.travelers,
          },
          own_original: q.own_original
            ? { ...command(q.own_original as typeof wire.proposal), scope: q.own_original.scope }
            : null,
        };
      }),
      current: v.current.map((c) => ({
        ...c,
        state: c.state
          ? {
              ...c.state,
              timing: entry(c.reservation_id).timing,
              legacy_original_retained: legacy.has(c.reservation_id),
            }
          : null,
      })),
    });
  function instant(value: string | null) {
    if (value === null) return null;
    const n = BigInt(value),
      seconds = n >= 0 ? n / 1000000n : (n - 999999n) / 1000000n;
    return (
      new Date(Number(seconds) * 1000).toISOString().slice(0, 19) +
      '.' +
      (n - seconds * 1000000n).toString().padStart(6, '0') +
      'Z'
    );
  }
  return {
    days,
    entry,
    command,
    review,
    complete: () => ({
      ...view,
      format: 'family.complete-planner-view.v4',
      booking_timings: view.transport.booking_view.bookings.map((r) => entry(r.record.id)),
    }),
    context: (
      c: ReturnType<typeof import('../../src/integrations/family/ordinaryBookingContract').ordinaryBookingContext.parse>
    ) => ({
      ...c,
      format: 'family.booking-unit-context.v3',
      days: days(),
      observation: { ...c.observation, days_sha256: '3'.repeat(64) },
      state: c.state
        ? { ...c.state, timing: entry(c.reservation_id).timing, legacy_original_retained: legacy.has(c.reservation_id) }
        : null,
    }),
    apply: (
      id: string,
      choice: {
        intent: Parameters<typeof ordinaryBookingTimingArithmetic>[0];
        legacy_replacement_reason?: string | null;
      }
    ) => {
      const row = view.transport.booking_view.bookings.find((r) => r.record.id === id);
      if (!row) throw Error('Missing synthetic booking');
      const derived = ordinaryBookingTimingArithmetic(choice.intent);
      const intent = choice.intent as OrdinaryBookingTimingState['intent'];
      if (choice.legacy_replacement_reason) legacy.add(id);
      states.set(id, {
        format: 'family.ordinary-booking-timing-state.v1',
        trip_id: view.scope.trip_id,
        reservation_id: id,
        revision: (states.get(id)?.revision ?? 0) + 1,
        intent: structuredClone(intent),
        derived,
      });
      Object.assign(row.record, {
        starts_at: instant(derived.start_utc_microseconds),
        ends_at: instant(derived.end_utc_microseconds),
        timing_kind: derived.timing_kind,
        time_zone: derived.time_zone,
        start_trip_day_id: null,
        end_trip_day_id: null,
      });
      for (const event of ['start', 'end'] as const) {
        const e = intent[event];
        if (e.date.kind === 'civil' || e.date.kind === 'unspecified' || e.utc_offset_seconds !== null)
          row.dates[`${event}_date`] = derived[`${event}_date`];
      }
    },
    draft: (context: TimedBookingContext) => openingBookingTiming(context),
    choice: bookingTimingDraftChoice,
  };
}
