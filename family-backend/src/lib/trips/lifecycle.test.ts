import { describe, expect, it } from "vitest";
import {
  parseTripLifecycleAck,
  parseTripLifecycleCommand,
  parseTripLifecycleContext,
  parseTripLifecycleOutcome,
  prepareTripLifecycleCommand,
} from "./lifecycle";
const id = (n: number) =>
  `30000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const scope = {
  version: 1,
  layer: "published",
  trip_id: id(1),
  family_id: id(2),
  user_id: id(3),
  person_id: id(4),
  session_id: id(5),
};
const context = {
  format: "family.trip-lifecycle-context.v1",
  scope,
  trip: { revision: 7, archived_at: null, deleted_at: null },
  admission: { commands: true, native_controls: false },
};
const original = () => prepareTripLifecycleCommand(context, "archive", id(6));
const ack = () => ({
  format: "family.trip-lifecycle-ack.v1",
  operation_id: id(6),
  trip_id: id(1),
  action: "archive",
  status: "committed",
  changed: true,
  revision_before: 7,
  revision_after: 8,
  archived_at: "2026-12-09T14:00:00+00:00",
  deleted_at: null,
  read_current_required: true,
});
describe("Observed Trip lifecycle contract", () => {
  it("retains the observed actor and revision without sharing mutable context objects", () => {
    const p = original();
    expect(p.scope).toEqual(scope);
    expect(p.scope).not.toBe(scope);
    expect(p.expected_revision).toBe(7);
    expect(parseTripLifecycleAck(ack(), p).read_current_required).toBe(true);
  });
  it.each([0, -1, 1.5, "7", null, Number.MAX_SAFE_INTEGER + 1])(
    "refuses invented or unsafe revision %s",
    (revision) => {
      expect(() =>
        parseTripLifecycleCommand({
          ...original(),
          expected_revision: revision,
        }),
      ).toThrow();
    },
  );
  it.each([
    { ...context, extra: true },
    { ...context, admission: { commands: true, native_controls: true } },
    { ...context, scope: { ...scope, family_id: null } },
    {
      ...context,
      trip: { ...context.trip, revision: Number.MAX_SAFE_INTEGER },
    },
  ])("refuses a partial, foreign-format or unbounded context", (c) =>
    expect(() => parseTripLifecycleContext(c)).toThrow(),
  );
  it("requires restore before archive/unarchive of a trashed Trip", () => {
    const c = {
      ...context,
      trip: { ...context.trip, deleted_at: "2026-12-09T14:00:00Z" },
    };
    expect(() => prepareTripLifecycleCommand(c, "archive", id(6))).toThrow();
    expect(prepareTripLifecycleCommand(c, "restore", id(6)).action).toBe(
      "restore",
    );
  });
  it.each([
    { operation_id: id(7) },
    { trip_id: id(8) },
    { action: "trash" },
    { revision_before: 6 },
    { revision_after: 9 },
    { changed: false },
    { archived_at: null },
    { deleted_at: "2026-12-09T14:00:00Z" },
    { read_current_required: false },
    { extra: true },
  ])("rejects a mismatched or impossible acknowledgement", (change) => {
    expect(() =>
      parseTripLifecycleAck({ ...ack(), ...change }, original()),
    ).toThrow();
  });
  it("allows a no-op only with the same revision and desired lifecycle", () => {
    expect(
      parseTripLifecycleAck(
        { ...ack(), changed: false, revision_after: 7 },
        original(),
      ).changed,
    ).toBe(false);
  });
  it("requires a cancellation tombstone without invented resulting state", () => {
    const cancelled = {
      ...ack(),
      status: "cancelled",
      changed: null,
      revision_after: null,
      archived_at: null,
    };
    expect(parseTripLifecycleAck(cancelled, original()).status).toBe(
      "cancelled",
    );
    expect(() =>
      parseTripLifecycleAck({ ...cancelled, changed: false }, original()),
    ).toThrow();
  });
  it("allows a new current session to reconcile an exact old original", () => {
    const result = parseTripLifecycleOutcome(
      {
        format: "family.trip-lifecycle-outcome.v1",
        operation_id: id(6),
        current_scope: { ...scope, session_id: id(9) },
        status: "committed",
        acknowledgement: ack(),
      },
      original(),
    );
    expect(result.acknowledgement).toEqual(ack());
    expect(original().scope.session_id).toBe(id(5));
  });
  it.each(["family_id", "user_id", "person_id", "trip_id"])(
    "refuses recovery for a different %s",
    (key) => {
      expect(() =>
        parseTripLifecycleOutcome(
          {
            format: "family.trip-lifecycle-outcome.v1",
            operation_id: id(6),
            current_scope: { ...scope, [key]: id(99) },
            status: "committed",
            acknowledgement: ack(),
          },
          original(),
        ),
      ).toThrow();
    },
  );
  it("never treats an unknown outcome as a committed save", () => {
    const r = {
      format: "family.trip-lifecycle-outcome.v1",
      operation_id: id(6),
      current_scope: scope,
      status: "unknown",
      acknowledgement: null,
    };
    expect(parseTripLifecycleOutcome(r, original()).acknowledgement).toBeNull();
    expect(() =>
      parseTripLifecycleOutcome({ ...r, acknowledgement: ack() }, original()),
    ).toThrow();
    expect(() =>
      parseTripLifecycleOutcome({ ...r, status: "committed" }, original()),
    ).toThrow();
  });
});
