import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it, vi } from "vitest";
import {
  createRemovalCopyClient,
  parseRemovalCopyAck,
  parseRemovalCopyCommand,
  parseRemovalCopyOriginal,
  parseRemovalCopyOutcome,
  parseRemovalCopyWriteContext,
  prepareRemovalCopyOriginal,
} from "../src/lib/costs/removalCopy";
import { parseTripPlanningCopyOriginal } from "../src/lib/costs/tripPlanningCopy";
const f = JSON.parse(
  readFileSync(
    process.env.FAMILY_REMOVAL_COPY_CAPTURE_SQL_FIXTURE ||
      resolve(import.meta.dirname, "removalCopySqlFixture.json"),
    "utf8",
  ),
);
const r = f.records,
  o = r.original,
  p = o.command,
  id = "fc299000-0000-4000-8000-000000000021";
it("binds actual API fixtures to the immutable migration", () => {
  expect(f.complete && f.synthetic_only).toBe(true);
  expect(
    createHash("sha256")
      .update(
        readFileSync(
          resolve(
            import.meta.dirname,
            "../../supabase/migrations/20261208112419_family_removal_copy_capture.sql",
          ),
        ),
      )
      .digest("hex"),
  ).toBe(f.source_migration_sha256);
});
it("preserves the admitted context, exact original, complete ack and frozen histories", () => {
  const original = parseRemovalCopyOriginal(o);
  expect(original).toEqual(o);
  expect(Object.isFrozen(original.command.context.observation)).toBe(true);
  expect(parseRemovalCopyWriteContext(r.write_context)).toEqual(
    r.write_context,
  );
  const ack = parseRemovalCopyAck(r.ack, p);
  expect(ack).toEqual(r.ack);
  expect(Object.isFrozen(ack.receipt.removals)).toBe(true);
});
it("prepares a new original only from admitted v2 context", () => {
  expect(
    prepareRemovalCopyOriginal({
      source_url: o.source_url,
      operation_id: p.operation_id,
      title: p.title,
      write_context: r.write_context,
    }),
  ).toEqual(o);
  expect(() =>
    prepareRemovalCopyOriginal({
      source_url: o.source_url,
      operation_id: p.operation_id,
      title: p.title,
      write_context: {
        ...r.write_context,
        admission: { commands: false, native_controls: false },
      },
    }),
  ).toThrow();
});
it("keeps v2 out of old dispatch and preserves exact opaque digests", () => {
  expect(() => parseTripPlanningCopyOriginal(o)).toThrow();
  expect(parseRemovalCopyAck(r.ack, p).receipt.removals.source_sha256).toBe(
    p.context.observation.removal_history_sha256,
  );
  expect(
    r.ack.financial_origins.every(
      (x: any) => x.template_money.total_minor === "9007199254740993",
    ),
  ).toBe(true);
});
it.each(["unknown_outcome", "committed_outcome", "successor_outcome"])(
  "validates actual %s without changing original sign-in",
  (key) => {
    const before = JSON.stringify(o);
    expect(parseRemovalCopyOutcome(r[key], p)).toEqual(r[key]);
    expect(JSON.stringify(o)).toBe(before);
  },
);
it.each([
  "format",
  "hash",
  "policy",
  "extra",
  "missing",
  "destination",
  "planning",
  "amount",
])("rejects %s acknowledgement corruption", (kind) => {
  const a = structuredClone(r.ack);
  if (kind === "format") a.format = "family.trip-planning-copy-ack.v1";
  if (kind === "hash") a.receipt.removals.source_sha256 = "0".repeat(64);
  if (kind === "policy") a.receipt.removals.history_policy = "replay";
  if (kind === "extra") a.private_originals = [];
  if (kind === "missing") delete a.receipt.removals;
  if (kind === "destination") a.destination_trip_id = p.source_trip_id;
  if (kind === "planning")
    a.planning_origins[0].template_planning.planning_revision = "999";
  if (kind === "amount")
    a.financial_origins[0].template_money.total_minor = "9007199254740992";
  expect(() => parseRemovalCopyAck(a, p)).toThrow();
});
it.each([
  "cancelled",
  "wrong-operation",
  "wrong-family",
  "old-format",
  "unknown-ack",
  "missing-ack",
])("rejects %s recovery instead of synthesizing terminal state", (kind) => {
  const a = structuredClone(r.committed_outcome);
  if (kind === "cancelled") a.status = "cancelled";
  if (kind === "wrong-operation") a.operation_id = id;
  if (kind === "wrong-family") a.current_scope.family_id = id;
  if (kind === "old-format") a.format = "family.trip-planning-copy-outcome.v2";
  if (kind === "unknown-ack") a.status = "unknown";
  if (kind === "missing-ack") a.acknowledgement = null;
  expect(() => parseRemovalCopyOutcome(a, p)).toThrow();
});
function harness() {
  const scope = { ...p.scope };
  let source = o.source_url,
    live = true,
    surface: "web" | "native" = "web";
  const owner = {
    source: () => source,
    scope: () => scope,
    get surface() {
      return surface;
    },
    assertCurrent() {
      if (!live) throw Error("disposed");
    },
  };
  const port = {
    writeContext: vi.fn(async (_trip: string) =>
      structuredClone(r.write_context),
    ),
    save: vi.fn(async (_command: typeof p) => structuredClone(r.ack)),
    outcome: vi.fn(async (_command: typeof p) => ({
      ...structuredClone(r.committed_outcome),
      current_scope: { ...scope },
    })),
  };
  return {
    scope,
    owner,
    port,
    client: createRemovalCopyClient(port, owner),
    change(kind: string) {
      if (kind === "source") source = "https://changed.example.test";
      else if (kind === "host") live = false;
      else if (kind === "surface") surface = "native";
      else scope[kind] = id;
    },
  };
}
it("dispatches only the retained exact original and returns a detached acknowledgement", async () => {
  const h = harness();
  expect(await h.client.save(o)).toEqual(r.ack);
  expect(h.port.save).toHaveBeenCalledExactlyOnceWith(p);
  expect(h.port.save.mock.calls[0][0]).not.toBe(p);
});
it("successor inspection retains the original command rather than resending it", async () => {
  const h = harness();
  h.scope.session_id = id;
  const result = await h.client.outcome(o);
  expect(result.current_scope.session_id).toBe(id);
  expect(h.port.outcome).toHaveBeenCalledWith(p);
  await expect(h.client.save(o)).rejects.toThrow();
  expect(h.port.save).not.toHaveBeenCalled();
});
it("unknown inspection performs no retry, save or cancellation", async () => {
  const h = harness();
  h.port.outcome.mockResolvedValueOnce(r.unknown_outcome);
  expect((await h.client.outcome(o)).status).toBe("unknown");
  expect(h.port.save).not.toHaveBeenCalled();
  expect(h.port.outcome).toHaveBeenCalledTimes(1);
});
it("native reads do not admit native writes", async () => {
  const h = harness();
  h.change("surface");
  await expect(h.client.save(o)).rejects.toThrow();
  expect(h.port.save).not.toHaveBeenCalled();
});
it.each([
  "source",
  "host",
  "surface",
  "user_id",
  "person_id",
  "family_id",
  "trip_id",
  "session_id",
])("fences %s changes after successful and rejected I/O", async (key) => {
  for (const reject of [false, true]) {
    const h = harness();
    h.port.save.mockImplementationOnce(async () => {
      h.change(key);
      if (reject) throw Error("lost reply");
      return r.ack;
    });
    await expect(h.client.save(o)).rejects.toThrow();
    expect(h.port.save).toHaveBeenCalledTimes(1);
  }
});
it("refuses old command and unknown fields without dispatch", () => {
  expect(() =>
    parseRemovalCopyCommand({
      ...p,
      format: "family.trip-planning-copy-command.v1",
    }),
  ).toThrow();
  expect(() => parseRemovalCopyCommand({ ...p, retry: true })).toThrow();
});
