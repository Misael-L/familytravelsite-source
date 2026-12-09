import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  assertRemovalCopyDraftCurrent,
  createRemovalCopyContextReader,
  parseRemovalCopyContext,
  parseRemovalCopyDraft,
  prepareRemovalCopyDraft,
} from "../src/lib/costs/removalCopyContext";
import { parseTripPlanningCopyContext } from "../src/lib/costs/tripPlanningCopyContext";
import { parseTripPlanningCopyCommand } from "../src/lib/costs/tripPlanningCopy";
const f = JSON.parse(
  readFileSync(
    process.env.FAMILY_REMOVAL_COPY_CONTEXT_SQL_FIXTURE ||
      resolve(import.meta.dirname, "removalCopyContextSqlFixture.json"),
    "utf8",
  ),
);
const r = f.records,
  sample = () => structuredClone(r.initial),
  op = "fc298000-0000-4000-8000-000000000021";
const draft = (c = sample()) =>
  prepareRemovalCopyDraft({
    source_url: "https://synthetic.example.test",
    operation_id: op,
    title: "Preserved source",
    context: c,
  });
describe("removal-aware copy source", () => {
  it.each(Object.keys(r))(
    "validates actual %s source without changing admission or original values",
    (key) => {
      const raw = structuredClone(r[key]),
        before = JSON.stringify(raw),
        c = parseRemovalCopyContext(raw);
      expect(c).toEqual(raw);
      expect(JSON.stringify(raw)).toBe(before);
      expect(Object.isFrozen(c.observation)).toBe(true);
      expect(c.admission).toEqual({ commands: false, native_controls: false });
      expect(c.policy.removals).toBe("immutable_source_lineage_without_replay");
    },
  );
  it("retains wide money and explicit planning without inferred allocations", () => {
    const c = parseRemovalCopyContext(sample());
    expect(c.financial.entries[0].state.total_minor).toBe("9007199254740993");
    expect(c.planning[0].desired).toMatchObject({
      person_count: 2,
      day_count: 3,
    });
  });
  it.each([
    "proposed",
    "rejected",
    "cancelled_review",
    "withdrawn",
    "cancelled",
    "approved",
    "direct_removed",
  ])("invalidates an original after %s history", (key) => {
    const original = draft(),
      before = JSON.stringify(original);
    expect(() => assertRemovalCopyDraftCurrent(original, r[key])).toThrow();
    expect(JSON.stringify(original)).toBe(before);
  });
  it("detects private cancellation and a rejection even when money/planning clocks do not change", () => {
    for (const [before, after] of [
      ["initial", "proposed"],
      ["proposed", "rejected"],
      ["before_cancel", "cancelled"],
    ]) {
      expect(r[before].financial).toEqual(r[after].financial);
      expect(r[before].planning).toEqual(r[after].planning);
      expect(r[before].observation.removal_history_sha256).not.toBe(
        r[after].observation.removal_history_sha256,
      );
      expect(() =>
        assertRemovalCopyDraftCurrent(draft(r[before]), r[after]),
      ).toThrow();
    }
  });
  it("preserves deleted-subject history when no live expense remains", () => {
    expect(r.deleted.financial.entries).toEqual([]);
    expect(r.deleted.planning).toEqual([]);
    expect(r.deleted.observation.removal_history_sha256).not.toBe(
      r.empty.observation.removal_history_sha256,
    );
  });
  it("cannot downgrade v2 to the old preparation or copy-command dialect", () => {
    expect(() => parseTripPlanningCopyContext(sample())).toThrow();
    expect(() =>
      parseTripPlanningCopyCommand({
        ...draft(),
        format: "family.trip-planning-copy-command.v1",
        source_trip_id: sample().scope.trip_id,
        scope: sample().scope,
      }),
    ).toThrow();
  });
  it("owns the draft source and trims only the explicitly new title", () => {
    const c = sample(),
      d = prepareRemovalCopyDraft({
        source_url: "https://synthetic.example.test/",
        operation_id: op,
        title: "  New proposal  ",
        context: c,
      });
    expect(d.title).toBe("New proposal");
    c.observation.removal_history_sha256 = "0".repeat(64);
    expect(d.context).toEqual(sample());
    expect(parseRemovalCopyDraft(d)).toEqual(d);
    expect(() => assertRemovalCopyDraftCurrent(d, sample())).not.toThrow();
  });
  it.each([
    "format",
    "missing",
    "digest",
    "extra",
    "policy",
    "admission",
    "scope",
    "planning",
    "size",
  ])("refuses %s corruption", (key) => {
    const c: any = sample();
    if (key === "format") c.format = "family.trip-planning-copy-context.v1";
    if (key === "missing") delete c.observation.removal_history_sha256;
    if (key === "digest") c.observation.removal_history_sha256 = "not-a-hash";
    if (key === "extra") c.observation.private_history_count = 1;
    if (key === "policy") c.policy.removals = "replay";
    if (key === "admission") c.admission.commands = true;
    if (key === "scope") c.scope.session_id = op;
    if (key === "planning") c.planning = [];
    if (key === "size") c.financial.entries[0].state.note = "x".repeat(8388609);
    expect(() => parseRemovalCopyContext(c)).toThrow();
  });
  it.each([
    "source",
    "user_id",
    "family_id",
    "person_id",
    "trip_id",
    "session_id",
    "surface",
    "disposed",
    "rejected",
  ])("fences %s changes after I/O", async (key) => {
    const c = sample(),
      scope = { ...c.scope };
    let source = "https://synthetic.example.test",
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
    const port = vi.fn(async () => {
      if (key === "source") source = "https://other.example.test";
      else if (key === "surface") surface = "native";
      else if (key === "disposed") live = false;
      else if (key === "rejected") {
        scope.session_id = op;
        throw Error("lost reply");
      } else scope[key] = op;
      return c;
    });
    await expect(
      createRemovalCopyContextReader(port, owner)(c.scope.trip_id),
    ).rejects.toThrow();
    expect(port).toHaveBeenCalledOnce();
  });
});
