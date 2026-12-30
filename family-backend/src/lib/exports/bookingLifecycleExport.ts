import {
  exportTripIndex,
  type ExportGraphReferences,
} from "./exportReferences";
import { expenseId, expenseIdentity } from "../costs/expenseContract";
import { parseFamilyRemovalCopyCancellationExport } from "./removalCopyCancellationExport";

export const BOOKING_LIFECYCLE_EXPORT_TABLES = [
  "booking_lifecycle_trip_references_v1",
  "booking_lifecycle_reservation_references_v1",
  "trip_reservation_lifecycle",
  "booking_lifecycle_intents",
  "booking_lifecycle_intent_references_v1",
  "booking_lifecycle_resolutions",
] as const;
export const BOOKING_LIFECYCLE_EXPORT_POLICY = {
  format: "family.booking-lifecycle-export-policy.v1",
  mode: "preserve_only",
  command_history: "requester_owned",
  business_history: "family_lifecycle_and_redacted_decision_references",
  archived_targets: "identity_references_only",
  replay_allowed: false,
} as const;
type Row = Record<string, unknown>;
function check(value: unknown): asserts value {
  if (!value) throw Error("Invalid preserve-only booking lifecycle export");
}
function object(value: unknown): Row {
  check(value && typeof value === "object" && !Array.isArray(value));
  return value as Row;
}
function fields(value: unknown, keys: string): Row {
  const row = object(value);
  check(Object.keys(row).sort().join(",") === keys.split(" ").sort().join(","));
  return row;
}
function date(value: unknown, nullable = false) {
  if (nullable && value === null) return;
  check(typeof value === "string" && Number.isFinite(Date.parse(value)));
}
function hash(value: unknown) {
  check(typeof value === "string" && /^[a-f0-9]{64}$/.test(value));
}
function generation(value: unknown, positive = false) {
  check(Number.isSafeInteger(value) && Number(value) >= (positive ? 1 : 0));
}
function receipt(value: unknown) {
  const r = fields(
    value,
    "format operation_id trip_id reservation_id action status changed lifecycle_revision proposal_id read_current_required",
  );
  check(
    r.format === "family.booking-lifecycle-receipt.v1" &&
      r.read_current_required === true,
  );
  for (const key of ["operation_id", "trip_id", "reservation_id"])
    expenseId(r[key]);
  check(
    ["trash", "restore"].includes(String(r.action)) &&
      ["committed", "proposed", "rejected", "cancelled"].includes(
        String(r.status),
      ) &&
      typeof r.changed === "boolean",
  );
  if (r.status === "committed") generation(r.lifecycle_revision);
  else check(r.changed === false && r.lifecycle_revision === null);
  if (r.proposal_id !== null) expenseId(r.proposal_id);
  if (r.status === "proposed" || r.status === "rejected")
    check(r.proposal_id !== null);
  return r;
}
function freeze<T>(value: T): T {
  if (value && typeof value === "object") {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}
/** Booking history is evidence; importing this document never dispatches it. */
export function parseFamilyBookingLifecycleExport(
  value: unknown,
  references?: ExportGraphReferences,
) {
  const d = object(value);
  check(new TextEncoder().encode(JSON.stringify(d)).length <= 8388608);
  check(
    d.schema_version === 17 &&
      d.financial_format === "family.financial-export.v15",
  );
  check(
    expenseIdentity(d.booking_lifecycle_restore_policy) ===
      expenseIdentity(BOOKING_LIFECYCLE_EXPORT_POLICY),
  );
  const compatibility = structuredClone(d),
    tables = object(d.tables),
    counts = object(d.row_counts),
    priorTables = object(compatibility.tables),
    priorCounts = object(compatibility.row_counts);
  const collection = (key: string): Row[] => {
    check(Array.isArray(tables[key]));
    const rows = (tables[key] as unknown[]).map(object);
    check(counts[key] === rows.length);
    return rows;
  };
  for (const key of BOOKING_LIFECYCLE_EXPORT_TABLES) {
    collection(key);
    delete priorTables[key];
    delete priorCounts[key];
  }
  check(
    Object.keys(tables).sort().join(",") ===
      Object.keys(counts).sort().join(","),
  );
  compatibility.schema_version = 16;
  delete compatibility.booking_lifecycle_restore_policy;
  const previous = parseFamilyRemovalCopyCancellationExport(
      compatibility,
      references,
    ),
    family = expenseId(d.family_id),
    user = expenseId(d.requester_user_id),
    person = expenseId(d.requester_person_id);
  const people = new Map(collection("people").map((p) => [expenseId(p.id), p])),
    trips = new Map<string, Row>(),
    reservations = new Map<string, Row>();
  check(
    people.get(person)?.family_id === family &&
      people.get(person)?.user_id === user,
  );
  for (const raw of collection("booking_lifecycle_trip_references_v1")) {
    const r = fields(raw, "id family_id deleted_at"),
      id = expenseId(r.id);
    check(r.family_id === family && !trips.has(id));
    date(r.deleted_at, true);
    trips.set(id, r);
  }
  for (const raw of collection("booking_lifecycle_reservation_references_v1")) {
    const r = fields(raw, "id trip_id family_id"),
      id = expenseId(r.id);
    check(
      r.family_id === family &&
        trips.has(expenseId(r.trip_id)) &&
        !reservations.has(id),
    );
    reservations.set(id, r);
  }
  const target = (r: Row) => {
    check(r.family_id === family && trips.has(expenseId(r.trip_id)));
    check(reservations.get(expenseId(r.reservation_id))?.trip_id === r.trip_id);
  };
  const stateIds = new Set<string>();
  for (const raw of collection("trip_reservation_lifecycle")) {
    const r = fields(
      raw,
      "reservation_id trip_id family_id revision trashed_at trashed_by_person_id",
    );
    target(r);
    const id = expenseId(r.reservation_id);
    check(!stateIds.has(id));
    stateIds.add(id);
    generation(r.revision, true);
    date(r.trashed_at, true);
    if (r.trashed_at === null) check(r.trashed_by_person_id === null);
    else
      check(
        people.get(expenseId(r.trashed_by_person_id))?.family_id === family,
      );
  }
  const intents = new Map<string, Row>(),
    owned: Row[] = [];
  const intent = (r: Row) => {
    target(r);
    const id = expenseId(r.id);
    check(!intents.has(id));
    intents.set(id, r);
    expenseId(r.operation_id);
    check(people.get(expenseId(r.actor_person_id))?.family_id === family);
    check(
      ["lifecycle", "review"].includes(String(r.kind)) &&
        ["committed", "proposed", "cancelled"].includes(String(r.status)),
    );
    check(
      r.kind === "lifecycle"
        ? r.proposal_id === null
        : r.proposal_id !== null && r.status !== "proposed",
    );
    date(r.recorded_at);
  };
  for (const raw of collection("booking_lifecycle_intent_references_v1")) {
    const r = fields(
      raw,
      "id trip_id family_id actor_person_id operation_id kind reservation_id proposal_id status recorded_at",
    );
    check(r.actor_person_id !== person);
    intent(r);
  }
  for (const raw of collection("booking_lifecycle_intents")) {
    const r = fields(
      raw,
      "id trip_id family_id actor_user_id actor_person_id operation_id original_session_id kind reservation_id proposal_id command status acknowledgement recorded_at command_sha256",
    );
    check(r.actor_user_id === user && r.actor_person_id === person);
    expenseId(r.original_session_id);
    hash(r.command_sha256);
    intent(r);
    owned.push(r);
    const c = object(r.command),
      scope = fields(
        c.scope,
        "version layer trip_id family_id user_id person_id session_id",
      );
    check(
      scope.version === 1 &&
        scope.layer === "published" &&
        scope.trip_id === r.trip_id &&
        scope.family_id === family,
    );
    check(
      scope.user_id === user &&
        scope.person_id === person &&
        scope.session_id === r.original_session_id &&
        c.operation_id === r.operation_id,
    );
    if (r.kind === "lifecycle") {
      fields(
        c,
        "format operation_id reservation_id scope observation action publication",
      );
      check(
        c.format === "family.booking-lifecycle.v1" &&
          c.reservation_id === r.reservation_id &&
          c.operation_id !== c.reservation_id,
      );
      check(
        ["trash", "restore"].includes(String(c.action)) &&
          ["direct", "propose"].includes(String(c.publication)),
      );
      const o = fields(
        c.observation,
        "format trip_revision record_sha256 references_sha256 lifecycle_revision lifecycle_sha256",
      );
      check(o.format === "family.booking-lifecycle-observation.v1");
      generation(o.trip_revision, true);
      generation(o.lifecycle_revision);
      for (const key of [
        "record_sha256",
        "references_sha256",
        "lifecycle_sha256",
      ])
        hash(o[key]);
    } else {
      fields(
        c,
        "format operation_id scope proposal_id command_sha256 accept note",
      );
      check(
        c.format === "family.booking-lifecycle-review.v1" &&
          c.proposal_id === r.proposal_id &&
          c.operation_id !== c.proposal_id,
      );
      check(
        typeof c.accept === "boolean" &&
          (c.note === null ||
            (typeof c.note === "string" &&
              new TextEncoder().encode(c.note).length <= 20000)),
      );
      hash(c.command_sha256);
    }
    if (r.status === "cancelled") check(r.acknowledgement === null);
    else {
      const a = object(r.acknowledgement);
      check(
        a.operation_id === r.operation_id && a.read_current_required === true,
      );
      if (r.kind === "lifecycle") {
        receipt(a);
        check(
          a.action === c.action &&
            (r.status === "proposed"
              ? a.proposal_id === r.id
              : a.proposal_id === null),
        );
        check(
          a.format === "family.booking-lifecycle-receipt.v1" &&
            a.trip_id === r.trip_id &&
            a.reservation_id === r.reservation_id &&
            a.status === r.status,
        );
      } else {
        fields(
          a,
          "format operation_id proposal_id decision result read_current_required",
        );
        check(
          a.format === "family.booking-lifecycle-review-receipt.v1" &&
            a.proposal_id === r.proposal_id,
        );
        check(a.decision === (c.accept ? "approved" : "rejected"));
        const result = receipt(a.result);
        check(
          result.status === (c.accept ? "committed" : "rejected") &&
            result.proposal_id === r.proposal_id &&
            result.trip_id === r.trip_id &&
            result.reservation_id === r.reservation_id,
        );
      }
    }
  }
  for (const r of intents.values())
    if (r.proposal_id !== null) {
      const proposal = intents.get(expenseId(r.proposal_id));
      check(
        proposal?.kind === "lifecycle" &&
          proposal.status === "proposed" &&
          proposal.trip_id === r.trip_id &&
          proposal.reservation_id === r.reservation_id,
      );
    }
  const resolved = new Set<string>();
  for (const raw of collection("booking_lifecycle_resolutions")) {
    const r = fields(
        raw,
        "proposal_id decision review_intent_id withdrawn_by_person_id recorded_at withdrawn_by_user_id withdrawn_session_id acknowledgement",
      ),
      id = expenseId(r.proposal_id),
      p = intents.get(id);
    check(
      p?.kind === "lifecycle" && p.status === "proposed" && !resolved.has(id),
    );
    resolved.add(id);
    date(r.recorded_at);
    if (r.decision === "withdrawn") {
      check(
        r.review_intent_id === null &&
          r.withdrawn_by_person_id === p.actor_person_id,
      );
      if (r.withdrawn_by_person_id === person) {
        check(r.withdrawn_by_user_id === user);
        expenseId(r.withdrawn_session_id);
        const a = receipt(r.acknowledgement);
        check(
          a.status === "cancelled" &&
            a.proposal_id === id &&
            a.operation_id === p.operation_id &&
            a.trip_id === p.trip_id &&
            a.reservation_id === p.reservation_id,
        );
      } else
        check(
          r.withdrawn_by_user_id === null &&
            r.withdrawn_session_id === null &&
            r.acknowledgement === null,
        );
    } else {
      check(
        ["approved", "rejected"].includes(String(r.decision)) &&
          r.withdrawn_by_person_id === null &&
          r.withdrawn_by_user_id === null &&
          r.withdrawn_session_id === null &&
          r.acknowledgement === null,
      );
      const review = intents.get(expenseId(r.review_intent_id));
      check(
        review?.kind === "review" &&
          review.proposal_id === id &&
          review.status === "committed",
      );
      if (review.actor_person_id === person) {
        const ack = object(review.acknowledgement),
          result = object(ack.result);
        check(
          ack.decision === r.decision && result.operation_id === p.operation_id,
        );
      }
    }
  }
  return freeze({
    ...previous,
    schemaVersion: 17 as const,
    bookingLifecycleEvidence: {
      format: "family.booking-lifecycle-export-evidence.v1" as const,
      mode: "preserve_only" as const,
      replayAllowed: false as const,
      ownedCommands: owned.length,
      otherCommandReferences: intents.size - owned.length,
      resolutions: resolved.size,
    },
    snapshot: structuredClone(d),
  });
}
export function readFamilyBookingLifecycleExportDocument(text: string) {
  check(
    typeof text === "string" &&
      new TextEncoder().encode(text).length <= 8388608,
  );
  return parseFamilyBookingLifecycleExport(JSON.parse(text));
}
