import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  parseFamilyPlanningCopyCancellationExport as parse,
  readFamilyPlanningCopyCancellationExportDocument as read,
} from "../src/lib/exports/planningCopyCancellationExport";
import { parseFamilyPlanningCopyExport } from "../src/lib/exports/planningCopyExport";
const f = JSON.parse(
  readFileSync(
    process.env.FAMILY_COPY_CANCELLATION_SQL_FIXTURE ??
      resolve(
        import.meta.dirname,
        "tripPlanningCopyCancellationSqlFixture.json",
      ),
    "utf8",
  ),
);
const r = f.records,
  other = "fe293000-0000-4000-8000-000000000001",
  sample = () => structuredClone(r.export_document),
  row = (d: any) => d.tables.planning_copy_cancellations_v1[0];
describe("digest-only cancellation preservation export", () => {
  it.each(["export_document", "peer_export_document"])(
    "preserves exact %s without inventing source commands",
    (key) => {
      const d = structuredClone(r[key]),
        before = JSON.stringify(d),
        x = parse(d);
      expect(x.schemaVersion).toBe(13);
      expect(JSON.stringify(x.snapshot)).toBe(before);
      expect(JSON.stringify(d)).toBe(before);
      expect(x.cancellationEvidence.originalEvidence).toBe(
        "command_sha256_only",
      );
      expect(x.cancellationEvidence.replayAllowed).toBe(false);
      expect(Object.isFrozen(x.snapshot.tables)).toBe(true);
      expect(x.cancellationEvidence.cancellations).toBe(
        key === "peer_export_document"
          ? 0
          : d.tables.planning_copy_cancellations_v1.length,
      );
    },
  );
  it("preserves older completed export12 support", () => {
    expect(parseFamilyPlanningCopyExport(r.old_export).schemaVersion).toBe(12);
    expect(() => parse(r.old_export)).toThrow();
    expect(() => parseFamilyPlanningCopyExport(sample())).toThrow();
  });
  it("bounds and validates the text reader", () => {
    expect(read(JSON.stringify(sample())).schemaVersion).toBe(13);
    expect(() => read("{")).toThrow();
    expect(() => read(" ".repeat(8388609))).toThrow();
  });
  const mutations: Array<[string, (d: any) => void]> = [
    ["generation", (d) => (d.schema_version = 14)],
    [
      "financial format",
      (d) => (d.financial_format = "family.financial-export.v13"),
    ],
    [
      "replay",
      (d) => (d.copy_cancellation_restore_policy.replay_allowed = true),
    ],
    [
      "full originals policy",
      (d) =>
        (d.copy_cancellation_restore_policy.original_evidence = "full_command"),
    ],
    [
      "foreign visibility policy",
      (d) => (d.copy_cancellation_restore_policy.visibility = "all"),
    ],
    ["missing policy", (d) => delete d.copy_cancellation_restore_policy],
    ["extra policy", (d) => (d.copy_cancellation_restore_policy.extra = true)],
    [
      "missing table",
      (d) => {
        delete d.tables.planning_copy_cancellations_v1;
        delete d.row_counts.planning_copy_cancellations_v1;
      },
    ],
    ["wrong row count", (d) => d.row_counts.planning_copy_cancellations_v1++],
    [
      "duplicate original",
      (d) => {
        d.tables.planning_copy_cancellations_v1.push(structuredClone(row(d)));
        d.row_counts.planning_copy_cancellations_v1++;
      },
    ],
    ["foreign account", (d) => (row(d).actor_user_id = other)],
    ["foreign Person", (d) => (row(d).actor_person_id = other)],
    ["foreign Family", (d) => (row(d).family_id = other)],
    ["foreign source Trip", (d) => (row(d).source_trip_id = other)],
    ["missing original session", (d) => (row(d).original_session_id = null)],
    [
      "missing cancelling session",
      (d) => (row(d).cancelled_by_session_id = null),
    ],
    ["digest length", (d) => (row(d).command_sha256 = "f")],
    ["nonhex digest", (d) => (row(d).command_sha256 = "g".repeat(64))],
    [
      "invalid date",
      (d) => (row(d).cancelled_at = "2026-02-31T00:00:00.000000Z"),
    ],
    [
      "retained unapplied command",
      (d) => (row(d).command = r.original.command),
    ],
    ["invented destination", (d) => (row(d).destination_trip_id = other)],
    [
      "copy and cancellation share owned key",
      (d) =>
        (row(d).operation_id =
          d.tables.expense_copy_operations_v1[0].operation_id),
    ],
    [
      "unknown table",
      (d) => {
        d.tables.extra = [];
        d.row_counts.extra = 0;
      },
    ],
    ["oversized", (d) => (d.extra = "x".repeat(8388608))],
  ];
  it.each(mutations)("refuses %s", (label, mutate) => {
    const d = sample();
    mutate(d);
    expect(() => parse(d)).toThrow();
  });
});
