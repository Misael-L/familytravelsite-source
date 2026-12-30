export const id = (n) =>
  "af339000-0000-4000-8000-" + String(n).padStart(12, "0");
/** @type {import('../functions/_shared/newTripProtocol.ts').NewTripScope} */
export const scope = {
  version: 1,
  layer: "proposal",
  family_id: id(1),
  user_id: id(2),
  person_id: id(3),
  session_id: id(4),
};
/** @param {any} [cover] @returns {any} */
export function command(cover = { kind: "none" }) {
  return {
    format: "family.new-trip-command.v1",
    operation_id: id(5),
    scope: { ...scope },
    fields: {
      name: "Exact proposal 東京",
      notes: "Notes\nCréatrice",
      start_date: null,
      end_date: null,
      day_count: 7,
      country_ids: [id(6)],
      place_ids: [id(7)],
      traveler_person_ids: [id(3)],
      primary_country_id: id(6),
      occasion: "trip",
      reminder_days: 3,
      currency_code: "EUR",
    },
    cover: structuredClone(cover),
  };
}
/** @param {any} [c] @returns {any} */
export function ack(c = command()) {
  return {
    format: "family.new-trip-ack.v1",
    operation_id: c.operation_id,
    family_id: c.scope.family_id,
    status: "committed",
    trip_id: id(8),
    proposal_id: id(9),
    revision_after: 1,
    original_session_id: c.scope.session_id,
    calendar: {
      start_date: null,
      end_date: null,
      day_count: c.fields.day_count,
      currency_code: c.fields.currency_code,
    },
    cover: structuredClone(c.cover),
    read_current_required: true,
  };
}
export function image() {
  const b = new Uint8Array(83);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return b;
}
/** @param {any} [c] @returns {any} */
export function coverAck(c = command()) {
  return {
    format: "family.new-trip-cover-ack.v1",
    operation_id: c.operation_id,
    trip_id: id(8),
    status: "applied",
    file_id: id(10),
    revision_after: 2,
    original_session_id: c.scope.session_id,
    read_current_required: true,
  };
}
