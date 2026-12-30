// Exact schema337 creation protocol, shared by the typed client and binary Edge.
// Validation is not authority: every operation still passes current SQL checks.
export type NewTripScope = {
  version: 1;
  layer: "proposal";
  family_id: string;
  user_id: string;
  person_id: string;
  session_id: string;
};
export type NewTripCover =
  | { kind: "none" }
  | { kind: "external"; fact_id: string; fact_sha256: string }
  | { kind: "upload"; sha256: string; mime_type: string; byte_size: number };
export type NewTripFields = {
  name: string;
  notes: string | null;
  start_date: string | null;
  end_date: string | null;
  day_count: number;
  country_ids: string[];
  place_ids: string[];
  traveler_person_ids: string[];
  primary_country_id: string;
  occasion: "trip" | "vacation" | "weekend" | "other";
  reminder_days: number;
  currency_code: string;
};
export type NewTripCommand = {
  format: "family.new-trip-command.v1";
  operation_id: string;
  scope: NewTripScope;
  fields: NewTripFields;
  cover: NewTripCover;
};
export type NewTripAck = {
  format: "family.new-trip-ack.v1";
  operation_id: string;
  family_id: string;
  status: "committed" | "cancelled";
  trip_id: string | null;
  proposal_id: string | null;
  revision_after: number | null;
  original_session_id: string;
  calendar: {
    start_date: string | null;
    end_date: string | null;
    day_count: number;
    currency_code: string;
  } | null;
  cover: NewTripCover;
  read_current_required: true;
};
export type NewTripCoverAck = {
  format: "family.new-trip-cover-ack.v1";
  operation_id: string;
  trip_id: string;
  status: "applied" | "cancelled";
  file_id: string | null;
  revision_after: number | null;
  original_session_id: string;
  read_current_required: true;
};
export type Row = Record<string, unknown>;
export const NEW_TRIP_COMMAND_MAX_BYTES = 262144;
export const NEW_TRIP_FRAME_MAX_BYTES = 270336;
export const NEW_TRIP_UPLOAD_TYPE =
  "application/vnd.family.new-trip-cover-upload.v1";
export const NEW_TRIP_IMAGE_EXTENSIONS: Record<string, string> = Object.freeze({
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/gif": "gif",
  "image/webp": "webp",
  "image/avif": "avif",
});
export function newTripFailure() {
  return Error("Invalid exact New Trip protocol");
}
export function requireNewTrip(ok: unknown): asserts ok {
  if (!ok) throw newTripFailure();
}
export function exactNewTrip(value: unknown, keys: string[]): value is Row {
  return (
    !!value &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    Object.keys(value).length === keys.length &&
    keys.every((k) => Object.prototype.hasOwnProperty.call(value, k))
  );
}
export function newTripId(v: unknown): v is string {
  return (
    typeof v === "string" &&
    /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(v)
  );
}
const hash = (v: unknown): v is string =>
  typeof v === "string" && /^[0-9a-f]{64}$/.test(v);
const integer = (v: unknown, min: number, max: number): v is number =>
  typeof v === "number" && Number.isSafeInteger(v) && v >= min && v <= max;
const text = (v: unknown): v is string =>
  typeof v === "string" &&
  !v.includes("\0") &&
  new TextDecoder().decode(new TextEncoder().encode(v)) === v;
const bytes = (v: string) => new TextEncoder().encode(v).length;
function day(v: unknown): v is string {
  return (
    typeof v === "string" &&
    /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(v) &&
    v.slice(0, 4) !== "0000" &&
    Number.isFinite(Date.parse(v + "T00:00:00Z")) &&
    new Date(v + "T00:00:00Z").toISOString().slice(0, 10) === v
  );
}
function shift(v: string, n: number) {
  const d = new Date(v + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  const s = d.toISOString().slice(0, 10);
  requireNewTrip(day(s));
  return s;
}
function ids(v: unknown, min: number, max: number): v is string[] {
  return (
    Array.isArray(v) &&
    v.length >= min &&
    v.length <= max &&
    v.every((x, i) => newTripId(x) && (i === 0 || v[i - 1] < x))
  );
}
function freeze<T>(v: T): T {
  if (v && typeof v === "object") {
    Object.values(v).forEach(freeze);
    Object.freeze(v);
  }
  return v;
}
export function parseNewTripScope(raw: unknown): NewTripScope {
  raw = structuredClone(raw);
  requireNewTrip(
    exactNewTrip(raw, [
      "version",
      "layer",
      "family_id",
      "user_id",
      "person_id",
      "session_id",
    ]) &&
      raw.version === 1 &&
      raw.layer === "proposal" &&
      [raw.family_id, raw.user_id, raw.person_id, raw.session_id].every(
        newTripId,
      ),
  );
  return freeze(structuredClone(raw)) as NewTripScope;
}
export function sameNewTripScope(
  a: NewTripScope,
  b: NewTripScope,
  successor = false,
) {
  return (
    a.family_id === b.family_id &&
    a.user_id === b.user_id &&
    a.person_id === b.person_id &&
    (successor || a.session_id === b.session_id)
  );
}
export function parseNewTripCommand(raw: unknown): NewTripCommand {
  raw = structuredClone(raw);
  requireNewTrip(
    exactNewTrip(raw, ["format", "operation_id", "scope", "fields", "cover"]) &&
      raw.format === "family.new-trip-command.v1" &&
      newTripId(raw.operation_id),
  );
  const scope = parseNewTripScope(raw.scope),
    f = raw.fields,
    c = raw.cover;
  requireNewTrip(
    exactNewTrip(f, [
      "name",
      "notes",
      "start_date",
      "end_date",
      "day_count",
      "country_ids",
      "place_ids",
      "traveler_person_ids",
      "primary_country_id",
      "occasion",
      "reminder_days",
      "currency_code",
    ]) &&
      text(f.name) &&
      bytes(f.name) >= 1 &&
      bytes(f.name) <= 2000 &&
      f.name === f.name.replace(/^ +| +$/g, "") &&
      (f.notes === null || (text(f.notes) && bytes(f.notes) <= 100000)) &&
      integer(f.day_count, 1, 3660) &&
      integer(f.reminder_days, 0, 30) &&
      ["trip", "vacation", "weekend", "other"].includes(f.occasion as string) &&
      typeof f.currency_code === "string" &&
      /^[A-Z]{3}$/.test(f.currency_code) &&
      newTripId(f.primary_country_id) &&
      ids(f.country_ids, 1, 250) &&
      ids(f.place_ids, 0, 2000) &&
      ids(f.traveler_person_ids, 1, 1000) &&
      f.country_ids.includes(f.primary_country_id) &&
      f.traveler_person_ids.includes(scope.person_id) &&
      (f.start_date === null || day(f.start_date)) &&
      (f.end_date === null || day(f.end_date)),
  );
  if (f.start_date !== null && f.end_date !== null)
    requireNewTrip(
      shift(f.start_date as string, (f.day_count as number) - 1) === f.end_date,
    );
  if (f.start_date !== null && f.end_date === null)
    shift(f.start_date as string, (f.day_count as number) - 1);
  if (f.end_date !== null && f.start_date === null)
    shift(f.end_date as string, 1 - (f.day_count as number));
  requireNewTrip(
    (exactNewTrip(c, ["kind"]) && c.kind === "none") ||
      (exactNewTrip(c, ["kind", "fact_id", "fact_sha256"]) &&
        c.kind === "external" &&
        newTripId(c.fact_id) &&
        hash(c.fact_sha256)) ||
      (exactNewTrip(c, ["kind", "sha256", "mime_type", "byte_size"]) &&
        c.kind === "upload" &&
        hash(c.sha256) &&
        typeof c.mime_type === "string" &&
        Object.prototype.hasOwnProperty.call(
          NEW_TRIP_IMAGE_EXTENSIONS,
          c.mime_type,
        ) &&
        integer(c.byte_size, 1, 8388608)),
  );
  requireNewTrip(bytes(JSON.stringify(raw)) <= NEW_TRIP_COMMAND_MAX_BYTES);
  return freeze(structuredClone(raw)) as NewTripCommand;
}
export function parseNewTripAck(
  raw: unknown,
  command: NewTripCommand,
): NewTripAck {
  raw = structuredClone(raw);
  const c = parseNewTripCommand(command),
    f = c.fields;
  requireNewTrip(
    exactNewTrip(raw, [
      "format",
      "operation_id",
      "family_id",
      "status",
      "trip_id",
      "proposal_id",
      "revision_after",
      "original_session_id",
      "calendar",
      "cover",
      "read_current_required",
    ]) &&
      raw.format === "family.new-trip-ack.v1" &&
      raw.operation_id === c.operation_id &&
      raw.family_id === c.scope.family_id &&
      raw.original_session_id === c.scope.session_id &&
      raw.read_current_required === true,
  );
  requireNewTrip(equalNewTrip(raw.cover, c.cover));
  if (raw.status === "cancelled")
    requireNewTrip(
      raw.trip_id === null &&
        raw.proposal_id === null &&
        raw.revision_after === null &&
        raw.calendar === null,
    );
  else {
    requireNewTrip(
      raw.status === "committed" &&
        newTripId(raw.trip_id) &&
        newTripId(raw.proposal_id) &&
        integer(raw.revision_after, 1, Number.MAX_SAFE_INTEGER),
    );
    const expected = {
      start_date:
        f.start_date ??
        (f.end_date === null ? null : shift(f.end_date, 1 - f.day_count)),
      end_date:
        f.end_date ??
        (f.start_date === null ? null : shift(f.start_date, f.day_count - 1)),
      day_count: f.day_count,
      currency_code: f.currency_code,
    };
    requireNewTrip(equalNewTrip(raw.calendar, expected));
  }
  return freeze(structuredClone(raw)) as NewTripAck;
}
export function equalNewTrip(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (
    !a ||
    !b ||
    typeof a !== "object" ||
    typeof b !== "object" ||
    Array.isArray(a) !== Array.isArray(b)
  )
    return false;
  const x = a as Row,
    y = b as Row;
  return (
    Object.keys(x).length === Object.keys(y).length &&
    Object.keys(x).every(
      (k) =>
        Object.prototype.hasOwnProperty.call(y, k) && equalNewTrip(x[k], y[k]),
    )
  );
}
export function parseNewTripCoverAck(
  raw: unknown,
  command: NewTripCommand,
  creation?: NewTripAck,
): NewTripCoverAck {
  const c = parseNewTripCommand(command);
  requireNewTrip(c.cover.kind === "upload");
  const parent = creation ? parseNewTripAck(creation, c) : null;
  requireNewTrip(
    exactNewTrip(raw, [
      "format",
      "operation_id",
      "trip_id",
      "status",
      "file_id",
      "revision_after",
      "original_session_id",
      "read_current_required",
    ]) &&
      raw.format === "family.new-trip-cover-ack.v1" &&
      raw.operation_id === c.operation_id &&
      newTripId(raw.trip_id) &&
      raw.original_session_id === c.scope.session_id &&
      raw.read_current_required === true,
  );
  if (parent)
    requireNewTrip(
      parent.status === "committed" && raw.trip_id === parent.trip_id,
    );
  if (raw.status === "cancelled")
    requireNewTrip(raw.file_id === null && raw.revision_after === null);
  else
    requireNewTrip(
      raw.status === "applied" &&
        newTripId(raw.file_id) &&
        integer(raw.revision_after, 1, Number.MAX_SAFE_INTEGER) &&
        (!parent || raw.revision_after > (parent.revision_after as number)),
    );
  return freeze(structuredClone(raw)) as NewTripCoverAck;
}
export function parseNewTripUploadEnvelope(raw: unknown) {
  requireNewTrip(
    exactNewTrip(raw, ["format", "command", "creation_acknowledgement"]) &&
      raw.format === "family.new-trip-cover-upload.v1",
  );
  const command = parseNewTripCommand(raw.command),
    creation = parseNewTripAck(raw.creation_acknowledgement, command);
  requireNewTrip(
    command.cover.kind === "upload" && creation.status === "committed",
  );
  return freeze({
    format: "family.new-trip-cover-upload.v1" as const,
    command,
    creation_acknowledgement: creation,
  });
}
