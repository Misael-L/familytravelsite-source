import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  parseFamilyRemovalCopyCancellationExport as parse,
  readFamilyRemovalCopyCancellationExportDocument as read,
} from "../src/lib/exports/removalCopyCancellationExport";
import { parseFamilyRemovalCopyExport } from "../src/lib/exports/removalCopyExport";
const f = JSON.parse(
  readFileSync(
    process.env.FAMILY_REMOVAL_COPY_CANCELLATION_SQL_FIXTURE ??
      resolve(import.meta.dirname, "removalCopyCancellationSqlFixture.json"),
    "utf8",
  ),
);
const r = f.records,
  other = "fe293000-0000-4000-8000-000000000001",
  sample = () => structuredClone(r.owner_export),
  row = (d: any) => d.tables.removal_copy_cancellations_v2[0];
describe("digest-only cancellation preservation export", () => {
  it.each(["owner_export", "peer_export"])(
    "preserves exact %s without inventing source commands",
    (key) => {
      const d = structuredClone(r[key]),
        before = JSON.stringify(d),
        x = parse(d);
      expect(x.schemaVersion).toBe(16);
      expect(JSON.stringify(x.snapshot)).toBe(before);
      expect(JSON.stringify(d)).toBe(before);
      expect(x.removalCopyCancellationEvidence.originalEvidence).toBe(
        "command_sha256_only",
      );
      expect(x.removalCopyCancellationEvidence.replayAllowed).toBe(false);
      expect(Object.isFrozen(x.snapshot.tables)).toBe(true);
      expect(x.removalCopyCancellationEvidence.cancellations).toBe(
        d.tables.removal_copy_cancellations_v2.length,
      );
    },
  );
  it("preserves older completed export12 support", () => {
    expect(parseFamilyRemovalCopyExport(r.old_export).schemaVersion).toBe(15);
    expect(() => parse(r.old_export)).toThrow();
    expect(() => parseFamilyRemovalCopyExport(sample())).toThrow();
  });
  it("bounds and validates the text reader", () => {
    expect(read(JSON.stringify(sample())).schemaVersion).toBe(16);
    expect(() => read("{")).toThrow();
    expect(() => read(" ".repeat(8388609))).toThrow();
  });
  it("accepts an exact8MiB UTF-8 document and refuses one more byte", () => {
    const d = sample();
    d.tables.trips[0].notes = "旅程é🙂";
    const text = JSON.stringify(d),
      bytes = Buffer.byteLength(text),
      cap = 8388608;
    const exact = text + " ".repeat(cap - bytes);
    expect(Buffer.byteLength(exact)).toBe(cap);
    expect(exact.length).toBeLessThan(cap);
    expect(read(exact).snapshot).toEqual(d);
    expect((exact + " ").length).toBeLessThan(cap);
    expect(() => read(exact + " ")).toThrow();
    expect(() => read(text + " ".repeat(cap - text.length))).toThrow();
  }, 60000);
  const mutations: Array<[string, (d: any) => void]> = [
    ["generation", (d) => (d.schema_version = 14)],
    [
      "financial format",
      (d) => (d.financial_format = "family.financial-export.v13"),
    ],
    [
      "replay",
      (d) => (d.removal_copy_cancellation_restore_policy.replay_allowed = true),
    ],
    [
      "full originals policy",
      (d) =>
        (d.removal_copy_cancellation_restore_policy.original_evidence =
          "full_command"),
    ],
    [
      "foreign visibility policy",
      (d) => (d.removal_copy_cancellation_restore_policy.visibility = "all"),
    ],
    [
      "missing policy",
      (d) => delete d.removal_copy_cancellation_restore_policy,
    ],
    [
      "extra policy",
      (d) => (d.removal_copy_cancellation_restore_policy.extra = true),
    ],
    [
      "missing table",
      (d) => {
        delete d.tables.removal_copy_cancellations_v2;
        delete d.row_counts.removal_copy_cancellations_v2;
      },
    ],
    ["wrong row count", (d) => d.row_counts.removal_copy_cancellations_v2++],
    [
      "duplicate original",
      (d) => {
        d.tables.removal_copy_cancellations_v2.push(structuredClone(row(d)));
        d.row_counts.removal_copy_cancellations_v2++;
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
