import type { ImportNativeContext, ImportNativeDraft, ImportNativePayload } from './importNativeDraftContract';

export function nativeDraftDays(c: ImportNativeContext) {
  return (c.kind === 'transport' ? c.days : c.context.days).map((d) => ({
    id: d.id,
    day_index: d.day_index,
    civil_day: d.civil_day ?? null,
  }));
}
/** Draft text may be incomplete. Chosen identities must still come from the current observed Trip. */
export function assertNativeDraftReferences(payload: ImportNativePayload, c: ImportNativeContext) {
  if (payload.kind !== c.kind) throw new Error('The retained draft belongs to another native domain.');
  const days = nativeDraftDays(c);
  const clock = (v: { date?: { kind: string; day_id?: string; observed_civil_day?: string | null } }) => {
    if (!v.date) throw new Error('Use the complete editable clock shape.');
    if (v.date.kind === 'day' && !days.some((d) => d.id === v.date.day_id && d.civil_day === v.date.observed_civil_day))
      throw new Error('A selected Trip day changed. Review that date choice explicitly.');
  };
  if (payload.kind === 'transport' || payload.kind === 'transport_proposal') {
    if (payload.kind === 'transport_proposal') {
      if (c.kind !== 'transport_proposal' || !c.context.admission[payload.publication])
        throw new Error('Choose a currently allowed transport publication.');
      if (payload.travelers.some((id) => !c.context.roster.includes(id)))
        throw new Error('Choose current Trip travelers.');
    }
    for (const l of payload.document.schedule.legs) {
      clock(l.departure);
      clock(l.arrival);
    }
    return;
  }
  if (c.kind === 'transport' || c.kind === 'transport_proposal')
    throw new Error('Use the matching native creation context.');
  if (payload.travelers.some((id) => !c.context.roster.includes(id)))
    throw new Error('A selected traveler is not in the current Family roster.');
  const location = (id: string | null, newId?: string) => {
    if (
      id &&
      id !== newId &&
      !c.context.references.locations.some((l) => l.id === id && !l.deleted_at && !l.source_archived)
    )
      throw new Error('Choose a current Trip location. No location match was guessed.');
  };
  if (payload.kind === 'ordinary') {
    clock(payload.timing.start);
    clock(payload.timing.end);
    location(payload.venue.location_id);
    if (
      payload.venue.visit_id &&
      !c.context.references.visits.some((v) => v.id === payload.venue.visit_id && !v.deleted_at)
    )
      throw new Error('Choose a current Trip stop.');
  } else {
    if (c.kind !== 'hotel') throw new Error('Use the complete native hotel context.');
    assertHotelReferences(payload.hotel, c, location, days);
  }
}
export function assertNativeDraftIds(before: ImportNativePayload, after: ImportNativePayload) {
  if (before.kind !== after.kind) throw new Error('Changing the draft domain needs a separate explicit review.');
  if (
    (before.kind === 'transport' || before.kind === 'transport_proposal') &&
    (after.kind === 'transport' || after.kind === 'transport_proposal') &&
    before.document.reservation_id !== after.document.reservation_id
  )
    throw new Error('The retained draft reservation identity changed.');
  if (
    before.kind === 'hotel' &&
    after.kind === 'hotel' &&
    ['new_stay_id', 'new_arrival_id', 'new_location_id'].some(
      (k) => before.hotel[k as keyof typeof before.hotel] !== after.hotel[k as keyof typeof after.hotel]
    )
  )
    throw new Error('The retained hotel child identities changed.');
}
export function changedHotelDraftDays(previous: ImportNativeDraft, c: ImportNativeContext) {
  if (previous.payload.kind !== 'hotel' || previous.payload.hotel.date_kind !== 'trip_days') return [];
  const selected = [previous.payload.hotel.arrival_day_id, previous.payload.hotel.departure_day_id].filter(Boolean),
    now = nativeDraftDays(c);
  return [
    ...new Set(
      selected.filter(
        (id) => previous.calendar.find((d) => d.id === id)?.civil_day !== now.find((d) => d.id === id)?.civil_day
      )
    ),
  ].sort();
}

function assertHotelReferences(
  h: Extract<ImportNativePayload, { kind: 'hotel' }>['hotel'],
  c: Extract<ImportNativeContext, { kind: 'hotel' }>,
  location: (id: string | null, newId?: string) => void,
  days: ReturnType<typeof nativeDraftDays>
) {
  const newId = h.location_action === 'create_manual' ? h.new_location_id : undefined;
  location(h.venue_location_id, newId);
  location(h.stay_location_id, newId);
  if (['link', 'update'].includes(h.stay_action) && !c.context.stays.some((s) => s.calendar.stay_id === h.stay_id))
    throw new Error('Choose a current Trip stay.');
  for (const id of [h.arrival_day_id, h.departure_day_id])
    if (id && !days.some((d) => d.id === id)) throw new Error('Choose a current Trip stay day.');
  if (!c.context.admission[h.publication]) throw new Error('This publication choice is no longer available.');
  if (h.stay_action !== 'retain' && !c.context.stay_admission[h.publication])
    throw new Error('This stay publication choice is not available.');
  if (h.location_action !== 'retain' && !c.context.location_admission[h.publication])
    throw new Error('This location publication choice is not available.');
}
