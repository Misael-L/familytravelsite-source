import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  createTripPlanningCopyCancellationClient as createClient,
  parseTripPlanningCopyRecoveryOutcome as parse,
  parseTripPlanningCopyCancellation,
} from "../src/lib/costs/tripPlanningCopyCancellation";
import { parseTripPlanningCopyOutcome } from "../src/lib/costs/tripPlanningCopy";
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
  other = "fc293000-0000-4000-8000-000000000001";
const original = () => structuredClone(r.original),
  cancelled = () => structuredClone(r.cancelled_outcome);
function setup() {
  const o = original(),
    current = {
      source: o.source_url,
      scope: structuredClone(o.command.scope),
      surface: "web",
      active: true,
    };
  const owner = {
    source: () => current.source,
    scope: () => current.scope,
    assertCurrent: () => {
      if (!current.active) throw Error("Disposed");
    },
    get surface() {
      return current.surface as "web" | "native";
    },
  };
  const port = {
    outcome: vi.fn(async (_p: unknown, _cancel: boolean) => cancelled()),
  };
  return { o, current, owner, port, client: createClient(port, owner) };
}
describe("explicit terminal planning copy cancellation", () => {
  it("binds the actual local fixture to the exact migration", () => {
    expect(f.complete && f.synthetic_only).toBe(true);
    expect(f.format).toBe("family.planning-copy-cancellation293-fixture.v1");
    expect(
      createHash("sha256")
        .update(
          readFileSync(
            resolve(
              import.meta.dirname,
              "../../supabase/migrations/20261207235644_family_planning_copy_cancellation.sql",
            ),
          ),
        )
        .digest("hex"),
    ).toBe(f.source_migration_sha256);
  });
  it.each([
    "unknown_outcome",
    "cancelled_outcome",
    "closed_gate_outcome",
    "successor_known_outcome",
  ])("reads %s against the retained original", (key) => {
    const x = parse(r[key], original());
    expect(x.status).toBe(r[key].status);
    expect(Object.isFrozen(x)).toBe(true);
  });
  it.each([
    ["committed_original", "committed_outcome"],
    ["race_original", "race_outcome"],
    ["successor_original", "successor_cancelled_outcome"],
  ])("binds %s to its own outcome", (o, c) => {
    expect(parse(r[c], r[o]).status).toBe(r[c].status);
  });
  it("keeps an older reader from accepting terminal cancellation", () =>
    expect(() =>
      parseTripPlanningCopyOutcome(cancelled(), original().command),
    ).toThrow());
  const mutations: Array<[string, (v: any) => void]> = [
    ["old format", (v) => (v.format = "family.trip-planning-copy-outcome.v1")],
    [
      "future format",
      (v) => (v.format = "family.trip-planning-copy-outcome.v3"),
    ],
    ["wrong operation", (v) => (v.operation_id = other)],
    ["other account", (v) => (v.current_scope.user_id = other)],
    ["other Family", (v) => (v.current_scope.family_id = other)],
    ["other Person", (v) => (v.current_scope.person_id = other)],
    ["other Trip", (v) => (v.current_scope.trip_id = other)],
    ["unknown status", (v) => (v.status = "pending")],
    ["cancelled without receipt", (v) => (v.cancellation = null)],
    [
      "cancelled with applied acknowledgement",
      (v) => (v.acknowledgement = r.committed_outcome.acknowledgement),
    ],
    ["unknown with cancelled receipt", (v) => (v.status = "unknown")],
    ["committed with cancelled receipt", (v) => (v.status = "committed")],
    ["extra authority field", (v) => (v.dispatch = true)],
    ["receipt wrong format", (v) => (v.cancellation.format = "cancelled")],
    ["receipt wrong operation", (v) => (v.cancellation.operation_id = other)],
    ["receipt wrong source", (v) => (v.cancellation.source_trip_id = other)],
    [
      "receipt wrong original session",
      (v) => (v.cancellation.original_session_id = other),
    ],
    ["receipt weak digest", (v) => (v.cancellation.command_sha256 = "0")],
    [
      "receipt nonhex digest",
      (v) => (v.cancellation.command_sha256 = "z".repeat(64)),
    ],
    [
      "receipt invalid timestamp",
      (v) => (v.cancellation.cancelled_at = "2026-02-31T00:00:00.000000Z"),
    ],
    [
      "receipt zero year",
      (v) => (v.cancellation.cancelled_at = "0000-01-01T00:00:00.000000Z"),
    ],
    [
      "receipt not exact timestamp",
      (v) => (v.cancellation.cancelled_at = "2026-12-07T00:00:00Z"),
    ],
    [
      "receipt no reread fence",
      (v) => (v.cancellation.read_current_required = false),
    ],
    [
      "receipt contains financial original",
      (v) => (v.cancellation.command = original().command),
    ],
    ["oversized reply", (v) => (v.extra = "x".repeat(8388608))],
  ];
  it.each(mutations)("refuses %s", (name, mutate) => {
    const v = cancelled();
    mutate(v);
    expect(() => parse(v, original())).toThrow();
  });
  it("rejects malformed receipts directly", () => {
    expect(() => parseTripPlanningCopyCancellation(null)).toThrow();
    expect(() => parseTripPlanningCopyCancellation([])).toThrow();
  });
  it("only mutates through explicit cancellation and preserves the original", async () => {
    const s = setup(),
      before = JSON.stringify(s.o);
    await s.client.inspect(s.o);
    expect(s.port.outcome).toHaveBeenLastCalledWith(s.o.command, false);
    await s.client.cancel(s.o);
    expect(s.port.outcome).toHaveBeenLastCalledWith(s.o.command, true);
    expect(JSON.stringify(s.o)).toBe(before);
  });
  it("does not claim cancellation when the service returns unknown", async () => {
    const s = setup();
    s.port.outcome.mockResolvedValue(structuredClone(r.unknown_outcome));
    await expect(s.client.cancel(s.o)).rejects.toThrow();
    expect(s.port.outcome).toHaveBeenCalledTimes(1);
  });
  it("a completed copy remains committed when explicitly cancelling", async () => {
    const s = setup();
    s.o = structuredClone(r.committed_original);
    s.current.scope = structuredClone(s.o.command.scope);
    s.port.outcome.mockResolvedValue(structuredClone(r.committed_outcome));
    expect((await s.client.cancel(s.o)).status).toBe("committed");
  });
  it("allows a successor session to stop an older unseen original", async () => {
    const s = setup();
    s.o = structuredClone(r.successor_original);
    s.current.scope = structuredClone(
      r.successor_cancelled_outcome.current_scope,
    );
    s.port.outcome.mockResolvedValue(
      structuredClone(r.successor_cancelled_outcome),
    );
    expect((await s.client.cancel(s.o)).status).toBe("cancelled");
  });
  it("allows native inspection while refusing native cancellation before I/O", async () => {
    const s = setup();
    s.current.surface = "native";
    const client = createClient(s.port, s.owner);
    await expect(client.cancel(s.o)).rejects.toThrow();
    expect(s.port.outcome).not.toHaveBeenCalled();
    expect((await client.inspect(s.o)).status).toBe("cancelled");
  });
  const changes = [
    "source",
    "surface",
    "user_id",
    "family_id",
    "person_id",
    "trip_id",
    "session_id",
    "lifetime",
  ] as const;
  function change(s: ReturnType<typeof setup>, key: (typeof changes)[number]) {
    if (key === "source") s.current.source = "https://other.invalid";
    else if (key === "surface") s.current.surface = "native";
    else if (key === "lifetime") s.current.active = false;
    else s.current.scope[key] = other;
  }
  for (const method of ["inspect", "cancel"] as const) {
    it.each(changes.filter((x) => x !== "session_id"))(
      `${method} fences %s before I/O`,
      async (key) => {
        const s = setup();
        change(s, key);
        await expect(s.client[method](s.o)).rejects.toThrow();
        expect(s.port.outcome).not.toHaveBeenCalled();
      },
    );
    for (const fail of [false, true])
      it.each(changes)(
        `${method} fences %s after ${fail ? "failed" : "successful"} I/O`,
        async (key) => {
          const s = setup();
          let release!: (value: any) => void, reject!: (error: Error) => void;
          s.port.outcome.mockImplementation(
            () =>
              new Promise((resolve, refuse) => {
                release = resolve;
                reject = refuse;
              }),
          );
          const pending = s.client[method](s.o);
          change(s, key);
          if (fail) reject(Error("Transport failure"));
          else release(cancelled());
          await expect(pending).rejects.toThrow();
          expect(s.port.outcome).toHaveBeenCalledTimes(1);
        },
      );
  }
  it("never automatically retries a lost cancellation response", async () => {
    const s = setup();
    s.port.outcome.mockRejectedValue(Error("Lost reply"));
    await expect(s.client.cancel(s.o)).rejects.toThrow("Lost reply");
    expect(s.port.outcome).toHaveBeenCalledTimes(1);
    s.port.outcome.mockResolvedValue(cancelled());
    expect((await s.client.inspect(s.o)).status).toBe("cancelled");
    expect(s.port.outcome).toHaveBeenLastCalledWith(s.o.command, false);
  });
});
