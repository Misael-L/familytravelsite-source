import { stayCreationIntent } from '../../src/integrations/family/stayCreationContract';
import { stayManagementOriginal } from '../../src/integrations/family/stayManagementProtocol';
import { stayFixture } from './familyStays';
export const stayTestId = (n: number) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
export function stayWebsiteFixture() {
  const old = stayFixture(),
    s = old.context.observation.stay,
    scope = old.packet.command.scope;
  if (!s || !s.booking) throw new Error('Complete synthetic stay required');
  const intent = stayCreationIntent.parse({
    publication: 'direct',
    stay: {
      id: s.stay.id,
      location_id: s.location.id,
      dates: {
        kind: 'trip_days',
        arrival: { id: s.arrival_day_id, day_index: 1, civil_day: null },
        departure: { id: s.departure_day_id, day_index: 3, civil_day: null },
      },
      check_in_time: null,
      check_in_window_end: null,
      check_out_time: null,
      check_in_window_end_day_offset: 0,
      time_zone: null,
      notes: 'Lodging note',
    },
    booking: {
      id: s.booking.record.id,
      title: 'Independent hotel',
      status: 'pending',
      dates: { start_date: '2028-04-01', end_date: '2028-04-02' },
      notes: 'Booking note',
      confirmation_code: null,
      url: null,
    },
    arrival: { id: stayTestId(33), day_id: s.arrival_day_id },
  });
  const projection = {
    calendar: {
      format: 'family.stay-calendar.v1',
      trip_id: scope.trip_id,
      stay_id: intent.stay.id,
      trip_revision: 6,
      stay_revision: 2,
      active: true,
      dates: intent.stay.dates,
      valid_order: true,
    },
    location: s.location,
    fields: {
      check_in_time: null,
      check_in_window_end: null,
      check_out_time: null,
      check_in_window_end_day_offset: 0,
      time_zone: null,
      notes: intent.stay.notes,
    },
    booking: s.booking,
    arrival: null,
  };
  const createContext = {
    format: 'family.stay-create-context.v1',
    scope,
    observation: { trip_revision: 6, location_sha256: 'a'.repeat(64) },
    admission: { direct: true, propose: true },
    native_controls: false,
  };
  const changeContext = {
    format: 'family.stay-change-context.v1',
    scope,
    state: projection,
    selection: { location_id: s.location.id, booking: { kind: 'retain' } },
    observation: { trip_revision: 6, state_sha256: 'b'.repeat(64), selection_sha256: 'c'.repeat(64) },
    admission: { direct: true, propose: true },
    native_controls: false,
  };
  const packet = stayManagementOriginal.parse({
    format: 'family.stay-website-original.v1',
    source_url: old.packet.source_url,
    kind: 'create',
    command: {
      ...intent,
      format: 'family.stay-create.v1',
      scope,
      operation_id: stayTestId(30),
      observation: createContext.observation,
    },
  });
  const view = {
    format: 'family.stay-management-view.v1',
    scope,
    revision: 6,
    stays: [projection],
    creation_proposals: [],
    change_proposals: [],
    trash: { allowed: true, items: [], has_more: false, next_cursor: null },
    native_controls: false,
  };
  return { scope, intent, packet, projection, createContext, changeContext, view };
}
