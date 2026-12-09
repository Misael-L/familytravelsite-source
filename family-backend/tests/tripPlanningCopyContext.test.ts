import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  assertTripPlanningCopyDraftCurrent,
  createTripPlanningCopyContextReader,
  parseTripPlanningCopyContext,
  parseTripPlanningCopyDraft,
  prepareTripPlanningCopyDraft,
} from "../src/lib/costs/tripPlanningCopyContext";
const f = JSON.parse(
  readFileSync(
    process.env.FAMILY_PLANNING_COPY_CONTEXT_SQL_FIXTURE ??
      resolve(import.meta.dirname, "tripPlanningCopyContextSqlFixture.json"),
    "utf8",
  ),
);
const r = f.records as any;
const other = "fc290000-0000-4000-8000-000000000001";
const sample = () => structuredClone(r.initial);
const draft = (context = sample()) =>
  prepareTripPlanningCopyDraft({
    source_url: "https://fixture.invalid",
    operation_id: other,
    title: "Synthetic copied plan",
    context,
  });
function setup() {
  const context = sample(),
    current = {
      scope: structuredClone(context.scope),
      source: "https://fixture.invalid",
      surface: "web",
      active: true,
    };
  const owner = {
    assertCurrent: () => {
      if (!current.active) throw Error("Disposed");
    },
    scope: () => current.scope,
    source: () => current.source,
    get surface() {
      return current.surface as "web" | "native";
    },
  };
  const port = vi.fn(async (_trip: string) => structuredClone(context));
  const reader = createTripPlanningCopyContextReader(port, owner);
  return { context, current, owner, port, reader };
}
describe("observed source for planning-aware copy", () => {
  it("binds the actual fixture to the exact source migration", () => {
    expect(f.format).toBe("family.planning-copy-context290-fixture.v1");
    expect(f.complete && f.synthetic_only).toBe(true);
    expect(
      createHash("sha256")
        .update(
          readFileSync(
            resolve(
              import.meta.dirname,
              "../../supabase/migrations/20261207223146_family_planning_copy_observation.sql",
            ),
          ),
        )
        .digest("hex"),
    ).toBe(f.source_migration_sha256);
  });
  it.each([
    "empty",
    "initial",
    "author_context",
    "counts",
    "cleared",
    "noop",
    "pending",
    "rejected",
    "cancelled",
    "before_currency",
    "currency_changed",
    "after_race",
    "race_read",
    "deleted",
    "successor",
  ])("validates actual %s without upgrading admission", (key) => {
    const input = structuredClone(r[key]),
      before = JSON.stringify(input),
      context = parseTripPlanningCopyContext(input);
    expect(context).toEqual(input);
    expect(JSON.stringify(input)).toBe(before);
    expect(Object.isFrozen(context.financial.entries)).toBe(true);
    expect(Object.isFrozen(context.observation)).toBe(true);
    expect(context.admission).toEqual({
      commands: false,
      native_controls: false,
    });
  });
  it("preserves unsafe-integer money as strings and never infers persons from allocations", () => {
    const c = parseTripPlanningCopyContext(sample());
    expect(c.financial.entries[0].state.total_minor).toBe("9007199254740993");
    expect(c.planning[0].desired).toEqual({
      format: "family.expense-planning-desired.v1",
      person_count: null,
      day_count: null,
    });
  });
  it("retains a cleared clock without converting it into an unwritten assumption", () => {
    const c = parseTripPlanningCopyContext(r.cleared);
    expect(c.planning[0].planning_revision).toBe("2");
    expect(c.planning[0].desired.person_count).toBeNull();
    expect(() =>
      assertTripPlanningCopyDraftCurrent(draft(r.initial), c),
    ).toThrow();
  });
  it("detects no-op Direct history and rejected proposal history independently of Trip/count clocks", () => {
    expect(r.cleared.financial).toEqual(r.noop.financial);
    expect(r.cleared.planning).toEqual(r.noop.planning);
    expect(() =>
      assertTripPlanningCopyDraftCurrent(draft(r.cleared), r.noop),
    ).toThrow();
    expect(r.pending.financial).toEqual(r.rejected.financial);
    expect(r.pending.planning).toEqual(r.rejected.planning);
    expect(() =>
      assertTripPlanningCopyDraftCurrent(draft(r.pending), r.rejected),
    ).toThrow();
  });
  it("detects changed current precision without repricing historical amounts", () => {
    expect(r.before_currency.financial.entries).toEqual(
      r.currency_changed.financial.entries,
    );
    expect(() =>
      assertTripPlanningCopyDraftCurrent(
        draft(r.before_currency),
        r.currency_changed,
      ),
    ).toThrow();
  });
  it("owns and freezes preparation and never provides a copy dispatcher", () => {
    const c = sample(),
      input = {
        source_url: "https://fixture.invalid/",
        operation_id: other,
        title: "  Proposed copy  ",
        context: c,
      },
      d = prepareTripPlanningCopyDraft(input);
    expect(d.title).toBe("Proposed copy");
    expect(d.source_url).toBe("https://fixture.invalid");
    c.observation.source_sha256 = "0".repeat(64);
    expect(d.context.observation.source_sha256).not.toBe(
      c.observation.source_sha256,
    );
    expect(Object.isFrozen(d.context.financial.entries[0].state)).toBe(true);
    expect((d as any).command).toBeUndefined();
    expect((d as any).save).toBeUndefined();
  });
  it("accepts an unchanged preparation without mutation or rebase", () => {
    const d = draft(),
      text = JSON.stringify(d);
    assertTripPlanningCopyDraftCurrent(d, sample());
    expect(JSON.stringify(d)).toBe(text);
  });
  it.each([
    [
      "unknown root field",
      (c: any) => {
        c.copy_enabled = true;
      },
    ],
    [
      "unknown generation",
      (c: any) => {
        c.format = "family.trip-planning-copy-context.v2";
      },
    ],
    [
      "partial source",
      (c: any) => {
        c.complete = false;
      },
    ],
    [
      "write admission",
      (c: any) => {
        c.admission.commands = true;
      },
    ],
    [
      "native admission",
      (c: any) => {
        c.admission.native_controls = true;
      },
    ],
    [
      "copy approvals policy",
      (c: any) => {
        c.policy.history = "replay";
      },
    ],
    [
      "copy receipts policy",
      (c: any) => {
        c.policy.receipts = "copy";
      },
    ],
    [
      "shared destination clock",
      (c: any) => {
        c.policy.planning = "source_clock";
      },
    ],
    [
      "mismatched actual scope",
      (c: any) => {
        c.scope.user_id = other;
      },
    ],
    [
      "missing count state",
      (c: any) => {
        c.planning = [];
      },
    ],
    [
      "duplicate count state",
      (c: any) => {
        c.planning.push(structuredClone(c.planning[0]));
      },
    ],
    [
      "foreign count identity",
      (c: any) => {
        c.planning[0].expense_id = other;
      },
    ],
    [
      "zero count",
      (c: any) => {
        c.planning[0].desired.person_count = 0;
      },
    ],
    [
      "fractional count",
      (c: any) => {
        c.planning[0].desired.person_count = 1.5;
      },
    ],
    [
      "unwritten counts",
      (c: any) => {
        c.planning[0].desired.person_count = 2;
      },
    ],
    [
      "wrong collection clock",
      (c: any) => {
        c.observation.expense_collection_revision = "9999";
      },
    ],
    [
      "wrong Trip clock",
      (c: any) => {
        c.observation.trip_revision++;
      },
    ],
    [
      "numeric collection clock",
      (c: any) => {
        c.observation.expense_collection_revision = 1;
      },
    ],
    [
      "malformed history digest",
      (c: any) => {
        c.observation.governance_history_sha256 = "invalid";
      },
    ],
    [
      "missing currency digest",
      (c: any) => {
        delete c.observation.currencies_sha256;
      },
    ],
    [
      "extra private bodies",
      (c: any) => {
        c.observation.commands = [];
      },
    ],
    [
      "rounded money",
      (c: any) => {
        c.financial.entries[0].state.total_minor = 9007199254740993;
      },
    ],
    [
      "missing FX fact",
      (c: any) => {
        delete c.financial.entries[0].fx;
      },
    ],
    [
      "incomplete financial count",
      (c: any) => {
        c.financial.counts.expenses++;
      },
    ],
  ] as const)("refuses %s", (_label, change) => {
    const c = sample();
    change(c);
    expect(() => parseTripPlanningCopyContext(c)).toThrow();
  });
  it.each([
    [
      "empty title",
      (d: any) => {
        d.title = "";
      },
    ],
    [
      "noncanonical title",
      (d: any) => {
        d.title = "  Copy ";
      },
    ],
    [
      "control character",
      (d: any) => {
        d.title = "Copy\nplan";
      },
    ],
    [
      "oversized title",
      (d: any) => {
        d.title = "x".repeat(201);
      },
    ],
    [
      "Trip key collision",
      (d: any) => {
        d.operation_id = d.context.scope.trip_id;
      },
    ],
    [
      "expense key collision",
      (d: any) => {
        d.operation_id = d.context.planning[0].expense_id;
      },
    ],
    [
      "non-source URL",
      (d: any) => {
        d.source_url = "https://fixture.invalid/path";
      },
    ],
    [
      "credential URL",
      (d: any) => {
        d.source_url = "https://user:secret@fixture.invalid";
      },
    ],
    [
      "query URL",
      (d: any) => {
        d.source_url = "https://fixture.invalid/?token=x";
      },
    ],
    [
      "executable format",
      (d: any) => {
        d.format = "family.trip-planning-copy-command.v1";
      },
    ],
  ] as const)("refuses preparation with %s", (_label, change) => {
    const d = structuredClone(draft());
    change(d);
    expect(() => parseTripPlanningCopyDraft(d)).toThrow();
  });
  it("enforces the input bound before any transport", () => {
    const c = sample();
    (c as any).padding = "x".repeat(8388608);
    expect(() => parseTripPlanningCopyContext(c)).toThrow();
  });
  it("accepts the actual current source only through the supplied read port", async () => {
    const s = setup();
    expect(await s.reader(s.context.scope.trip_id)).toEqual(s.context);
    expect(s.port).toHaveBeenCalledTimes(1);
  });
  it("rejects another Trip response without fallback", async () => {
    const s = setup();
    await expect(s.reader(other)).rejects.toThrow();
    expect(s.port).not.toHaveBeenCalled();
  });
  it.each([
    "source",
    "surface",
    "account",
    "Family",
    "Person",
    "Trip",
    "session",
    "lifetime",
  ])("fences %s changes after I/O", async (key) => {
    const s = setup();
    let release!: (v: any) => void;
    s.port.mockImplementation(
      () =>
        new Promise((resolve) => {
          release = resolve;
        }),
    );
    const pending = s.reader(s.context.scope.trip_id);
    if (key === "source") s.current.source = "https://other.invalid";
    else if (key === "surface") s.current.surface = "native";
    else if (key === "lifetime") s.current.active = false;
    else
      s.current.scope[
        {
          account: "user_id",
          Family: "family_id",
          Person: "person_id",
          Trip: "trip_id",
          session: "session_id",
        }[key] as keyof typeof s.current.scope
      ] = other as never;
    release(s.context);
    await expect(pending).rejects.toThrow();
    expect(s.port).toHaveBeenCalledTimes(1);
  });
  it("fences a rejected request too", async () => {
    const s = setup();
    s.port.mockImplementation(async () => {
      s.current.active = false;
      throw Error("Backend");
    });
    await expect(s.reader(s.context.scope.trip_id)).rejects.toThrow("Disposed");
    expect(s.port).toHaveBeenCalledTimes(1);
  });
  it("refuses stale returned scope even if the owner did not change", async () => {
    const s = setup();
    s.port.mockResolvedValue(structuredClone(r.successor));
    await expect(s.reader(s.context.scope.trip_id)).rejects.toThrow();
  });
});
