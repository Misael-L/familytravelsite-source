import {
  exportTripIndex,
  type ExportGraphReferences,
} from "./exportReferences";
import { expenseId, expenseIdentity } from "../costs/expenseContract";
import { parseRemovalCopyCancellation } from "../costs/removalCopyCancellation";
import { parseFamilyRemovalCopyExport } from "./removalCopyExport";
const TABLE = "removal_copy_cancellations_v2";
type Row = Record<string, any>;
function check(ok: unknown): asserts ok {
  if (!ok) throw Error("Invalid preserve-only copy cancellation export");
}
function object(v: unknown): Row {
  check(v && typeof v === "object" && !Array.isArray(v));
  return v as Row;
}
function fields(v: unknown, names: string) {
  const row = object(v);
  check(
    Object.keys(row).sort().join(",") === names.split(" ").sort().join(","),
  );
  return row;
}
function freeze<T>(v: T): T {
  if (v && typeof v === "object") {
    Object.values(v).forEach(freeze);
    Object.freeze(v);
  }
  return v;
}
const same = (a: unknown, b: unknown) =>
  expenseIdentity(a) === expenseIdentity(b);
/** The complete submitted command was never applied or retained in this journal.
 * Its digest prevents reuse; this export never invents source money or an effect. */
export function parseFamilyRemovalCopyCancellationExport(
  value: unknown,
  references?: ExportGraphReferences,
) {
  const d = object(value);
  check(
    new TextEncoder().encode(JSON.stringify(d)).length <= 8388608 &&
      d.schema_version === 16 &&
      d.financial_format === "family.financial-export.v15",
  );
  const policy = fields(
    d.removal_copy_cancellation_restore_policy,
    "format mode original_evidence visibility replay_allowed",
  );
  check(
    same(policy, {
      format: "family.removal-copy-cancellation-export-policy.v2",
      mode: "preserve_only",
      original_evidence: "command_sha256_only",
      visibility: "requester_owned",
      replay_allowed: false,
    }),
  );
  const owned = structuredClone(d),
    compatibility = structuredClone(d);
  compatibility.schema_version = 15;
  compatibility.financial_format = "family.financial-export.v14";
  delete compatibility.removal_copy_cancellation_restore_policy;
  delete compatibility.tables[TABLE];
  delete compatibility.row_counts[TABLE];
  const previous = parseFamilyRemovalCopyExport(compatibility, references),
    t = object(owned.tables);
  check(
    Array.isArray(t[TABLE]) &&
      d.row_counts[TABLE] === t[TABLE].length &&
      Object.keys(d.tables).sort().join(",") ===
        Object.keys(d.row_counts).sort().join(","),
  );
  const uid = expenseId(d.requester_user_id),
    pid = expenseId(d.requester_person_id),
    fid = expenseId(d.family_id),
    seen = new Set<string>();
  const people = new Map<string, Row>(t.people.map((p: Row) => [p.id, p])),
    trips = exportTripIndex(owned, references);
  const ownedCopies = new Set<string>(
    [
      ...t.expense_copy_operations_v1,
      ...t.removal_copy_operations_v2,
      ...t.planning_copy_operations_v1,
      ...t.planning_copy_cancellations_v1,
    ].map((c: Row) => c.operation_id),
  );
  for (const raw of t[TABLE]) {
    const c = fields(
      raw,
      "actor_user_id operation_id family_id actor_person_id source_trip_id original_session_id cancelled_by_session_id command_sha256 cancelled_at",
    );
    const op = expenseId(c.operation_id),
      trip = expenseId(c.source_trip_id);
    expenseId(c.original_session_id);
    expenseId(c.cancelled_by_session_id);
    check(
      c.actor_user_id === uid &&
        c.actor_person_id === pid &&
        c.family_id === fid &&
        people.get(pid)?.family_id === fid &&
        trips.get(trip)?.family_id === fid &&
        !seen.has(op) &&
        !ownedCopies.has(op),
    );
    seen.add(op);
    parseRemovalCopyCancellation({
      format: "family.trip-planning-copy-cancelled.v2",
      operation_id: op,
      source_trip_id: trip,
      original_session_id: c.original_session_id,
      command_sha256: c.command_sha256,
      cancelled_at: c.cancelled_at,
      read_current_required: true,
    });
  }
  return freeze({
    ...previous,
    schemaVersion: 16 as const,
    removalCopyCancellationEvidence: {
      format: "family.removal-copy-cancellation-export-evidence.v2" as const,
      mode: "preserve_only" as const,
      replayAllowed: false as const,
      originalEvidence: "command_sha256_only" as const,
      cancellations: seen.size,
    },
    snapshot: owned,
  });
}
export function readFamilyRemovalCopyCancellationExportDocument(text: string) {
  check(
    typeof text === "string" &&
      new TextEncoder().encode(text).length <= 8388608,
  );
  return parseFamilyRemovalCopyCancellationExport(JSON.parse(text));
}

export type FamilyRemovalCopyCancellationExport = ReturnType<
  typeof parseFamilyRemovalCopyCancellationExport
>;
