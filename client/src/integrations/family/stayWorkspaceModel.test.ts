import { describe, expect, it } from 'vitest';
import { stayTestId as id } from '../../../tests/helpers/familyStayManagement';
import { workspaceFixture } from '../../../tests/helpers/familyStayWorkspace';
import { stayDateLabel, stayDraft, stayDraftIntent, stayHotelChoices } from './stayWorkspaceModel';
describe('shared lodging form model', () => {
  it('starts a new stay with stable numbered days and no invented date', () => {
    const { choices } = workspaceFixture(),
      draft = stayDraft(choices),
      p = stayDraftIntent(draft, choices, 'create');
    expect(p).toMatchObject({
      stay: { dates: { kind: 'trip_days', arrival: { civil_day: null }, departure: { civil_day: null } } },
      booking: null,
    });
    expect(draft.arrivalDate).toBe('');
    expect(draft.departureDate).toBe('');
    expect(stayDraftIntent(draft, choices, 'create')).toEqual(p);
  });
  it('keeps independent booking dates, notes and confirmation values', () => {
    const { choices } = workspaceFixture(),
      draft = stayDraft(choices);
    Object.assign(draft, {
      newBooking: true,
      bookingTitle: 'Hotel',
      bookingStart: '2028-05-01',
      bookingEnd: '2028-05-02',
      notes: 'Stay only',
      bookingNotes: 'Hotel only',
      confirmation: 'ABC',
    });
    expect(stayDraftIntent(draft, choices, 'create')).toMatchObject({
      stay: { notes: 'Stay only', dates: { kind: 'trip_days' } },
      booking: {
        notes: 'Hotel only',
        confirmation_code: 'ABC',
        dates: { start_date: '2028-05-01', end_date: '2028-05-02' },
      },
    });
  });
  it('retains whole-second midnight and an explicit overnight window', () => {
    const { choices, row } = workspaceFixture();
    row.fields = {
      ...row.fields,
      check_in_time: '00:00:01',
      check_in_window_end: '02:00:59',
      check_in_window_end_day_offset: 1,
    };
    const d = stayDraft(choices, row);
    expect(stayDraftIntent(d, choices, 'save')).toMatchObject({
      payload: {
        target: { check_in_time: '00:00:01', check_in_window_end: '02:00:59', check_in_window_end_day_offset: 1 },
      },
    });
  });
  it.each(['save', 'restore'] as const)('keeps the original identity, day basis and all fields on %s', (action) => {
    const { choices, row } = workspaceFixture(),
      d = stayDraft(choices, row);
    expect(stayDraftIntent(d, choices, action)).toMatchObject({
      stay_id: row.calendar.stay_id,
      action,
      payload: {
        target: { id: row.calendar.stay_id, dates: row.calendar.dates, notes: row.fields.notes },
        booking: { kind: 'retain' },
      },
    });
  });
  it.each(['preserve', 'ensure', 'release'] as const)('requires an explicit %s arrival policy', (arrivalPolicy) => {
    const { choices, row } = workspaceFixture();
    expect(stayDraftIntent({ ...stayDraft(choices, row), arrivalPolicy }, choices, 'save')).toMatchObject({
      payload: { arrival: { policy: arrivalPolicy } },
    });
  });
  it.each(['', id(68)])('keeps the explicit hotel link selection %s', (hotel) => {
    const { choices, row } = workspaceFixture();
    expect(stayDraftIntent({ ...stayDraft(choices, row), hotel }, choices, 'save')).toMatchObject({
      payload: { booking: { kind: 'set', reservation_id: hotel || null } },
    });
  });
  it('keeps a civil stay off the Trip calendar without fabricating a day', () => {
    const { choices } = workspaceFixture(),
      d = {
        ...stayDraft(choices),
        basis: 'civil' as const,
        arrivalDate: '2028-02-29',
        departureDate: '2028-03-01',
        addArrival: false,
      };
    expect(stayDraftIntent(d, choices, 'create')).toMatchObject({
      stay: { dates: { kind: 'civil', arrival_date: '2028-02-29' } },
      arrival: null,
    });
    expect(() => stayDraftIntent({ ...d, addArrival: true }, choices, 'create')).toThrow('turn off Add arrival');
  });
  it('does not quietly correct a reversed retained numbered-day span', () => {
    const { choices, row } = workspaceFixture();
    const dates = row.calendar.dates;
    if (dates.kind !== 'trip_days') throw new Error('Numbered fixture required');
    row.calendar.dates = { ...dates, arrival: dates.departure, departure: dates.arrival };
    row.calendar.valid_order = false;
    const d = stayDraft(choices, row);
    expect(d.arrivalDay).toBe(dates.departure.id);
    expect(() => stayDraftIntent(d, choices, 'restore')).toThrow('arrival day');
    expect(
      stayDraftIntent({ ...d, arrivalDay: dates.arrival.id, departureDay: dates.departure.id }, choices, 'restore')
    ).toBeDefined();
  });
  it.each(['zone', 'window', 'overnight', 'reversed', 'missingDay'] as const)(
    'rejects an invalid %s choice before any command is prepared',
    (kind) => {
      const { choices } = workspaceFixture(),
        d = stayDraft(choices);
      if (kind === 'zone') d.zone = 'Unknown/Zone';
      if (kind === 'window') d.windowEnd = '02:00';
      if (kind === 'overnight') d.overnight = true;
      if (kind === 'reversed') {
        d.arrivalDay = choices.days[2].id;
        d.departureDay = choices.days[0].id;
      }
      if (kind === 'missingDay') d.arrivalDay = id(99);
      expect(() => stayDraftIntent(d, choices, 'create')).toThrow();
    }
  );
  it('offers matching active hotel reservations without stealing another stay link', () => {
    const { choices, row } = workspaceFixture();
    choices.hotels.push(
      { id: id(69), title: 'Other linked hotel', hotel_id: null, linked_stay_id: id(90) },
      { id: id(70), title: 'Own hotel', hotel_id: null, linked_stay_id: row.calendar.stay_id },
      { id: id(71), title: 'Catalog hotel', hotel_id: id(80), linked_stay_id: null }
    );
    expect(stayHotelChoices(stayDraft(choices, row), choices).map((h) => h.id)).toEqual([id(68), id(70)]);
    choices.locations[0].source = { kind: 'hotel', id: id(80) };
    expect(stayHotelChoices(stayDraft(choices, row), choices).map((h) => h.id)).toEqual([id(71)]);
  });
  it('labels an undated stay honestly', () => {
    const { row } = workspaceFixture();
    expect(stayDateLabel(row)).toContain('Dates not chosen');
  });
});
