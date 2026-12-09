import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { parseExpenseFxDeleteOriginal } from "../src/lib/costs/expenseFxDelete";
import {
  assertExpensePlanningDeleteOriginalCurrent,
  createExpensePlanningDeleteContextReader,
  parseExpensePlanningDeleteContext,
  parseExpensePlanningDeleteOriginal,
  prepareExpensePlanningDeleteOriginal,
  type ExpensePlanningDeleteContext,
} from "../src/lib/costs/expensePlanningDeleteContext";
const fixture = JSON.parse(
  readFileSync(
    process.env.FAMILY_EXPENSE_PLANNING_DELETE_SQL_FIXTURE ||
      resolve(
        import.meta.dirname,
        "expensePlanningDeleteContextSqlFixture.json",
      ),
    "utf8",
  ),
);
const records: Record<string, ExpensePlanningDeleteContext> = fixture.records;
const id = (n: number) =>
  "fc295000-0000-4000-8000-" + n.toString(16).padStart(12, "0");
const sample = () => structuredClone(records.initial);
const original = (context = sample()) =>
  prepareExpensePlanningDeleteOriginal({
    source_url: "https://fixture.invalid",
    operation_id: id(88),
    publication: "direct",
    context,
  });
function setup(c = sample()) {
  const state = {
    active: true,
    source: "https://fixture.invalid",
    scope: structuredClone(c.money.scope),
    surface: "web",
  };
  const port = vi.fn(async (_q: unknown): Promise<unknown> =>
    structuredClone(c),
  );
  const read = createExpensePlanningDeleteContextReader(port, {
    source: () => state.source,
    scope: () => state.scope,
    assertCurrent() {
      if (!state.active) throw Error("Disposed");
    },
    get surface() {
      return state.surface as "web" | "native";
    },
  });
  return {
    state,
    port,
    read,
    query: { trip_id: c.money.scope.trip_id, expense_id: c.money.expense_id },
  };
}
describe("planning-aware removal observation and retained preparation", () => {
  it("requires actual service provenance bound to the current migration", () => {
    expect(fixture.format).toBe(
      "family.expense-planning-delete-context295-fixture.v1",
    );
    expect(fixture.complete && fixture.synthetic_only).toBe(true);
    expect(
      createHash("sha256")
        .update(
          readFileSync(
            resolve(
              import.meta.dirname,
              "../../supabase/migrations/20261208071035_family_planning_aware_expense_delete_context.sql",
            ),
          ),
        )
        .digest("hex"),
    ).toBe(fixture.source_migration_sha256);
  });
  it.each([
    "initial",
    "planned",
    "parent_ABA",
    "provenance_changed",
    "planning_ABA",
    "cleared",
    "recreated",
    "successor",
  ])("owns exact %s service bytes without writer admission", (key) => {
    const raw = records[key],
      c = parseExpensePlanningDeleteContext(raw),
      o = original(c);
    expect(c).toEqual(raw);
    expect(Object.isFrozen(c.planning.desired)).toBe(true);
    expect(Object.isFrozen(o.command.context.receipts)).toBe(true);
    expect(o.command.format).toBe("family.expense-fx-delete.v2");
    expect(c.admission).toEqual({ commands: false, native_controls: false });
    expect((o as any).save).toBeUndefined();
    expect(() => parseExpenseFxDeleteOriginal(o)).toThrow();
    expect(
      parseExpensePlanningDeleteOriginal(JSON.parse(JSON.stringify(o))),
    ).toEqual(o);
  });
  it("preserves unknown counts and wide financial minor units without inferring participants", () => {
    const c = sample(),
      o = original(c);
    expect(o.command.context.money.state?.total_minor).toBe("9007199254740993");
    expect(c.planning.planning_revision).toBe("0");
    expect(c.planning.desired.person_count).toBeNull();
    c.planning.desired.person_count = 99;
    expect(o.command.context.planning.desired.person_count).toBeNull();
  });
  it.each([
    "parent_ABA",
    "provenance_changed",
    "planning_ABA",
    "cleared",
    "recreated",
    "successor",
  ])("does not rebase the planned original onto %s", (key) => {
    expect(() =>
      assertExpensePlanningDeleteOriginalCurrent(
        original(records.planned),
        records[key],
      ),
    ).toThrow();
  });
  it("refuses a recreation of the same UUID even without changed business money", () => {
    expect(records.recreated.money.expense_id).toBe(
      records.recreation_initial.money.expense_id,
    );
    expect(() =>
      assertExpensePlanningDeleteOriginalCurrent(
        original(records.recreation_initial),
        records.recreated,
      ),
    ).toThrow();
  });
  it("preserves recorder provenance, including a removed recorder, independently of counts", () => {
    const before = records.planned,
      changed = records.provenance_changed;
    expect(before.planning_provenance?.updated_by_person_id).not.toBeNull();
    expect(changed.planning_provenance?.updated_by_person_id).toBeNull();
    expect(changed.planning).toEqual(records.parent_ABA.planning);
    expect(changed.observation.planning_row_sha256).not.toBe(
      records.parent_ABA.observation.planning_row_sha256,
    );
    expect(
      Object.isFrozen(original(before).command.context.planning_provenance),
    ).toBe(true);
  });
  it.each([
    (c: any) => {
      c.planning_provenance = null;
    },
    (c: any) => {
      c.planning_provenance.updated_at = "2027-02-31T00:00:00.000000Z";
    },
    (c: any) => {
      c.planning_provenance.updated_at = "2027-01-01T00:00:00Z";
    },
    (c: any) => {
      c.planning_provenance.updated_by_person_id = "bad";
    },
    (c: any) => {
      c.planning_provenance.extra = true;
    },
    (c: any) => {
      delete c.observation.planning_row_sha256;
    },
    (c: any) => {
      c.observation.planning_row_sha256 = "x".repeat(64);
    },
  ])("refuses unobserved or malformed planning provenance %#", (change) => {
    const c = structuredClone(records.planned);
    change(c);
    expect(() => parseExpensePlanningDeleteContext(c)).toThrow();
  });
  it("does not attach provenance to an absent planning record", () => {
    const c = sample();
    c.planning_provenance = structuredClone(
      records.planned.planning_provenance,
    );
    expect(() => parseExpensePlanningDeleteContext(c)).toThrow();
  });
  it("retains planning revision after counts are cleared", () => {
    const c = parseExpensePlanningDeleteContext(records.cleared);
    expect(BigInt(c.planning.planning_revision)).toBeGreaterThan(0n);
    expect(c.planning.desired.person_count).toBeNull();
    expect(c.planning.desired.day_count).toBeNull();
    expect(() =>
      assertExpensePlanningDeleteOriginalCurrent(original(c), c),
    ).not.toThrow();
  });
  it.each([
    (c: any) => {
      c.extra = true;
    },
    (c: any) => {
      c.format = "family.expense-fx-delete-context.v1";
    },
    (c: any) => {
      delete c.planning;
    },
    (c: any) => {
      c.planning.expense_id = id(2);
    },
    (c: any) => {
      c.planning.desired.day_count = 1.5;
    },
    (c: any) => {
      c.planning.desired.person_count = "2";
    },
    (c: any) => {
      c.planning.planning_revision = 1;
    },
    (c: any) => {
      c.planning.planning_revision = "01";
    },
    (c: any) => {
      c.planning.planning_revision = "9223372036854775808";
    },
    (c: any) => {
      c.planning.desired.person_count = 2;
    },
    (c: any) => {
      c.observation.extra = "ignored";
    },
    (c: any) => {
      c.observation.expense_collection_revision = "01";
    },
    (c: any) => {
      c.observation.expense_collection_revision = "9223372036854775808";
    },
    (c: any) => {
      c.observation.expense_row_sha256 = "x".repeat(64);
    },
    (c: any) => {
      delete c.observation.planning_sha256;
    },
    (c: any) => {
      c.admission.commands = true;
    },
    (c: any) => {
      c.admission.native_controls = true;
    },
    (c: any) => {
      c.money.admission.dispatch = true;
    },
    (c: any) => {
      c.receipts = [...c.receipts, ...c.receipts];
    },
    (c: any) => {
      c.fx_state.expense_id = id(2);
    },
    (c: any) => {
      c.money.targets.currency_code = "JPY";
    },
  ])("rejects malformed or misbound observation %#", (change) => {
    const c = sample();
    change(c);
    expect(() => parseExpensePlanningDeleteContext(c)).toThrow();
  });
  it.each([
    "https://a:b@fixture.invalid",
    "https://fixture.invalid/path",
    "https://fixture.invalid/?q=1",
    "https://fixture.invalid/#x",
    "file:///tmp",
  ])("rejects non-origin source %s", (source_url) => {
    expect(() =>
      parseExpensePlanningDeleteOriginal({ ...original(), source_url }),
    ).toThrow();
  });
  it("keeps operation identity, publication authority and scope bound", () => {
    const o = original();
    expect(() =>
      parseExpensePlanningDeleteOriginal({
        ...o,
        command: { ...o.command, operation_id: o.command.expense_id },
      }),
    ).toThrow();
    expect(() =>
      parseExpensePlanningDeleteOriginal({
        ...o,
        command: {
          ...o.command,
          scope: { ...o.command.scope, session_id: id(5) },
        },
      }),
    ).toThrow();
    const c = sample();
    c.money.authority.direct = false;
    expect(() => original(c)).toThrow();
    expect(() =>
      prepareExpensePlanningDeleteOriginal({
        source_url: "https://fixture.invalid",
        operation_id: id(88),
        publication: "propose",
        context: c,
      }),
    ).not.toThrow();
  });
  it("uses only the selected expense read; owns input before asynchronous I/O", async () => {
    const s = setup(),
      pending = s.read(s.query);
    s.query.expense_id = id(99);
    expect(await pending).toEqual(sample());
    expect(s.port).toHaveBeenCalledTimes(1);
    expect(s.port.mock.calls[0][0]).toEqual({
      trip_id: sample().money.scope.trip_id,
      expense_id: sample().money.expense_id,
    });
  });
  it.each([
    "source",
    "session_id",
    "user_id",
    "family_id",
    "person_id",
    "surface",
    "lifetime",
  ])("fences %s before and after successful or failed I/O", async (kind) => {
    for (const fail of [false, true]) {
      const s = setup();
      let resolve!: (v: unknown) => void, reject!: (e: Error) => void;
      s.port.mockImplementation(
        () =>
          new Promise((r, j) => {
            resolve = r;
            reject = j;
          }),
      );
      const pending = s.read(s.query);
      if (kind === "source") s.state.source = "https://other.invalid";
      else if (kind === "surface") s.state.surface = "native";
      else if (kind === "lifetime") s.state.active = false;
      else s.state.scope[kind as "session_id"] = id(9);
      if (fail) reject(Error("Lost read"));
      else resolve(sample());
      await expect(pending).rejects.toThrow();
      expect(s.port).toHaveBeenCalledTimes(1);
    }
  });
  it.each(["trip", "expense", "scope"])(
    "refuses a mismatched %s response",
    async (kind) => {
      const s = setup();
      const c = sample();
      if (kind === "expense") s.query.expense_id = id(9);
      else if (kind === "trip") s.query.trip_id = id(9);
      else c.money.scope.session_id = id(9);
      s.port.mockResolvedValue(c);
      await expect(s.read(s.query)).rejects.toThrow();
    },
  );
  it("refuses extra query fields before I/O", async () => {
    const s = setup();
    await expect(s.read({ ...s.query, actor: id(9) } as any)).rejects.toThrow();
    expect(s.port).not.toHaveBeenCalled();
  });
});
