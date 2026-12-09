import { describe, expect, it } from "vitest";
import fixture from "./bookingLifecycleExportSqlFixture.json";
import {
  parseFamilyBookingLifecycleExport,
  readFamilyBookingLifecycleExportDocument,
} from "../src/lib/exports/bookingLifecycleExport";
const clone = () => structuredClone(fixture.owner);
describe("preserve-only booking lifecycle exports from real SQL and Edge", () => {
  it.each(["owner", "peer"] as const)(
    "validates %s history without borrowing another author’s originals",
    (who) => {
      const raw = structuredClone(fixture[who]);
      const result = parseFamilyBookingLifecycleExport(raw);
      expect(result.schemaVersion).toBe(17);
      expect(result.bookingLifecycleEvidence).toMatchObject({
        mode: "preserve_only",
        replayAllowed: false,
        ownedCommands: who === "owner" ? 4 : 2,
        resolutions: 2,
      });
      expect(result.snapshot).toEqual(raw);
      expect(Object.isFrozen(result.snapshot)).toBe(true);
      expect(Object.isFrozen(raw)).toBe(false);
      expect(
        readFamilyBookingLifecycleExportDocument(JSON.stringify(raw)),
      ).toEqual(result);
    },
  );
  const mutations: Record<string, (d: ReturnType<typeof clone>) => void> = {
    "older format": (d) => {
      d.schema_version = 16;
    },
    "replay policy": (d) => {
      d.booking_lifecycle_restore_policy.replay_allowed = true;
    },
    "foreign trip": (d) => {
      d.tables.booking_lifecycle_trip_references_v1[0].family_id =
        d.requester_user_id;
    },
    "duplicate state": (d) => {
      d.tables.trip_reservation_lifecycle.push(
        structuredClone(d.tables.trip_reservation_lifecycle[0]),
      );
      d.row_counts.trip_reservation_lifecycle++;
    },
    "wrong state target": (d) => {
      d.tables.trip_reservation_lifecycle[0].trip_id = d.requester_user_id;
    },
    "unsafe state revision": (d) => {
      d.tables.trip_reservation_lifecycle[0].revision =
        Number.MAX_SAFE_INTEGER + 1;
    },
    "another author original": (d) => {
      d.tables.booking_lifecycle_intents[0].actor_user_id = d.family_id;
    },
    "wrong historical sign-in": (d) => {
      d.tables.booking_lifecycle_intents[0].original_session_id =
        d.requester_user_id;
    },
    "command digest": (d) => {
      d.tables.booking_lifecycle_intents[0].command_sha256 = "bad";
    },
    "missing proposal reference": (d) => {
      d.tables.booking_lifecycle_intent_references_v1 = [];
      d.row_counts.booking_lifecycle_intent_references_v1 = 0;
    },
    "wrong decision reference": (d) => {
      d.tables.booking_lifecycle_resolutions[0].proposal_id =
        d.requester_user_id;
    },
    "row counts": (d) => {
      d.row_counts.booking_lifecycle_intents++;
    },
  };
  it.each(Object.entries(mutations))(
    "rejects %s while preserving the caller’s data",
    (_name, mutate) => {
      const raw = clone();
      mutate(raw);
      const before = structuredClone(raw);
      expect(() => parseFamilyBookingLifecycleExport(raw)).toThrow();
      expect(raw).toEqual(before);
    },
  );
  it("rejects peer command disclosure even when the extra data is well-formed", () => {
    const raw: unknown = clone();
    const d = raw as {
      tables: {
        booking_lifecycle_intent_references_v1: Record<string, unknown>[];
        booking_lifecycle_intents: Record<string, unknown>[];
      };
    };
    d.tables.booking_lifecycle_intent_references_v1[0].command =
      d.tables.booking_lifecycle_intents[0].command;
    expect(() => parseFamilyBookingLifecycleExport(raw)).toThrow();
  });
  it("keeps the managed8MiB bound before parsing JSON", () => {
    expect(() =>
      readFamilyBookingLifecycleExportDocument(" ".repeat(8388609)),
    ).toThrow();
    expect(() => readFamilyBookingLifecycleExportDocument("{")).toThrow();
  });
});

it("rejects a changed review decision and a receipt from another booking", () => {
  for (const field of ["decision", "target"]) {
    const raw = clone();
    const review = (
      raw.tables.booking_lifecycle_intents as unknown as Record<
        string,
        unknown
      >[]
    ).find((r) => r.kind === "review");
    expect(review).toBeDefined();
    const ack = review!.acknowledgement as Record<string, unknown>;
    if (field === "decision") ack.decision = "approved";
    else
      (ack.result as Record<string, unknown>).reservation_id =
        raw.requester_user_id;
    expect(() => parseFamilyBookingLifecycleExport(raw)).toThrow();
  }
});
it("rejects a shared resolution that contradicts its retained own review", () => {
  const raw = clone();
  const r = raw.tables.booking_lifecycle_resolutions.find(
    (r) => r.decision === "rejected",
  );
  expect(r).toBeDefined();
  r!.decision = "approved";
  expect(() => parseFamilyBookingLifecycleExport(raw)).toThrow();
});
