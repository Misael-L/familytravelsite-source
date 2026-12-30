import {
  exportTripIndex,
  type ExportGraphReferences,
} from "./exportReferences";
import { expenseId, expenseIdentity } from "../costs/expenseContract";
import {
  parseTripLifecycleAck,
  parseTripLifecycleCommand,
} from "../trips/lifecycle";
import { parseFamilyBookingLifecycleExport } from "./bookingLifecycleExport";

export const TRIP_LIFECYCLE_EXPORT_TABLES = [
  "trip_lifecycle_trip_references_v1",
  "trip_lifecycle_operations_v1",
  "trip_lifecycle_operation_references_v1",
] as const;
export const TRIP_LIFECYCLE_EXPORT_POLICY = {
  format: "family.trip-lifecycle-export-policy.v1",
  mode: "preserve_only",
  command_history: "requester_owned_normalized_intents_and_original_digests",
  other_history: "redacted_family_references",
  trashed_targets: "lifecycle_identity_only",
  replay_allowed: false,
} as const;
type Row = Record<string, unknown>;
function check(v: unknown): asserts v {
  if (!v) throw Error("Invalid preserve-only Trip lifecycle export");
}
function object(v: unknown): Row {
  check(v && typeof v === "object" && !Array.isArray(v));
  return v as Row;
}
function fields(v: unknown, names: string): Row {
  const r = object(v);
  check(Object.keys(r).sort().join(",") === names.split(" ").sort().join(","));
  return r;
}
function time(v: unknown, nullable = false) {
  if (nullable && v === null) return;
  check(typeof v === "string" && Number.isFinite(Date.parse(v)));
}
function hash(v: unknown): string {
  check(typeof v === "string" && /^[a-f0-9]{64}$/.test(v));
  return v;
}
function revision(v: unknown): number {
  check(typeof v === "number" && Number.isSafeInteger(v) && v > 0);
  return v;
}
function freeze<T>(v: T): T {
  if (v && typeof v === "object") {
    Object.values(v).forEach(freeze);
    Object.freeze(v);
  }
  return v;
}
/** This document preserves evidence. It never grants permission to replay a command. */
export function parseFamilyTripLifecycleExport(
  value: unknown,
  references?: ExportGraphReferences,
) {
  const d = object(value);
  check(new TextEncoder().encode(JSON.stringify(d)).length <= 8388608);
  check(
    d.schema_version === 18 &&
      d.financial_format === "family.financial-export.v15",
  );
  check(
    expenseIdentity(d.trip_lifecycle_restore_policy) ===
      expenseIdentity(TRIP_LIFECYCLE_EXPORT_POLICY),
  );
  const t = object(d.tables),
    counts = object(d.row_counts),
    compatibility = structuredClone(d);
  const priorTables = object(compatibility.tables),
    priorCounts = object(compatibility.row_counts);
  const rows = (key: string): Row[] => {
    check(Array.isArray(t[key]));
    const found = (t[key] as unknown[]).map(object);
    check(counts[key] === found.length);
    return found;
  };
  check(
    Object.keys(t).sort().join(",") === Object.keys(counts).sort().join(","),
  );
  for (const name of TRIP_LIFECYCLE_EXPORT_TABLES) {
    rows(name);
    delete priorTables[name];
    delete priorCounts[name];
  }
  compatibility.schema_version = 17;
  delete compatibility.trip_lifecycle_restore_policy;
  const previous = parseFamilyBookingLifecycleExport(compatibility, references);
  const family = expenseId(d.family_id),
    user = expenseId(d.requester_user_id),
    person = expenseId(d.requester_person_id);
  const people = new Map(rows("people").map((p) => [expenseId(p.id), p]));
  check(
    people.get(person)?.family_id === family &&
      people.get(person)?.user_id === user,
  );
  const trips = new Map<string, Row>(),
    referenced = new Set<string>();
  for (const raw of rows("trip_lifecycle_trip_references_v1")) {
    const r = fields(
        raw,
        "id family_id revision archived_at deleted_at deleted_by_person_id",
      ),
      id = expenseId(r.id);
    check(r.family_id === family && !trips.has(id));
    revision(r.revision);
    time(r.archived_at, true);
    time(r.deleted_at, true);
    if (r.deleted_at === null) check(r.deleted_by_person_id === null);
    else
      check(
        people.get(expenseId(r.deleted_by_person_id))?.family_id === family,
      );
    trips.set(id, r);
  }
  const history = new Set<string>(),
    ownedOperations = new Set<string>();
  const result = (r: Row) => {
    const before = revision(r.expected_revision);
    check(
      typeof r.action === "string" &&
        ["archive", "unarchive", "trash", "restore"].includes(r.action),
    );
    time(r.archived_at, true);
    time(r.deleted_at, true);
    if (r.status === "cancelled") {
      check(
        r.changed === null &&
          r.resulting_revision === null &&
          r.archived_at === null &&
          r.deleted_at === null,
      );
    } else {
      check(
        r.status === "committed" &&
          typeof r.changed === "boolean" &&
          revision(r.resulting_revision) === before + (r.changed ? 1 : 0),
      );
      check(
        r.action === "archive"
          ? r.archived_at !== null && r.deleted_at === null
          : r.action === "unarchive"
            ? r.archived_at === null && r.deleted_at === null
            : r.action === "trash"
              ? r.deleted_at !== null
              : r.deleted_at === null,
      );
      check(
        Number(trips.get(expenseId(r.trip_id))?.revision) >=
          Number(r.resulting_revision),
      );
    }
  };
  const common = (r: Row) => {
    const ref = hash(r.history_ref),
      trip = expenseId(r.trip_id);
    check(
      !history.has(ref) &&
        r.family_id === family &&
        trips.get(trip)?.family_id === family,
    );
    expenseId(r.operation_id);
    check(people.get(expenseId(r.actor_person_id))?.family_id === family);
    time(r.recorded_at);
    result(r);
    history.add(ref);
    referenced.add(trip);
  };
  for (const raw of rows("trip_lifecycle_operation_references_v1")) {
    const r = fields(
      raw,
      "history_ref operation_id family_id actor_person_id trip_id action expected_revision status changed resulting_revision archived_at deleted_at recorded_at",
    );
    common(r);
  }
  for (const raw of rows("trip_lifecycle_operations_v1")) {
    const r = fields(
      raw,
      "actor_user_id operation_id family_id actor_person_id trip_id original_session_id action expected_revision status changed resulting_revision archived_at deleted_at recorded_at command_sha256 history_ref",
    );
    check(
      r.actor_user_id === user &&
        r.actor_person_id === person &&
        !ownedOperations.has(expenseId(r.operation_id)),
    );
    expenseId(r.original_session_id);
    hash(r.command_sha256);
    common(r);
    ownedOperations.add(expenseId(r.operation_id));
    const original = parseTripLifecycleCommand({
      format: "family.trip-lifecycle-command.v1",
      operation_id: r.operation_id,
      scope: {
        version: 1,
        layer: "published",
        trip_id: r.trip_id,
        family_id: family,
        user_id: user,
        person_id: person,
        session_id: r.original_session_id,
      },
      action: r.action,
      expected_revision: r.expected_revision,
    });
    parseTripLifecycleAck(
      {
        format: "family.trip-lifecycle-ack.v1",
        operation_id: r.operation_id,
        trip_id: r.trip_id,
        action: r.action,
        status: r.status,
        changed: r.changed,
        revision_before: r.expected_revision,
        revision_after: r.resulting_revision,
        archived_at: r.archived_at,
        deleted_at: r.deleted_at,
        read_current_required: true,
      },
      original,
    );
  }
  check(trips.size === referenced.size);
  return freeze({
    ...previous,
    schemaVersion: 18 as const,
    tripLifecycleEvidence: {
      format: "family.trip-lifecycle-export-evidence.v1" as const,
      mode: "preserve_only" as const,
      replayAllowed: false as const,
      ownedCommands: ownedOperations.size,
      otherCommandReferences: history.size - ownedOperations.size,
      tripReferences: trips.size,
    },
    snapshot: structuredClone(d),
  });
}
export function readFamilyTripLifecycleExportDocument(text: string) {
  check(
    typeof text === "string" &&
      new TextEncoder().encode(text).length <= 8388608,
  );
  return parseFamilyTripLifecycleExport(JSON.parse(text));
}
