import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import reference from "./expenseFxApiSqlFixture.json";
import {
  createExpenseFxCommandClient,
  createExpenseFxDeleteClient,
  parseExpenseFxApiAccess,
} from "../src/lib/costs/expenseFxClient";
import { parseExpenseFxContext } from "../src/lib/costs/expenseFxObservation";
import { parseExpenseFxCommand } from "../src/lib/costs/expenseFxCommand";
import { parseExpenseFxDeleteCommand } from "../src/lib/costs/expenseFxDelete";
import type { ExpenseClientOwner } from "../src/lib/costs/expenseCommandClient";
type Row = Record<string, any>;
const records: Row = process.env.FAMILY_FX_API_SQL_FIXTURE
  ? JSON.parse(readFileSync(process.env.FAMILY_FX_API_SQL_FIXTURE, "utf8"))
      .records
  : reference.records;
const id = "fc274000-0000-4000-8000-000000000099";
const fixtures = (deletion = false) => ({
  c: deletion
    ? parseExpenseFxDeleteCommand(records.delete_command)
    : parseExpenseFxCommand(records.save_command),
  a: structuredClone(deletion ? records.delete_access : records.save_access),
  ack: deletion ? records.delete_ack : records.save_ack,
  outcome: deletion ? records.delete_outcome : records.save_successor_outcome,
});
function harness(deletion = false) {
  const f = fixtures(deletion),
    state = {
      scope: structuredClone(f.c.scope),
      source: "https://fixture.invalid",
      disposed: false,
      surface: "web" as "web" | "native",
    };
  const owner: ExpenseClientOwner = {
    scope: () => state.scope,
    source: () => state.source,
    assertCurrent: () => {
      if (state.disposed) throw Error("disposed");
    },
    get surface() {
      return state.surface;
    },
  };
  const port = {
    context: vi.fn().mockResolvedValue(f.a),
    save: vi.fn().mockResolvedValue(f.ack),
    outcome: vi.fn().mockResolvedValue(f.outcome),
  };
  const client = deletion
    ? createExpenseFxDeleteClient(port, owner)
    : createExpenseFxCommandClient(port, owner);
  const prepare = () =>
    client.prepare(f.a as never, {
      operation_id: f.c.operation_id,
      publication: f.c.publication,
    });
  return { f, state, owner, port, client, prepare };
}
it.each([false, true])(
  "prepares and submits exact source-bound FX bytes without opening the retained flags (deletion=%s)",
  async (deletion) => {
    const h = harness(deletion),
      o = h.prepare();
    expect(o.command).toEqual(h.f.c);
    expect(Object.isFrozen(o.command.context)).toBe(true);
    const a = await h.client.save(o as never, h.f.a as never);
    expect(a).toEqual(h.f.ack);
    expect(h.port.save).toHaveBeenCalledExactlyOnceWith(h.f.c);
    expect(o.command.context.admission.commands).toBe(false);
  },
);
it("reads the observed create context with independent API availability", async () => {
  const h = harness(),
    p = parseExpenseFxCommand(h.f.c);
  const c = await createExpenseFxCommandClient(h.port, h.owner).context({
    trip_id: p.scope.trip_id,
    expense_id: p.expense_id,
    desired: p.context.desired,
    selection: p.context.selection,
    file_ids: p.context.receipt_files.map((f: Row) => f.file_id),
  });
  expect(c).toEqual(h.f.a);
  expect(c.admission.commands).toBe(true);
  expect(c.payload.admission.commands).toBe(false);
});
it("reads deletion context without changing the complete before-state", async () => {
  const h = harness(true);
  expect(
    await createExpenseFxDeleteClient(h.port, h.owner).context(
      h.f.c.scope.trip_id,
      h.f.c.expense_id,
    ),
  ).toEqual(h.f.a);
});
it.each([false, true])(
  "a successor may inspect/cancel a retained JSON original but cannot submit it (deletion=%s)",
  async (deletion) => {
    const h = harness(deletion),
      o = JSON.parse(JSON.stringify(h.prepare()));
    h.state.scope.session_id = id;
    const result = {
      ...h.f.outcome,
      current_scope: structuredClone(h.state.scope),
    };
    h.port.outcome.mockResolvedValue(result);
    expect(await h.client.outcome(o, true)).toEqual(result);
    expect(h.port.outcome).toHaveBeenCalledExactlyOnceWith(h.f.c, true);
    await expect(h.client.save(o, h.f.a as never)).rejects.toThrow();
    expect(h.port.save).not.toHaveBeenCalled();
  },
);
it.each([false, true])(
  "unknown outcomes never dispatch an automatic retry (deletion=%s)",
  async (deletion) => {
    const h = harness(deletion),
      o = h.prepare(),
      result = {
        format: deletion
          ? "family.expense-fx-delete-outcome.v1"
          : "family.expense-fx-outcome.v1",
        operation_id: h.f.c.operation_id,
        expense_id: h.f.c.expense_id,
        current_scope: h.state.scope,
        status: "unknown",
        acknowledgement: null,
      };
    h.port.outcome.mockResolvedValue(result);
    expect((await h.client.outcome(o as never)).status).toBe("unknown");
    expect(h.port.save).not.toHaveBeenCalled();
  },
);
it.each([
  "closed",
  "native",
  "changed-source",
  "changed-user",
  "changed-person",
  "changed-family",
  "changed-trip",
  "changed-session",
  "different-observation",
  "different-desired",
  "changed-original-admission",
  "extra-access",
  "extra-prepare",
  "disposed",
] as const)("rejects %s before save I/O", async (kind) => {
  const h = harness(),
    o = structuredClone(h.prepare()) as Row,
    a = structuredClone(h.f.a);
  if (kind === "closed") a.admission.commands = false;
  if (kind === "native") h.state.surface = "native";
  if (kind === "changed-source") h.state.source = "https://other.invalid";
  for (const key of ["user", "person", "family", "trip", "session"])
    if (kind === `changed-${key}`)
      h.state.scope[`${key}_id` as keyof typeof h.state.scope] = id as never;
  if (kind === "different-observation")
    a.payload.observation.fx_sha256 = "a".repeat(64);
  if (kind === "different-desired") a.payload.desired.name = "Changed";
  if (kind === "changed-original-admission")
    o.command.context.admission.commands = true;
  if (kind === "extra-access") a.original_scope = h.state.scope;
  if (kind === "extra-prepare") {
    expect(() =>
      h.client.prepare(a, {
        operation_id: h.f.c.operation_id,
        publication: "direct",
        allow_rebase: true,
      } as never),
    ).toThrow();
    return;
  }
  if (kind === "disposed") h.state.disposed = true;
  await expect(h.client.save(o as never, a)).rejects.toThrow();
  expect(h.port.save).not.toHaveBeenCalled();
});
it.each(["source", "identity", "surface", "disposed"] as const)(
  "rejects a %s change while waiting for a successful response",
  async (kind) => {
    const h = harness(),
      o = h.prepare();
    h.port.save.mockImplementation(async () => {
      if (kind === "source") h.state.source = "https://other.invalid";
      if (kind === "identity") h.state.scope.session_id = id;
      if (kind === "surface") h.state.surface = "native";
      if (kind === "disposed") h.state.disposed = true;
      return h.f.ack;
    });
    await expect(h.client.save(o as never, h.f.a)).rejects.toThrow();
    expect(h.port.save).toHaveBeenCalledTimes(1);
  },
);
it.each([
  "wrong-operation",
  "wrong-state",
  "wrong-outcome",
  "nonboolean-cancel",
  "native-flag",
  "numeric-admission",
] as const)("refuses malformed %s evidence", async (kind) => {
  const h = harness(),
    o = h.prepare();
  if (kind === "wrong-operation")
    h.port.save.mockResolvedValue({ ...h.f.ack, operation_id: id });
  if (kind === "wrong-state") {
    const a = structuredClone(h.f.ack);
    a.state_after.expense.total_minor = "1";
    h.port.save.mockResolvedValue(a);
  }
  if (kind === "wrong-outcome") {
    h.port.outcome.mockResolvedValue({ ...h.f.outcome, operation_id: id });
    await expect(h.client.outcome(o as never)).rejects.toThrow();
    return;
  }
  if (kind === "nonboolean-cancel") {
    await expect(h.client.outcome(o as never, null as never)).rejects.toThrow();
    expect(h.port.outcome).not.toHaveBeenCalled();
    return;
  }
  if (kind === "native-flag" || kind === "numeric-admission") {
    const a = structuredClone(h.f.a);
    a.admission[kind === "native-flag" ? "native_controls" : "commands"] = 1;
    expect(() => parseExpenseFxApiAccess(a, parseExpenseFxContext)).toThrow();
    return;
  }
  await expect(h.client.save(o as never, h.f.a)).rejects.toThrow();
});
it.each([false, true])(
  "a native client can inspect an exact original while its write controls remain closed (deletion=%s)",
  async (deletion) => {
    const h = harness(deletion),
      o = h.prepare();
    h.state.surface = "native";
    h.port.outcome.mockResolvedValue({
      ...h.f.outcome,
      current_scope: h.state.scope,
    });
    const client = deletion
      ? createExpenseFxDeleteClient(h.port, h.owner)
      : createExpenseFxCommandClient(h.port, h.owner);
    expect((await client.outcome(o as never)).status).toBe("committed");
    await expect(client.save(o as never, h.f.a)).rejects.toThrow();
    expect(h.port.save).not.toHaveBeenCalled();
  },
);
it.each([false, true])(
  "a lost save response retains exact bytes and recovery never resubmits (deletion=%s)",
  async (deletion) => {
    const h = harness(deletion),
      o = h.prepare(),
      before = JSON.stringify(o);
    h.port.save.mockRejectedValue(Error("Response lost"));
    await expect(h.client.save(o as never, h.f.a)).rejects.toThrow(
      "Response lost",
    );
    expect(JSON.stringify(o)).toBe(before);
    h.port.outcome.mockResolvedValue({
      ...h.f.outcome,
      current_scope: h.state.scope,
    });
    expect((await h.client.outcome(o as never)).status).toBe("committed");
    expect(h.port.save).toHaveBeenCalledTimes(1);
    expect(h.port.outcome).toHaveBeenCalledTimes(1);
  },
);
