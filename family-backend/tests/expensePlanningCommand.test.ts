import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import reference from "./expensePlanningCommandSqlFixture.json";
import {
  createExpensePlanningCommandClient,
  parseExpensePlanningAck,
  parseExpensePlanningCommand,
  parseExpensePlanningOriginal,
  parseExpensePlanningOutcome,
  parseExpensePlanningWriteContext,
  prepareExpensePlanningOriginal,
} from "../src/lib/costs/expensePlanningCommand";
import { parseExpensePlanningDraft } from "../src/lib/costs/expensePlanningContext";
const fixture = process.env.FAMILY_EXPENSE_PLANNING_COMMAND_SQL_FIXTURE
  ? JSON.parse(
      readFileSync(
        process.env.FAMILY_EXPENSE_PLANNING_COMMAND_SQL_FIXTURE,
        "utf8",
      ),
    )
  : reference;
const records = fixture.records as any;
const id = (n: number) =>
  "fc287000-0000-4000-8000-" + n.toString(16).padStart(12, "0");
const sample = () => structuredClone(records.command);
function original(command = sample()) {
  return parseExpensePlanningOriginal({
    format: "family.expense-planning-original.v1",
    source_url: "https://fixture.invalid",
    command,
  });
}
function draft() {
  return parseExpensePlanningDraft({
    format: "family.expense-planning-draft.v1",
    source_url: "https://fixture.invalid",
    operation_id: records.command.operation_id,
    publication: "direct",
    context: records.write_context.context,
  });
}
function setup() {
  const current = {
    scope: structuredClone(records.command.scope),
    source: "https://fixture.invalid",
    surface: "web",
    active: true,
  };
  const port = {
    context: vi.fn(async (_q: unknown) =>
      structuredClone(records.write_context),
    ),
    save: vi.fn(async (_p: unknown) => structuredClone(records.ack)),
    outcome: vi.fn(async (_p: unknown, _cancel: boolean) => ({
      format: "family.expense-planning-outcome.v1",
      current_scope: structuredClone(current.scope),
      operation_id: records.command.operation_id,
      expense_id: records.command.expense_id,
      status: "unknown",
      acknowledgement: null,
    })),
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
  const client = createExpensePlanningCommandClient(port, owner),
    query = {
      trip_id: records.command.scope.trip_id,
      expense_id: records.command.expense_id,
      desired: structuredClone(records.command.context.desired),
    };
  return { current, port, owner, client, query };
}
describe("retained planning original/effect contracts", () => {
  it("binds the fixture to actual service bytes and the migration source", () => {
    expect(fixture.format).toBe(
      "family.expense-planning-command287-fixture.v1",
    );
    expect(fixture.complete && fixture.synthetic_only).toBe(true);
    expect(
      createHash("sha256")
        .update(
          readFileSync(
            resolve(
              import.meta.dirname,
              "../../supabase/migrations/20261207211106_family_observed_expense_planning_commands.sql",
            ),
          ),
        )
        .digest("hex"),
    ).toBe(fixture.source_migration_sha256);
  });
  it.each([
    "command",
    "noop_command",
    "cancel_command",
    "fault_command",
    "race_command",
    "successor_command",
  ])("accepts immutable actual %s", (key) => {
    const p = parseExpensePlanningCommand(records[key]);
    expect(p).toEqual(records[key]);
    expect(Object.isFrozen(p.context.money.state)).toBe(true);
  });
  it.each([
    ["command", "ack"],
    ["noop_command", "noop_ack"],
    ["fault_command", "fault_ack"],
  ])("binds actual %s and %s", (p, a) => {
    expect(parseExpensePlanningAck(records[a], records[p])).toEqual(records[a]);
  });
  it.each([
    ["cancel_command", "cancel_outcome"],
    ["race_command", "race_outcome"],
    ["command", "deleted_outcome"],
    ["command", "successor_outcome"],
  ])("reads actual terminal %s / %s without claiming current state", (p, o) => {
    expect(parseExpensePlanningOutcome(records[o], records[p])).toEqual(
      records[o],
    );
  });
  it("requires explicit matching write admission and preserves the original", () => {
    const w = parseExpensePlanningWriteContext(records.write_context),
      d = draft(),
      p = prepareExpensePlanningOriginal(d, w);
    expect(p).toEqual(original());
    expect(p.command.context.admission.commands).toBe(false);
    expect(w.admission.commands).toBe(true);
    expect(Object.isFrozen(p)).toBe(true);
  });
  it("refuses proposal conversion and silent rebase", () => {
    const d = { ...draft(), publication: "propose" };
    expect(() =>
      prepareExpensePlanningOriginal(d as any, records.write_context),
    ).toThrow();
    const w = structuredClone(records.write_context);
    w.context.desired.person_count = 8;
    expect(() => prepareExpensePlanningOriginal(draft(), w)).toThrow();
  });
  it("refuses closed/forged native admission", () => {
    for (const admission of [
      { commands: false, native_controls: false },
      { commands: true, native_controls: true },
    ])
      expect(() =>
        prepareExpensePlanningOriginal(draft(), {
          ...records.write_context,
          admission,
        }),
      ).toThrow();
  });
  it.each([
    (x: any) => {
      x.extra = true;
    },
    (x: any) => {
      x.format = "family.expense-command.v1";
    },
    (x: any) => {
      x.operation_id = x.expense_id;
    },
    (x: any) => {
      x.scope.person_id = id(99);
    },
    (x: any) => {
      x.expense_id = id(99);
    },
    (x: any) => {
      x.context.money.authority.direct = false;
    },
    (x: any) => {
      x.context.admission.commands = true;
    },
    (x: any) => {
      x.context.desired.person_count = 1.5;
    },
  ])("refuses misbound command %#", (change) => {
    const p = sample();
    change(p);
    expect(() => parseExpensePlanningCommand(p)).toThrow();
  });
  it.each([
    (a: any) => {
      a.operation_id = id(99);
    },
    (a: any) => {
      a.expense_id = id(99);
    },
    (a: any) => {
      a.trip_id = id(99);
    },
    (a: any) => {
      a.changed = false;
    },
    (a: any) => {
      a.state_before.planning_revision = "1";
    },
    (a: any) => {
      a.state_after.planning_revision = "2";
    },
    (a: any) => {
      a.state_after.desired.day_count = 9;
    },
    (a: any) => {
      a.trip_revision_after += 2;
    },
    (a: any) => {
      a.context_sha256 = "x";
    },
    (a: any) => {
      a.read_current_required = false;
    },
  ])("refuses inconsistent acknowledgement %#", (change) => {
    const a = structuredClone(records.ack);
    change(a);
    expect(() => parseExpensePlanningAck(a, sample())).toThrow();
  });
  it("refuses a noop receipt that advances the Trip clock", () => {
    const a = structuredClone(records.noop_ack);
    a.trip_revision_after++;
    expect(() => parseExpensePlanningAck(a, records.noop_command)).toThrow();
  });
  it.each(["user_id", "person_id", "family_id", "trip_id"])(
    "refuses recovered %s changes",
    (key) => {
      const o = structuredClone(records.successor_outcome);
      o.current_scope[key] = id(99);
      expect(() => parseExpensePlanningOutcome(o, sample())).toThrow();
    },
  );
  it("refuses terminal/result contradictions", () => {
    expect(() =>
      parseExpensePlanningOutcome(
        { ...records.deleted_outcome, acknowledgement: null },
        sample(),
      ),
    ).toThrow();
    expect(() =>
      parseExpensePlanningOutcome(
        { ...records.deleted_outcome, status: "unknown" },
        sample(),
      ),
    ).toThrow();
  });
  it.each([
    "https://user:secret@fixture.invalid",
    "https://fixture.invalid/path",
    "https://fixture.invalid/?q=1",
    "https://fixture.invalid/#x",
    "file:///private/tmp",
  ])("refuses source %s", (source_url) => {
    expect(() =>
      parseExpensePlanningOriginal({ ...original(), source_url }),
    ).toThrow();
  });
});
describe("exact original web transport and recovery lifetime", () => {
  it("reads explicit write context and sends the exact original once", async () => {
    const x = setup();
    expect(await x.client.context(x.query)).toEqual(records.write_context);
    const p = original();
    expect(await x.client.save(p)).toEqual(records.ack);
    expect(x.port.save).toHaveBeenCalledExactlyOnceWith(records.command);
  });
  it("rejects a raw preparation before authenticated save I/O", async () => {
    const x = setup();
    await expect(x.client.save(draft() as any)).rejects.toThrow();
    expect(x.port.save).not.toHaveBeenCalled();
  });
  it("does not silently retry after a transport error or unknown outcome", async () => {
    const x = setup();
    x.port.save.mockRejectedValueOnce(Error("Lost response"));
    await expect(x.client.save(original())).rejects.toThrow("Lost response");
    const o = await x.client.outcome(original());
    expect(o.status).toBe("unknown");
    expect(x.port.save).toHaveBeenCalledTimes(1);
    expect(x.port.outcome).toHaveBeenCalledExactlyOnceWith(
      records.command,
      false,
    );
  });
  it("allows explicit successor recovery but refuses successor save before I/O", async () => {
    const x = setup();
    x.current.scope = structuredClone(records.successor_outcome.current_scope);
    x.port.outcome.mockResolvedValueOnce(records.successor_outcome);
    expect(await x.client.outcome(original())).toEqual(
      records.successor_outcome,
    );
    await expect(x.client.save(original())).rejects.toThrow();
    expect(x.port.save).not.toHaveBeenCalled();
  });
  it("sends cancellation as explicit true and returns a terminal historical receipt", async () => {
    const x = setup();
    x.port.outcome.mockResolvedValueOnce(records.deleted_outcome);
    expect((await x.client.outcome(original(), true)).status).toBe("committed");
    expect(x.port.outcome).toHaveBeenCalledExactlyOnceWith(
      records.command,
      true,
    );
  });
  it("refuses coercive cancellation before I/O", async () => {
    const x = setup();
    await expect(
      x.client.outcome(original(), "false" as any),
    ).rejects.toThrow();
    expect(x.port.outcome).not.toHaveBeenCalled();
  });
  it.each([
    "source",
    "surface",
    "user_id",
    "person_id",
    "family_id",
    "trip_id",
    "session_id",
    "dispose",
  ])("rejects %s changes during save", async (key) => {
    const x = setup();
    x.port.save.mockImplementationOnce(async () => {
      if (key === "source") x.current.source = "https://other.invalid";
      else if (key === "surface") x.current.surface = "native";
      else if (key === "dispose") x.current.active = false;
      else x.current.scope[key] = id(77);
      return records.ack;
    });
    await expect(x.client.save(original())).rejects.toThrow();
  });
  it("fences rejected save and outcome responses", async () => {
    for (const method of ["save", "outcome"] as const) {
      const x = setup();
      x.port[method].mockImplementationOnce(async () => {
        x.current.active = false;
        throw Error("Private old failure");
      });
      await expect(x.client[method](original())).rejects.toThrow("Disposed");
    }
  });
  it("refuses returned recovery scope that differs from the current sign-in", async () => {
    const x = setup();
    x.port.outcome.mockResolvedValueOnce(records.successor_outcome);
    await expect(x.client.outcome(original())).rejects.toThrow();
  });
  it("owns command bytes if the port mutates its input", async () => {
    const x = setup(),
      p = original();
    x.port.save.mockImplementationOnce(async (sent: any) => {
      sent.context.desired.person_count = 99;
      return records.ack;
    });
    expect(await x.client.save(p)).toEqual(records.ack);
    expect(p.command.context.desired.person_count).toBe(2);
  });
  it("does not admit native controls", () => {
    const x = setup();
    x.current.surface = "native";
    expect(() => createExpensePlanningCommandClient(x.port, x.owner)).toThrow();
  });
  it("refuses changed source/identity before save I/O", async () => {
    const x = setup();
    x.current.source = "https://other.invalid";
    await expect(x.client.save(original())).rejects.toThrow();
    expect(x.port.save).not.toHaveBeenCalled();
  });
  it("refuses closed context admission and preserves source/lifetime across the outer await", async () => {
    const x = setup();
    x.port.context.mockResolvedValueOnce({
      ...records.write_context,
      admission: { commands: false, native_controls: false },
    });
    await expect(x.client.context(x.query)).rejects.toThrow();
    x.port.context.mockImplementationOnce(async () => {
      x.current.scope.session_id = id(99);
      return records.write_context;
    });
    await expect(x.client.context(x.query)).rejects.toThrow();
  });
});
