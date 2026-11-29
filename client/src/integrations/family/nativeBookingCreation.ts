import { bookingCreationCommand, type BookingCreationCommand } from './bookingCreationContract';
import { FamilyApiError } from './repository';
const fields = ['title', 'type', 'status', 'reservation_time', 'reservation_end_time', 'location', 'confirmation_number',
  'notes', 'url', 'assignment_id', 'accommodation_id', 'place_id', 'metadata', 'endpoints', 'needs_review'];
const plain = (value: unknown) => value !== null && typeof value === 'object' &&
  [Object.prototype, null].includes(Object.getPrototypeOf(value));
function refused(): never {
  throw new FamilyApiError(409, 'booking_create_companions', 'This save needs the complete clock, stay, location, traveler, file or cost writer. Nothing was saved.');
}
/** Complete shared desktop/phone payload -> explicit untimed header/date intent. */
export function nativeBookingCreation(data: Record<string, unknown>, effects: readonly string[]): BookingCreationCommand['booking'] {
  if (effects.length || !plain(data) || Object.keys(data).length !== fields.length || fields.some((k) => !Object.prototype.hasOwnProperty.call(data, k))) refused();
  for (const key of ['location', 'assignment_id', 'accommodation_id', 'place_id'])
    if (data[key] !== '' && data[key] !== null) refused();
  if (!plain(data.metadata) || Object.keys(data.metadata).length ||
    !Array.isArray(data.endpoints) || data.endpoints.length || data.needs_review !== false) refused();
  const date = (value: unknown) => {
    if (value === '' || value === null) return null;
    if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(value)) refused();
    return value;
  };
  const text = (value: unknown) => {
    if (value !== null && typeof value !== 'string') refused();
    return value === '' ? null : value;
  };
  const raw = {
    type: data.type, title: data.title, status: data.status,
    dates: { start_date: date(data.reservation_time), end_date: date(data.reservation_end_time) },
    confirmation_code: text(data.confirmation_number), notes: text(data.notes), url: text(data.url),
  };
  // Reuse the wire contract without manufacturing an operation or scope.
  return bookingCreationCommand.shape.booking.parse(raw);
}
