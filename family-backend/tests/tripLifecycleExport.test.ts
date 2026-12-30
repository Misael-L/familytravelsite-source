import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  parseFamilyTripLifecycleExport,
  readFamilyTripLifecycleExportDocument,
} from "../src/lib/exports/tripLifecycleExport";
const fixture = JSON.parse(
  readFileSync(
    process.env.FAMILY_TRIP_LIFECYCLE_EXPORT_FIXTURE ??
      resolve(import.meta.dirname, "tripLifecycleExportSqlFixture.json"),
    "utf8",
  ),
);
const clone = () => structuredClone(fixture.owner);
describe("preserve-only Trip lifecycle exports from real SQL and Edge", () => {
  it.each(["owner", "peer"] as const)(
    "validates %s history with exact normalized ownership",
    (who) => {
      const raw = structuredClone(fixture[who]),
        result = parseFamilyTripLifecycleExport(raw);
      expect(result.schemaVersion).toBe(18);
      expect(result.tripLifecycleEvidence).toEqual({
        format: "family.trip-lifecycle-export-evidence.v1",
        mode: "preserve_only",
        replayAllowed: false,
        ownedCommands: who === "owner" ? 7 : 2,
        otherCommandReferences: who === "owner" ? 2 : 7,
        tripReferences: 2,
      });
      expect(result.snapshot).toEqual(raw);
      expect(Object.isFrozen(result.snapshot)).toBe(true);
      expect(Object.isFrozen(raw)).toBe(false);
      expect(
        readFamilyTripLifecycleExportDocument(JSON.stringify(raw)),
      ).toEqual(result);
    },
  );
  const mutations: Record<string, (d: ReturnType<typeof clone>) => void> = {
    "older format": (d) => {
      d.schema_version = 17;
    },
    "replay policy": (d) => {
      d.trip_lifecycle_restore_policy.replay_allowed = true;
    },
    "foreign Trip": (d) => {
      d.tables.trip_lifecycle_trip_references_v1[0].family_id =
        d.requester_user_id;
    },
    "missing target": (d) => {
      d.tables.trip_lifecycle_trip_references_v1 = [];
      d.row_counts.trip_lifecycle_trip_references_v1 = 0;
    },
    "invented target content": (d) => {
      d.tables.trip_lifecycle_trip_references_v1[0].title =
        "private trashed contents";
    },
    "unsafe target revision": (d) => {
      d.tables.trip_lifecycle_trip_references_v1[0].revision =
        Number.MAX_SAFE_INTEGER + 1;
    },
    "another requester original": (d) => {
      d.tables.trip_lifecycle_operations_v1[0].actor_user_id = d.family_id;
    },
    "wrong author Person": (d) => {
      d.tables.trip_lifecycle_operations_v1[0].actor_person_id = d.family_id;
    },
    "malformed historical session": (d) => {
      d.tables.trip_lifecycle_operations_v1[0].original_session_id = "invalid";
    },
    "private peer session leak": (d) => {
      d.tables.trip_lifecycle_operation_references_v1[0].original_session_id =
        d.requester_user_id;
    },
    "private peer digest leak": (d) => {
      d.tables.trip_lifecycle_operation_references_v1[0].command_sha256 =
        "a".repeat(64);
    },
    "foreign peer Person": (d) => {
      d.tables.trip_lifecycle_operation_references_v1[0].actor_person_id =
        d.family_id;
    },
    "unsafe observed revision": (d) => {
      d.tables.trip_lifecycle_operations_v1[0].expected_revision =
        Number.MAX_SAFE_INTEGER + 1;
    },
    "impossible result revision": (d) => {
      d.tables.trip_lifecycle_operations_v1[0].resulting_revision = 9000000;
    },
    "invalid digest": (d) => {
      d.tables.trip_lifecycle_operations_v1[0].command_sha256 = "bad";
    },
    "duplicate history reference": (d) => {
      d.tables.trip_lifecycle_operation_references_v1[0].history_ref =
        d.tables.trip_lifecycle_operations_v1[0].history_ref;
    },
    "coerced peer action": (d) => {
      d.tables.trip_lifecycle_operation_references_v1[0].action = ["restore"];
    },
    "row count mismatch": (d) => {
      d.row_counts.trip_lifecycle_operations_v1++;
    },
    "omitted booking policy": (d) => {
      delete d.booking_lifecycle_restore_policy;
    },
  };
  it.each(Object.entries(mutations))("refuses %s", (_, mutate) => {
    const d = clone();
    mutate(d);
    expect(() => parseFamilyTripLifecycleExport(d)).toThrow();
  });
  it("preserves cancellation nulls and distinct cross-actor operation identities", () => {
    const d = clone(),
      operations = d.tables.trip_lifecycle_operations_v1,
      refs = d.tables.trip_lifecycle_operation_references_v1;
    expect(
      operations.some((o: Record<string, unknown>) =>
        refs.some(
          (r: Record<string, unknown>) =>
            o.operation_id === r.operation_id &&
            o.history_ref !== r.history_ref,
        ),
      ),
    ).toBe(true);
    const cancelled = refs.find(
      (r: Record<string, unknown>) => r.status === "cancelled",
    );
    expect(cancelled).toMatchObject({
      changed: null,
      resulting_revision: null,
    });
    cancelled.changed = false;
    expect(() => parseFamilyTripLifecycleExport(d)).toThrow();
  });
  it("refuses a document larger than the existing8MiB cap", () => {
    expect(() =>
      readFamilyTripLifecycleExportDocument(" ".repeat(8388609)),
    ).toThrow();
  });
});
