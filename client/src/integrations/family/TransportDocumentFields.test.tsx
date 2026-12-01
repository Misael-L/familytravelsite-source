import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { StrictMode, useState } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { richTransportFormDocument, transportFormDays } from '../../../tests/helpers/transportForm';
import { TransportDocumentFields } from './TransportDocumentFields';
import type { TransportFormCatalog } from './transportFormCatalog';
import { transportFormDocument, transportFormDraft, type TransportFormDay } from './transportFormDraft';
const submit = vi.fn(),
  catalog: TransportFormCatalog = {
    endpoints: [
      {
        name: 'Selected airport',
        code: 'NEW',
        latitude: 1.5,
        longitude: -2.5,
        source: { kind: 'airport', id: '80000000-0000-4000-8000-000000000001', observed_sha256: 'd'.repeat(64) },
      },
    ],
    carriers: [
      {
        name: 'Selected airline',
        source: { kind: 'airline', id: '80000000-0000-4000-8000-000000000002', observed_sha256: 'e'.repeat(64) },
      },
    ],
  };
function Editor({ days = transportFormDays, disabled = false }: { days?: TransportFormDay[]; disabled?: boolean }) {
  const [value, change] = useState(() => transportFormDraft(richTransportFormDocument())),
    [pending, routePending] = useState(false),
    [error, setError] = useState('');
  return (
    <form
      aria-label="Transport editor"
      onSubmit={(e) => {
        e.preventDefault();
        if (disabled || pending) return;
        try {
          submit(transportFormDocument(value, days));
          setError('');
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Invalid transport');
        }
      }}
    >
      <TransportDocumentFields
        value={value}
        days={days}
        catalog={catalog}
        disabled={disabled}
        change={change}
        routePending={routePending}
      />
      {error && <p role="alert">{error}</p>}
      <button type="submit" disabled={disabled || pending}>
        Save transport
      </button>
    </form>
  );
}
afterEach(() => {
  cleanup();
  submit.mockReset();
});
const open = () =>
  render(
    <StrictMode>
      <Editor />
    </StrictMode>
  );
const save = () => fireEvent.click(screen.getByRole('button', { name: 'Save transport' }));
const leg = (n: number) => within(screen.getByRole('group', { name: `Leg ${n}` }));
const stop = (n: number) => within(screen.getByRole('group', { name: `Stop ${n}` }));
it('the shared fields round-trip all saved facts unchanged under StrictMode', () => {
  open();
  save();
  expect(submit).toHaveBeenCalledWith(richTransportFormDocument());
  expect(screen.getByLabelText('Booking notes', { exact: true })).toHaveValue('');
});
it('changing a header note does not truncate clocks, source observations, coordinates or codes', () => {
  open();
  fireEvent.change(screen.getByLabelText('Booking notes', { exact: true }), { target: { value: 'New notes' } });
  save();
  const d = richTransportFormDocument();
  expect(submit.mock.calls[0][0]).toEqual({ ...d, header: { ...d.header, notes: 'New notes' } });
});
it('preserves exact fractional-second time text and distinct DST offsets', () => {
  open();
  const dep = within(leg(1).getByRole('group', { name: 'Departure' }));
  expect(dep.getByLabelText('Local time', { exact: true })).toHaveValue('01:30:00.123456');
  expect(dep.getByLabelText('UTC offset', { exact: true })).toHaveValue('-04:00');
  fireEvent.change(dep.getByLabelText('Local time', { exact: true }), { target: { value: '01:30:00.000001' } });
  save();
  expect(submit.mock.calls[0][0].schedule.legs[0].departure.local_time).toBe('01:30:00.000001');
  expect(submit.mock.calls[0][0].schedule.legs[0].arrival.utc_offset_seconds).toBe(-18000);
});
it('selects an undated Trip day without supplying a calendar date or offset', () => {
  open();
  const dep = within(leg(3).getByRole('group', { name: 'Departure' }));
  fireEvent.change(dep.getByLabelText('Date basis'), { target: { value: 'day' } });
  save();
  expect(submit.mock.calls[0][0].schedule.legs[2].departure).toEqual({
    date: { kind: 'day', day_id: transportFormDays[0].id, observed_civil_day: null },
    local_time: null,
    time_zone: null,
    utc_offset_seconds: null,
  });
});
it('requires complete local clock facts for an explicit offset instead of clearing the chosen offset', () => {
  open();
  const dep = within(leg(3).getByRole('group', { name: 'Departure' }));
  fireEvent.change(dep.getByLabelText('UTC offset'), { target: { value: '+02:00' } });
  save();
  expect(submit).not.toHaveBeenCalled();
  expect(dep.getByLabelText('UTC offset')).toHaveValue('+02:00');
  expect(screen.getByRole('alert')).toHaveTextContent('complete local date');
});
it('keeps observed source identity until a different catalog choice is explicitly selected', () => {
  open();
  expect(stop(1).getByLabelText('Stop source')).toHaveValue('current');
  fireEvent.change(stop(1).getByLabelText('Stop source'), { target: { value: 'pick:0' } });
  save();
  expect(submit.mock.calls[0][0].route.endpoints[0]).toMatchObject({
    name: 'Selected airport',
    latitude: 1.5,
    source: catalog.endpoints[0].source,
  });
  expect(submit.mock.calls[0][0].route.endpoints[0].id).toBe(richTransportFormDocument().route.endpoints[0].id);
});
it('requires explicit manual carrier selection when changing away from a linked airline', () => {
  open();
  fireEvent.change(screen.getByLabelText('Transport type'), { target: { value: 'train' } });
  save();
  expect(submit).not.toHaveBeenCalled();
  expect(leg(1).getByLabelText('Carrier source')).toHaveValue('current');
  fireEvent.change(leg(1).getByLabelText('Carrier source'), { target: { value: 'manual' } });
  save();
  expect(submit.mock.calls[0][0].header.type).toBe('train');
  expect(submit.mock.calls[0][0].route.legs[0].carrier_name).toBe('Synthetic carrier 1');
});
it('shows removed leg facts and gates submission until a structural route change is confirmed or cancelled', () => {
  open();
  fireEvent.click(screen.getByRole('button', { name: 'Add stop after 1' }));
  expect(screen.getByRole('button', { name: 'Save transport' })).toBeDisabled();
  expect(screen.getByRole('group', { name: 'Confirm route change' })).toHaveTextContent('01:30:00.123456');
  expect(screen.getByRole('group', { name: 'Confirm route change' })).toHaveTextContent('LEG-1');
  fireEvent.click(screen.getByRole('button', { name: 'Keep current route' }));
  save();
  expect(submit).toHaveBeenCalledWith(richTransportFormDocument());
});
it('confirmed insertion clears only replaced connections and preserves later leg details', () => {
  open();
  fireEvent.click(screen.getByRole('button', { name: 'Add stop after 1' }));
  fireEvent.click(screen.getByRole('button', { name: 'Confirm replacement of leg details' }));
  fireEvent.change(stop(2).getByLabelText('Stop name'), { target: { value: 'Added stop' } });
  save();
  expect(submit).toHaveBeenCalledTimes(1);
  const d = submit.mock.calls[0][0];
  expect(d.route.legs).toHaveLength(4);
  expect(d.schedule.legs[0].departure.local_time).toBeNull();
  expect(d.route.legs[2].confirmation_code).toBe('LEG-2');
  expect(d.schedule.legs[2]).toEqual(richTransportFormDocument().schedule.legs[1]);
});
it('shows a missing original day without choosing another day or saving stale data', () => {
  render(<Editor days={[]} />);
  expect(screen.getAllByRole('option', { name: 'Original day · no longer available' })).toHaveLength(2);
  save();
  expect(submit).not.toHaveBeenCalled();
  expect(screen.getByRole('alert')).toHaveTextContent('selected Trip day changed');
});
it('disabled fields and route controls cannot alter a frozen original', () => {
  render(<Editor disabled />);
  expect(screen.getByLabelText('Booking notes')).toBeDisabled();
  expect(stop(1).getByLabelText('Stop name')).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Add stop after 1' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Save transport' })).toBeDisabled();
});
