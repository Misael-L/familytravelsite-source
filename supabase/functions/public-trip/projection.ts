import { unsplashImageUrlValid } from "../_shared/externalPhoto.ts";
/** Fixed public wire contract, shared by the Edge boundary and the guest reader.
 * No authenticated bundle, arbitrary JSON extension or caller-supplied projection.
 */
type Check = (v: unknown) => boolean;
export type PublicFlag =
  | "share_map"
  | "share_bookings"
  | "share_packing"
  | "share_budget"
  | "share_collab"
  | "share_travel_only"
  | "share_hide_images";
export type PublicMedia = { kind: "cover" | "location"; id: string };
export type PublicRow = Record<string, unknown>;
export interface PublicExternalCover {
  provider: "unsplash";
  photo_id: string;
  image_url: string;
  author_name: string;
  author_username: string;
}
export interface PublicTripDocument {
  format: "family.public-trip.v1" | "family.public-trip.v2";
  trip: {
    id: string;
    title: string;
    start_at: string | null;
    end_at: string | null;
    currency_code: string | null;
    cover_media: PublicMedia | null;
    cover_external?: PublicExternalCover | null;
  };
  permissions: Record<PublicFlag, boolean>;
  sections: Record<Section, PublicRow[]>;
}
export const PUBLIC_JSON_MAX = 4194304;
export const PUBLIC_IMAGE_MAX = 1048576;
export const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
export const record = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v);
export const exact = (
  v: unknown,
  keys: readonly string[],
): v is Record<string, unknown> =>
  record(v) &&
  Object.keys(v).length === keys.length &&
  keys.every((k) => Object.prototype.hasOwnProperty.call(v, k));
const text: Check = (v) => typeof v === "string" && v.length <= 100000;
const number: Check = (v) => typeof v === "number" && Number.isFinite(v);
const integer: Check = (v) => number(v) && Number.isSafeInteger(v);
const positive: Check = (v) => integer(v) && (v as number) > 0;
const bool: Check = (v) => typeof v === "boolean";
const uuid: Check = (v) => typeof v === "string" && UUID.test(v);
const nullable =
  (check: Check): Check =>
  (v) =>
    v === null || check(v);
const date: Check = (v) =>
  typeof v === "string" &&
  /^\d{4}-\d{2}-\d{2}$/.test(v) &&
  Number.isFinite(Date.parse(v + "T00:00:00Z")) &&
  new Date(v + "T00:00:00Z").toISOString().slice(0, 10) === v;
const instant: Check = (v) =>
  typeof v === "string" &&
  /^\d{4}-\d{2}-\d{2}T/.test(v) &&
  Number.isFinite(Date.parse(v));
const clock: Check = (v) =>
  typeof v === "string" &&
  /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d(\.\d{1,6})?)?$/.test(v);
const currency: Check = (v) => typeof v === "string" && /^[A-Z]{3}$/.test(v);
const decimal: Check = (v) =>
  typeof v === "string" && /^-?\d+(\.\d+)?$/.test(v) && v.length <= 80;
const money: Check = (v) =>
  typeof v === "string" &&
  /^-?(0|[1-9]\d{0,18})$/.test(v) &&
  BigInt(v) >= -9223372036854775808n &&
  BigInt(v) <= 9223372036854775807n;
const shape =
  (schema: Record<string, Check>): Check =>
  (v) =>
    exact(v, Object.keys(schema)) &&
    Object.entries(schema).every(([k, check]) => check(v[k]));
const media = (kind: "cover" | "location"): Check =>
  shape({ kind: (v) => v === kind, id: uuid });
const rows = {
  days: shape({
    id: uuid,
    day_index: positive,
    civil_day: nullable(date),
    title: nullable(text),
  }),
  locations: shape({
    id: uuid,
    name: text,
    description: nullable(text),
    latitude: nullable(number),
    longitude: nullable(number),
    address: nullable(text),
    website: nullable(text),
    phone: nullable(text),
    category: nullable(
      shape({ name: text, color: nullable(text), icon: nullable(text) }),
    ),
    media: nullable(media("location")),
  }),
  visits: shape({
    id: uuid,
    day_id: nullable(uuid),
    location_id: nullable(uuid),
    activity: text,
    sort_order: number,
    notes: nullable(text),
    timing_kind: (v) => ["legacy", "untimed", "timed"].includes(String(v)),
    starts_at: nullable(instant),
    ends_at: nullable(instant),
    time_zone: nullable(text),
    duration_minutes: nullable(number),
  }),
  day_notes: shape({
    id: uuid,
    day_id: uuid,
    body: text,
    detail: nullable(text),
    color: nullable(text),
    icon: nullable(text),
    sort_order: number,
  }),
  bookings: shape({
    id: uuid,
    type: text,
    status: text,
    title: text,
    start_day_id: nullable(uuid),
    end_day_id: nullable(uuid),
    starts_at: nullable(instant),
    ends_at: nullable(instant),
    timing_kind: text,
    time_zone: nullable(text),
    start_date: nullable(date),
    end_date: nullable(date),
    notes: nullable(text),
  }),
  booking_endpoints: shape({
    id: uuid,
    reservation_id: uuid,
    role: (v) => ["from", "to", "stop"].includes(String(v)),
    sequence: integer,
    name: text,
    code: nullable(text),
    latitude: nullable(number),
    longitude: nullable(number),
    time_zone: nullable(text),
    local_date: nullable(date),
    local_time: nullable(clock),
  }),
  booking_events: shape({
    reservation_id: uuid,
    event_kind: text,
    date_kind: text,
    day_id: nullable(uuid),
    local_time: nullable(clock),
    utc_offset_seconds: nullable(integer),
    time_zone: text,
  }),
  stays: shape({
    id: uuid,
    name: text,
    address: nullable(text),
    location_id: nullable(uuid),
    arrival_date: nullable(date),
    departure_date: nullable(date),
    arrival_day_id: nullable(uuid),
    departure_day_id: nullable(uuid),
    check_in_time: nullable(clock),
    check_in_window_end: nullable(clock),
    check_out_time: nullable(clock),
    check_in_window_end_day_offset: nullable(integer),
    time_zone: nullable(text),
  }),
  packing: shape({
    id: uuid,
    name: text,
    quantity: positive,
    packed_quantity: nullable(integer),
    checked: bool,
    category: nullable(text),
    sort_order: integer,
  }),
  budget: shape({
    id: uuid,
    name: text,
    category: text,
    total_minor: money,
    currency_code: currency,
    currency_minor_unit: (v) =>
      integer(v) && (v as number) >= 0 && (v as number) <= 4,
    exchange_rate: nullable(decimal),
    sort_order: integer,
  }),
  discussion: shape({
    id: uuid,
    author_name: text,
    body: text,
    created_at: instant,
  }),
};
export type Section = keyof typeof rows;
const flagNames: PublicFlag[] = [
  "share_map",
  "share_bookings",
  "share_packing",
  "share_budget",
  "share_collab",
  "share_travel_only",
  "share_hide_images",
];
const travel = new Set([
  "flight",
  "train",
  "bus",
  "car",
  "taxi",
  "bicycle",
  "cruise",
  "ferry",
  "cable_car",
  "transit",
  "transport_other",
  "hotel",
]);
function require(v: unknown): asserts v {
  if (!v) throw Error("Invalid public Trip document");
}
const publicExternalCover: Check = (v) =>
  exact(v, [
    "provider",
    "photo_id",
    "image_url",
    "author_name",
    "author_username",
  ]) &&
  v.provider === "unsplash" &&
  typeof v.photo_id === "string" &&
  /^[A-Za-z0-9_-]{1,64}$/.test(v.photo_id) &&
  typeof v.author_username === "string" &&
  /^[A-Za-z0-9_-]{1,64}$/.test(v.author_username) &&
  typeof v.author_name === "string" &&
  !!v.author_name.trim() &&
  new TextEncoder().encode(v.author_name).length <= 512 &&
  !/[\u0000-\u001f\u007f-\u009f]/.test(v.author_name) &&
  unsplashImageUrlValid(v.image_url);
export function parsePublicTrip(v: unknown): PublicTripDocument {
  require(
    exact(v, ["format", "trip", "permissions", "sections"]) &&
      ["family.public-trip.v1", "family.public-trip.v2"].includes(
        String(v.format),
      ),
  );
  require(
    shape({
      id: uuid,
      title: text,
      start_at: nullable(instant),
      end_at: nullable(instant),
      currency_code: nullable(currency),
      cover_media: nullable(media("cover")),
      ...(v.format === "family.public-trip.v2"
        ? { cover_external: nullable(publicExternalCover) }
        : {}),
    })(v.trip),
  );
  require(
    exact(v.permissions, flagNames) && Object.values(v.permissions).every(bool),
  );
  require(exact(v.sections, Object.keys(rows)));
  let count = 0;
  for (const [name, check] of Object.entries(rows)) {
    const items = v.sections[name];
    require(
      Array.isArray(items) &&
        items.length <= (name === "days" ? 3660 : 2000) &&
        items.every(check),
    );
    count += items.length;
    const identities = items.map((r: PublicRow) =>
      name === "booking_events" ? `${r.reservation_id}:${r.event_kind}` : r.id,
    );
    require(new Set(identities).size === identities.length);
  }
  require(count <= 18000);
  const d = v as unknown as PublicTripDocument,
    p = d.permissions,
    s = d.sections;
  const ids = (section: Section) => new Set(s[section].map((r) => r.id));
  const days = ids("days"),
    locations = ids("locations"),
    bookings = ids("bookings");
  const empty = (sections: Section[]) =>
    sections.every((k) => s[k].length === 0);
  require(p.share_map || empty(["days", "locations", "visits", "day_notes"]));
  require(
    p.share_bookings ||
      empty(["bookings", "booking_endpoints", "booking_events"]),
  );
  require(p.share_packing || empty(["packing"]));
  require(p.share_budget || empty(["budget"]));
  require(p.share_collab || empty(["discussion"]));
  require(p.share_map || p.share_bookings || empty(["stays"]));
  require(
    !p.share_travel_only ||
      (empty(["visits", "day_notes"]) &&
        s.bookings.every((r) => travel.has(String(r.type)))),
  );
  const stayLocations = new Set(s.stays.map((r) => r.location_id));
  for (const r of s.locations) {
    require((r.latitude === null) === (r.longitude === null));
    require(
      r.latitude === null ||
        (Number(r.latitude) >= -90 &&
          Number(r.latitude) <= 90 &&
          Number(r.longitude) >= -180 &&
          Number(r.longitude) <= 180),
    );
    require(!p.share_travel_only || stayLocations.has(r.id));
    require(!r.media || (r.media as PublicMedia).id === r.id);
    require(!p.share_hide_images || r.media === null);
  }
  for (const r of s.visits)
    require(
      (r.day_id === null || days.has(r.day_id)) &&
        (r.location_id === null || locations.has(r.location_id)),
    );
  for (const r of s.day_notes) require(days.has(r.day_id));
  for (const r of [...s.booking_endpoints, ...s.booking_events])
    require(bookings.has(r.reservation_id));
  for (const r of s.stays) {
    require(
      p.share_map ? locations.has(r.location_id) : r.location_id === null,
    );
    require(
      p.share_bookings ||
        [
          r.address,
          r.check_in_time,
          r.check_in_window_end,
          r.check_out_time,
          r.check_in_window_end_day_offset,
        ].every((x) => x === null),
    );
  }
  require(!d.trip.cover_media || d.trip.cover_media.id === d.trip.id);
  require(
    !p.share_hide_images ||
      (d.trip.cover_media === null && !d.trip.cover_external),
  );
  require(!d.trip.cover_external || d.trip.cover_media === null);
  return d;
}
export function revision(v: unknown): v is string {
  return (
    typeof v === "string" &&
    /^[1-9]\d{0,18}$/.test(v) &&
    BigInt(v) <= 9223372036854775807n
  );
}
