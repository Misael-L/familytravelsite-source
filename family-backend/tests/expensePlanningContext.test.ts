import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import reference from "./expensePlanningContextSqlFixture.json";
import {
  assertExpensePlanningDraftCurrent,
  createExpensePlanningContextReader,
  parseExpensePlanningContext,
  parseExpensePlanningDraft,
  type ExpensePlanningContext,
} from "../src/lib/costs/expensePlanningContext";
const fixture = process.env.FAMILY_EXPENSE_PLANNING_CONTEXT_SQL_FIXTURE
  ? JSON.parse(
      readFileSync(
        process.env.FAMILY_EXPENSE_PLANNING_CONTEXT_SQL_FIXTURE,
        "utf8",
      ),
    )
  : reference;
const records: Record<string, ExpensePlanningContext> = fixture.records;
const id = (n: number) =>
  "fc286000-0000-4000-8000-" + n.toString(16).padStart(12, "0");
const sample = () => structuredClone(records.initial);
function draft(c = sample(), publication: "direct" | "propose" = "direct") {
  return {
    format: "family.expense-planning-draft.v1" as const,
    source_url: "https://fixture.invalid",
    operation_id: id(88),
    publication,
    context: c,
  };
}
function setup(c = sample()) {
  const current = {
    source: "https://fixture.invalid",
    scope: structuredClone(c.money.scope),
    surface: "web",
    active: true,
  };
  const port = vi.fn(async (_query: unknown) => structuredClone(c));
  const read = createExpensePlanningContextReader(port, {
    source: () => current.source,
    scope: () => current.scope,
    assertCurrent: () => {
      if (!current.active) throw Error("Disposed");
    },
    get surface() {
      return current.surface as "web" | "native";
    },
  });
  return {
    current,
    port,
    read,
    query: {
      trip_id: c.money.scope.trip_id,
      expense_id: c.money.expense_id,
      desired: structuredClone(c.desired),
    },
    c,
  };
}
describe("planning observation and immutable preparations", () => {
  it("requires actual service provenance tied to the current migration", () => {
    expect(fixture.format).toBe(
      "family.expense-planning-context286-fixture.v1",
    );
    expect(fixture.complete && fixture.synthetic_only).toBe(true);
    expect(
      createHash("sha256")
        .update(
          readFileSync(
            resolve(
              import.meta.dirname,
              "../../supabase/migrations/20261207205712_family_expense_planning_context.sql",
            ),
          ),
        )
        .digest("hex"),
    ).toBe(fixture.source_migration_sha256);
  });
  it.each([
    "initial",
    "proposer",
    "parent_ABA",
    "planning_ABA",
    "cleared",
    "recreated",
    "successor",
  ])("accepts and freezes actual %s context without enabling writes", (key) => {
    const c = parseExpensePlanningContext(records[key]);
    expect(c).toEqual(records[key]);
    expect(c.admission).toEqual({ commands: false, native_controls: false });
    expect(Object.isFrozen(c.money.state)).toBe(true);
    expect(Object.isFrozen(c.planning.desired)).toBe(true);
  });
  it.each(["parent_ABA", "planning_ABA", "cleared", "recreated", "successor"])(
    "refuses to rebase an existing preparation onto %s",
    (key) => {
      expect(() =>
        assertExpensePlanningDraftCurrent(
          parseExpensePlanningDraft(draft()),
          records[key],
        ),
      ).toThrow();
    },
  );
  it("keeps own source bytes, unknown counts and exact wide financial integers", () => {
    const input = draft(),
      d = parseExpensePlanningDraft(input);
    input.context.desired.person_count = 22;
    expect(d.context.desired.person_count).toBe(2);
    expect(d.context.planning.desired.person_count).toBeNull();
    expect(d.context.money.state.total_minor).toBe("9007199254740993");
    expect(() => assertExpensePlanningDraftCurrent(d, sample())).not.toThrow();
    expect((d as any).command).toBeUndefined();
    expect((d as any).save).toBeUndefined();
  });
  it("proposer authority cannot be converted into Direct", () => {
    expect(() =>
      parseExpensePlanningDraft(draft(records.proposer, "propose")),
    ).not.toThrow();
    expect(() => parseExpensePlanningDraft(draft(records.proposer))).toThrow();
  });
  it.each([
    (x: any) => {
      x.extra = true;
    },
    (x: any) => {
      x.format = "family.expense-command-context.v1";
    },
    (x: any) => {
      x.money.state = null;
      x.money.observation.expense_revision = null;
    },
    (x: any) => {
      x.planning.expense_id = id(9);
    },
    (x: any) => {
      x.money.targets.currency_code = "JPY";
    },
    (x: any) => {
      x.money.targets.reservation_id = id(9);
    },
    (x: any) => {
      x.money.observation.currency_minor_unit = 3;
    },
    (x: any) => {
      x.admission.commands = true;
    },
    (x: any) => {
      x.money.admission.dispatch = true;
    },
    (x: any) => {
      x.admission.native_controls = true;
    },
    (x: any) => {
      x.desired.person_count = "2";
    },
    (x: any) => {
      x.planning.desired.day_count = 3;
    },
    (x: any) => {
      x.observation.extra = "unsafe";
    },
    (x: any) => {
      x.observation.expense_collection_revision = "01";
    },
    (x: any) => {
      x.observation.expense_collection_revision = 1;
    },
    (x: any) => {
      x.observation.expense_collection_revision = "9223372036854775808";
    },
    (x: any) => {
      x.observation.expense_row_sha256 = "f".repeat(63);
    },
    (x: any) => {
      x.observation.fx_sha256 = null;
    },
    (x: any) => {
      x.observation.receipts_sha256 = "G".repeat(64);
    },
    (x: any) => {
      delete x.observation.planning_sha256;
    },
  ])("rejects malformed/misbound context %#", (change) => {
    const c = sample();
    change(c);
    expect(() => parseExpensePlanningContext(c)).toThrow();
  });
  it.each([
    "https://user:secret@fixture.invalid",
    "https://fixture.invalid/path",
    "https://fixture.invalid/?q=1",
    "https://fixture.invalid/#fragment",
    "file:///private/tmp",
  ])("refuses non-origin draft source %s", (source_url) => {
    expect(() =>
      parseExpensePlanningDraft({ ...draft(), source_url }),
    ).toThrow();
  });
  it("refuses operation/expense alias and unauthorized publication", () => {
    expect(() =>
      parseExpensePlanningDraft({
        ...draft(),
        operation_id: sample().money.expense_id,
      }),
    ).toThrow();
    expect(() =>
      parseExpensePlanningDraft({ ...draft(), publication: "auto" }),
    ).toThrow();
  });
});
describe("source-owned asynchronous read fence", () => {
  it("accepts a matching observed read with no save/command fallback", async () => {
    const x = setup();
    expect(await x.read(x.query)).toEqual(x.c);
    expect(x.port).toHaveBeenCalledTimes(1);
    expect((x.read as any).save).toBeUndefined();
  });
  it.each([
    "source",
    "user_id",
    "person_id",
    "family_id",
    "trip_id",
    "session_id",
    "surface",
    "dispose",
  ])("rejects %s changes while awaiting the read", async (key) => {
    const x = setup();
    x.port.mockImplementationOnce(async () => {
      if (key === "source") x.current.source = "https://other.invalid";
      else if (key === "surface") x.current.surface = "native";
      else if (key === "dispose") x.current.active = false;
      else (x.current.scope as any)[key] = id(77);
      return x.c;
    });
    await expect(x.read(x.query)).rejects.toThrow();
  });
  it.each(["trip_id", "expense_id", "desired", "extra"])(
    "rejects invalid %s before I/O",
    async (key) => {
      const x = setup(),
        q: any = structuredClone(x.query);
      q[key] = key === "desired" ? { ...q.desired, day_count: 1.5 } : "bad";
      await expect(x.read(q)).rejects.toThrow();
      expect(x.port).not.toHaveBeenCalled();
    },
  );
  it.each(["scope", "expense", "desired"])(
    "rejects a matching-shaped but misbound %s response",
    async (key) => {
      const x = setup();
      x.port.mockImplementationOnce(async () => {
        const c = sample();
        if (key === "scope") c.money.scope.user_id = id(77);
        else if (key === "desired") c.desired.day_count = 4;
        else {
          c.money.expense_id = id(77);
          c.money.state.id = id(77);
          c.planning.expense_id = id(77);
        }
        return c;
      });
      await expect(x.read(x.query)).rejects.toThrow();
    },
  );
  it("owns input across caller and port mutation", async () => {
    const x = setup();
    x.port.mockImplementationOnce(async (q: any) => {
      q.desired.day_count = 9;
      x.query.desired.person_count = 99;
      return x.c;
    });
    expect(await x.read(x.query)).toEqual(x.c);
  });
  it("fences rejected requests and refuses disposed owners before I/O", async () => {
    const x = setup();
    x.port.mockImplementationOnce(async () => {
      x.current.active = false;
      throw Error("Private old request failure");
    });
    await expect(x.read(x.query)).rejects.toThrow("Disposed");
    x.port.mockClear();
    await expect(x.read(x.query)).rejects.toThrow("Disposed");
    expect(x.port).not.toHaveBeenCalled();
  });
  it("refuses surface changes before I/O", async () => {
    const x = setup();
    x.current.surface = "native";
    await expect(x.read(x.query)).rejects.toThrow();
    expect(x.port).not.toHaveBeenCalled();
  });
});
