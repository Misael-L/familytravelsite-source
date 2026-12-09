import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  createTripPlanningCopyClient,
  parseTripPlanningCopyAck,
  parseTripPlanningCopyCommand,
  parseTripPlanningCopyOriginal,
  parseTripPlanningCopyOutcome,
  parseTripPlanningCopyWriteContext,
  prepareTripPlanningCopyOriginal,
} from "../src/lib/costs/tripPlanningCopy";
const f = JSON.parse(
  readFileSync(
    process.env.FAMILY_PLANNING_COPY_SQL_FIXTURE ??
      resolve(import.meta.dirname, "tripPlanningCopySqlFixture.json"),
    "utf8",
  ),
);
const r = f.records as any,
  other = "fc291000-0000-4000-8000-000000000001";
const original = () => structuredClone(r.original),
  ack = () => structuredClone(r.ack);
const positive = (a: any) =>
  a.planning_origins.find(
    (x: any) => x.source_planning.desired.person_count !== null,
  );
const cleared = (a: any) =>
  a.planning_origins.find(
    (x: any) =>
      x.source_planning.planning_revision !== "0" &&
      x.source_planning.desired.person_count === null,
  );
function setup() {
  const o = original(),
    current = {
      scope: structuredClone(o.command.scope),
      source: o.source_url,
      surface: "web",
      active: true,
    };
  const owner = {
    scope: () => current.scope,
    source: () => current.source,
    assertCurrent: () => {
      if (!current.active) throw Error("Disposed");
    },
    get surface() {
      return current.surface as "web" | "native";
    },
  };
  const port = {
    writeContext: vi.fn(async (_t: string) => structuredClone(r.write_context)),
    save: vi.fn(async (_p: unknown) => ack()),
    outcome: vi.fn(async (_p: unknown) => structuredClone(r.unknown_outcome)),
  };
  const client = createTripPlanningCopyClient(port, owner);
  return { o, current, owner, port, client };
}
describe("versioned atomic planning trip copy", () => {
  it("binds actual synthetic API evidence to the exact migration", () => {
    expect(f.format).toBe("family.planning-copy291-fixture.v1");
    expect(f.complete && f.synthetic_only).toBe(true);
    expect(
      createHash("sha256")
        .update(
          readFileSync(
            resolve(
              import.meta.dirname,
              "../../supabase/migrations/20261207225135_family_planning_trip_copy.sql",
            ),
          ),
        )
        .digest("hex"),
    ).toBe(f.source_migration_sha256);
  });
  it("requires the admitted copy write context to prepare an immutable original", () => {
    const input = structuredClone(r.write_context),
      o = prepareTripPlanningCopyOriginal({
        source_url: r.original.source_url + "/",
        operation_id: r.original.command.operation_id,
        title: "  " + r.original.command.title + "  ",
        write_context: input,
      });
    expect(o).toEqual(r.original);
    input.context.observation.source_sha256 = "0".repeat(64);
    expect(o.command.context.observation.source_sha256).not.toBe(
      input.context.observation.source_sha256,
    );
    expect(Object.isFrozen(o.command.context.financial.entries)).toBe(true);
    expect(() =>
      prepareTripPlanningCopyOriginal({
        source_url: r.original.source_url,
        operation_id: other,
        title: "Copy",
        write_context: r.write_context.context,
      }),
    ).toThrow();
  });
  it.each([
    ["original", "ack"],
    ["race_original", "race_ack"],
    ["empty_original", "empty_ack"],
  ])("validates actual %s and %s without changing either", (o, a) => {
    const before = JSON.stringify(r[a]),
      p = parseTripPlanningCopyOriginal(r[o]),
      parsed = parseTripPlanningCopyAck(r[a], p.command);
    expect(parsed).toEqual(r[a]);
    expect(JSON.stringify(r[a])).toBe(before);
    expect(Object.isFrozen(parsed.planning_origins)).toBe(true);
  });
  it.each([
    "unknown_outcome",
    "committed_outcome",
    "closed_gate_outcome",
    "successor_outcome",
  ])("validates actual %s against the retained original", (key) => {
    expect(parseTripPlanningCopyOutcome(r[key], r.original.command)).toEqual(
      r[key],
    );
  });
  it("retains exact money and independent destination clocks", () => {
    const a = parseTripPlanningCopyAck(ack(), original().command);
    expect(
      a.financial_origins.every(
        (o) =>
          o.template_money.total_minor === "9007199254740993" &&
          o.template_money.split_mode === "unallocated" &&
          !o.template_money.shares.length &&
          !o.template_money.payers.length,
      ),
    ).toBe(true);
    expect(positive(a).source_planning.planning_revision).toBe("3");
    expect(positive(a).template_planning.planning_revision).toBe("1");
    expect(cleared(a).source_planning.planning_revision).toBe("2");
    expect(cleared(a).template_planning.planning_revision).toBe("0");
  });
  it.each([
    [
      "wrong command format",
      (p: any) => {
        p.format = "family.trip-planning-copy-draft.v1";
      },
    ],
    [
      "source Trip mismatch",
      (p: any) => {
        p.source_trip_id = other;
      },
    ],
    [
      "another scope",
      (p: any) => {
        p.scope.person_id = other;
      },
    ],
    [
      "expense key collision",
      (p: any) => {
        p.operation_id = p.context.planning[0].expense_id;
      },
    ],
    [
      "empty title",
      (p: any) => {
        p.title = "";
      },
    ],
    [
      "noncanonical title",
      (p: any) => {
        p.title = " Copy ";
      },
    ],
    [
      "control title",
      (p: any) => {
        p.title = "Copy\nplan";
      },
    ],
    [
      "oversized title",
      (p: any) => {
        p.title = "x".repeat(201);
      },
    ],
    [
      "partial source",
      (p: any) => {
        p.context.complete = false;
      },
    ],
    [
      "upgraded read context",
      (p: any) => {
        p.context.admission.commands = true;
      },
    ],
    [
      "missing FX evidence",
      (p: any) => {
        delete p.context.financial.entries[0].fx;
      },
    ],
    [
      "numeric money",
      (p: any) => {
        p.context.financial.entries[0].state.total_minor = 9007199254740993;
      },
    ],
  ] as const)("refuses %s", (_label, change) => {
    const p = original().command;
    change(p);
    expect(() => parseTripPlanningCopyCommand(p)).toThrow();
  });
  it.each([
    [
      "wrong operation",
      (a: any) => {
        a.operation_id = other;
      },
    ],
    [
      "wrong source",
      (a: any) => {
        a.source_trip_id = other;
      },
    ],
    [
      "wrong destination",
      (a: any) => {
        a.destination_trip_id = other;
      },
    ],
    [
      "wrong source digest",
      (a: any) => {
        a.source_sha256 = "0".repeat(64);
      },
    ],
    [
      "old receipt dialect",
      (a: any) => {
        a.receipt.copy_format = "family.trip-fx-copy.v1";
      },
    ],
    [
      "approval replay policy",
      (a: any) => {
        a.receipt.planning.history_policy = "replay";
      },
    ],
    [
      "shared clock policy",
      (a: any) => {
        a.receipt.planning.clock_policy = "source_clock";
      },
    ],
    [
      "missing planning origin",
      (a: any) => {
        a.planning_origins.pop();
      },
    ],
    [
      "duplicate planning origin",
      (a: any) => {
        a.planning_origins[1] = structuredClone(a.planning_origins[0]);
      },
    ],
    [
      "wrong planning destination",
      (a: any) => {
        a.planning_origins[0].destination_expense_id = other;
      },
    ],
    [
      "wrong source planning clock",
      (a: any) => {
        positive(a).source_planning.planning_revision = "99";
      },
    ],
    [
      "inherited destination clock",
      (a: any) => {
        positive(a).template_planning.planning_revision = "3";
      },
    ],
    [
      "invented cleared destination clock",
      (a: any) => {
        cleared(a).template_planning.planning_revision = "2";
      },
    ],
    [
      "different planned counts",
      (a: any) => {
        positive(a).template_planning.desired.person_count = 99;
      },
    ],
    [
      "malformed planning digest",
      (a: any) => {
        a.planning_origins[0].source_planning_sha256 = "bad";
      },
    ],
    [
      "missing financial origin",
      (a: any) => {
        a.financial_origins.pop();
      },
    ],
    [
      "duplicate financial origin",
      (a: any) => {
        a.financial_origins[1] = structuredClone(a.financial_origins[0]);
      },
    ],
    [
      "rounded money",
      (a: any) => {
        a.financial_origins[0].template_money.total_minor = 9007199254740993;
      },
    ],
    [
      "changed copied total",
      (a: any) => {
        a.financial_origins[0].template_money.total_minor = "9007199254740994";
      },
    ],
    [
      "changed source revision",
      (a: any) => {
        a.financial_origins[0].source_expense_revision = "99";
      },
    ],
    [
      "changed source FX",
      (a: any) => {
        a.financial_origins[0].source_fx.recorded_at =
          "2020-01-01T00:00:00.000000Z";
      },
    ],
    [
      "changed copied name",
      (a: any) => {
        a.financial_origins[0].template_money.name = "Another budget";
      },
    ],
    [
      "new source reservation",
      (a: any) => {
        a.financial_origins[0].template_money.reservation_id = other;
      },
    ],
    [
      "wrong financial origin count",
      (a: any) => {
        a.receipt.financial.origin_count++;
      },
    ],
    [
      "private history body",
      (a: any) => {
        a.history = [];
      },
    ],
  ] as const)("refuses receipt with %s", (_label, change) => {
    const a = ack();
    change(a);
    expect(() => parseTripPlanningCopyAck(a, original().command)).toThrow();
  });
  it.each(["cancelled", "proposed", "superseded"])(
    "never invents %s copy outcomes",
    (status) => {
      const o = structuredClone(r.unknown_outcome);
      o.status = status;
      expect(() =>
        parseTripPlanningCopyOutcome(o, original().command),
      ).toThrow();
    },
  );
  it("refuses an unknown outcome with a result, or a committed outcome without one", () => {
    const u = structuredClone(r.unknown_outcome);
    u.acknowledgement = ack();
    expect(() => parseTripPlanningCopyOutcome(u, original().command)).toThrow();
    const c = structuredClone(r.committed_outcome);
    c.acknowledgement = null;
    expect(() => parseTripPlanningCopyOutcome(c, original().command)).toThrow();
  });
  it("enforces the bounded original before transport", () => {
    const p = original().command;
    p.title = "x".repeat(8388608);
    expect(() => parseTripPlanningCopyCommand(p)).toThrow();
  });
  it("reads an admitted context and saves the exact owned original once", async () => {
    const s = setup();
    expect(await s.client.writeContext(s.o.command.source_trip_id)).toEqual(
      r.write_context,
    );
    expect(await s.client.save(s.o)).toEqual(r.ack);
    expect(s.port.writeContext).toHaveBeenCalledTimes(1);
    expect(s.port.save).toHaveBeenCalledTimes(1);
    expect(s.port.outcome).not.toHaveBeenCalled();
  });
  it("unknown inspection never dispatches, cancels, rereads or rebases", async () => {
    const s = setup(),
      before = JSON.stringify(s.o);
    const o = await s.client.outcome(s.o);
    expect(o.status).toBe("unknown");
    expect(JSON.stringify(s.o)).toBe(before);
    expect(s.port.outcome).toHaveBeenCalledTimes(1);
    expect(s.port.save).not.toHaveBeenCalled();
    expect(s.port.writeContext).not.toHaveBeenCalled();
  });
  it("successor sessions can inspect a known original but cannot save it", async () => {
    const s = setup();
    s.current.scope = structuredClone(r.successor_outcome.current_scope);
    s.port.outcome.mockResolvedValue(structuredClone(r.successor_outcome));
    expect((await s.client.outcome(s.o)).acknowledgement).toEqual(r.ack);
    await expect(s.client.save(s.o)).rejects.toThrow();
    expect(s.port.save).not.toHaveBeenCalled();
  });
  it.each(["writeContext", "save"] as const)(
    "keeps native %s closed",
    async (method) => {
      const s = setup();
      s.current.surface = "native";
      const client = createTripPlanningCopyClient(s.port, s.owner);
      await expect(
        method === "save"
          ? client.save(s.o)
          : client.writeContext(s.o.command.source_trip_id),
      ).rejects.toThrow();
      expect(s.port.save).not.toHaveBeenCalled();
      expect(s.port.writeContext).not.toHaveBeenCalled();
    },
  );
  for (const method of ["save", "outcome"] as const) {
    it.each([
      "source",
      "surface",
      "account",
      "Family",
      "Person",
      "Trip",
      "session",
      "lifetime",
    ])(`${method} fences %s after I/O`, async (key) => {
      const s = setup();
      let release!: (v: any) => void;
      s.port[method].mockImplementation(
        () =>
          new Promise((resolve) => {
            release = resolve;
          }),
      );
      const pending = s.client[method](s.o);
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
      release(method === "save" ? r.ack : r.unknown_outcome);
      await expect(pending).rejects.toThrow();
      expect(s.port[method]).toHaveBeenCalledTimes(1);
    });
    it(`${method} fences rejected I/O without retry`, async () => {
      const s = setup();
      s.port[method].mockImplementation(async () => {
        s.current.active = false;
        throw Error("Backend");
      });
      await expect(s.client[method](s.o)).rejects.toThrow("Disposed");
      expect(s.port[method]).toHaveBeenCalledTimes(1);
    });
  }
  it("cannot move a retained original to another source server", async () => {
    const s = setup();
    s.current.source = "https://other.invalid";
    await expect(s.client.outcome(s.o)).rejects.toThrow();
    expect(s.port.outcome).not.toHaveBeenCalled();
  });
  it("validates current scope on recovery rather than trusting captured scope", async () => {
    const s = setup();
    s.port.outcome.mockResolvedValue(structuredClone(r.successor_outcome));
    await expect(s.client.outcome(s.o)).rejects.toThrow();
  });
  it("refuses unexpected write-context admission and Original fields", () => {
    const w = structuredClone(r.write_context);
    w.admission.commands = false;
    expect(() => parseTripPlanningCopyWriteContext(w)).toThrow();
    const o = original();
    o.replay = true;
    expect(() => parseTripPlanningCopyOriginal(o)).toThrow();
  });
});
