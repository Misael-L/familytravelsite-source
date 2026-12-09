import { beforeEach, expect, it, vi } from "vitest";
import wire from "./expensePlanningCommandSqlFixture.json";
import {
  createExpensePlanningRpc,
  expensePlanningPort,
} from "../src/data/supabase/expensePlanningRpc";
import { withFamilyOperationContext } from "../src/data/supabase/operationContext";
const state = vi.hoisted(() => ({
  rpc: vi.fn(),
  auth: vi.fn(),
  source: "https://fixture.invalid",
  client: {} as { rpc: ReturnType<typeof vi.fn> },
}));
vi.mock("../src/data/supabase/client", () => ({
  getSupabaseBrowserClient: () => state.client,
}));
vi.mock("../src/data/supabase/env", () => ({
  getSupabaseUrl: () => state.source,
}));
vi.mock("../src/data/supabase/stayRpc", () => ({
  stayAuthIdentity: () => state.auth(),
}));
const p = (wire.records as any).command,
  other = "fc294000-0000-4000-8000-000000000001",
  identity = { user_id: p.scope.user_id, session_id: p.scope.session_id };
beforeEach(() => {
  state.source = "https://fixture.invalid";
  state.rpc.mockReset().mockResolvedValue({ data: { ok: true }, error: null });
  state.auth.mockReset().mockResolvedValue(identity);
  state.client = { rpc: state.rpc };
});
const query = {
  trip_id: p.scope.trip_id,
  expense_id: p.expense_id,
  desired: p.context.desired,
};
it("maps only the four planning wrappers with separate read/write admission and explicit cancellation", async () => {
  const call = createExpensePlanningRpc(identity),
    port = expensePlanningPort(call);
  await port.readContext(query);
  await port.context(query);
  await port.save(p);
  await port.outcome(p, false);
  await port.outcome(p, true);
  const args = {
    p_trip_id: query.trip_id,
    p_expense_id: query.expense_id,
    p_desired: query.desired,
  };
  expect(state.rpc.mock.calls).toEqual([
    ["get_family_expense_planning_context_v1", args],
    ["get_family_expense_planning_write_context_v1", args],
    ["save_family_expense_planning_command_v1", { p_command: p }],
    [
      "get_family_expense_planning_outcome_v1",
      { p_command: p, p_cancel: false },
    ],
    [
      "get_family_expense_planning_outcome_v1",
      { p_command: p, p_cancel: true },
    ],
  ]);
});
it.each([null, 0, 1.5, 2147483648])(
  "refuses malformed desired counts %s before Auth",
  async (value) => {
    await expect(
      createExpensePlanningRpc()("get_family_expense_planning_context_v1", {
        p_trip_id: query.trip_id,
        p_expense_id: query.expense_id,
        p_desired: value as any,
      }),
    ).rejects.toThrow();
    expect(state.auth).not.toHaveBeenCalled();
    expect(state.rpc).not.toHaveBeenCalled();
  },
);
it.each([
  ["other", {}],
  ["get_family_expense_planning_write_context_v1", { p_trip_id: "bad" }],
  [
    "get_family_expense_planning_write_context_v1",
    { p_trip_id: p.scope.trip_id, actor: other },
  ],
  ["save_family_expense_planning_command_v1", { p_command: p, p_cancel: true }],
  ["get_family_expense_planning_outcome_v1", { p_command: p, p_cancel: null }],
  ["get_family_expense_planning_outcome_v1", { p_command: p }],
  [
    "save_family_expense_planning_command_v1",
    { p_command: { ...p, expense_id: "bad" } },
  ],
])(
  "refuses malformed or unlisted %s before Auth or RPC",
  async (name, args) => {
    await expect(
      (createExpensePlanningRpc() as any)(name, args),
    ).rejects.toThrow();
    expect(state.auth).not.toHaveBeenCalled();
    expect(state.rpc).not.toHaveBeenCalled();
  },
);
it("permits successor inspection/cancellation while refusing successor submit", async () => {
  const id = { ...identity, session_id: other };
  state.auth.mockResolvedValue(id);
  const call = createExpensePlanningRpc(id);
  await expect(
    call("save_family_expense_planning_command_v1", { p_command: p }),
  ).rejects.toThrow();
  expect(state.rpc).not.toHaveBeenCalled();
  await call("get_family_expense_planning_outcome_v1", {
    p_command: p,
    p_cancel: true,
  });
  expect(state.rpc).toHaveBeenCalledTimes(1);
});
it("refuses a different user before RPC", async () => {
  state.auth.mockResolvedValue({ ...identity, user_id: other });
  await expect(
    createExpensePlanningRpc()("get_family_expense_planning_outcome_v1", {
      p_command: p,
      p_cancel: false,
    }),
  ).rejects.toThrow();
  expect(state.rpc).not.toHaveBeenCalled();
});
for (const fail of [false, true])
  it.each(["session", "source", "client", "lifetime"])(
    `fences %s after ${fail ? "failed" : "successful"} I/O`,
    async (kind) => {
      let resolve!: (x: any) => void,
        reject!: (e: Error) => void,
        alive = true;
      state.rpc.mockImplementation(
        () =>
          new Promise((r, j) => {
            resolve = r;
            reject = j;
          }),
      );
      const pending = withFamilyOperationContext(
        {
          assertCurrent() {
            if (!alive) throw Error("Disposed");
          },
        },
        () =>
          createExpensePlanningRpc(identity)(
            "save_family_expense_planning_command_v1",
            {
              p_command: p,
            },
          ),
      );
      await vi.waitFor(() => expect(state.rpc).toHaveBeenCalled());
      if (kind === "session")
        state.auth.mockResolvedValue({ ...identity, session_id: other });
      else if (kind === "source") state.source = "https://other.invalid";
      else if (kind === "client") state.client = { rpc: vi.fn() };
      else alive = false;
      if (fail) reject(Error("Transport lost"));
      else resolve({ data: { ok: true }, error: null });
      await expect(pending).rejects.toThrow();
      expect(state.rpc).toHaveBeenCalledTimes(1);
    },
  );
