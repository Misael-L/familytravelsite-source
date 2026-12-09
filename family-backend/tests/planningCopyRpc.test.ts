import { beforeEach, expect, it, vi } from "vitest";
import wire from "./tripPlanningCopySqlFixture.json";
import {
  createPlanningCopyRpc,
  planningCopyPort,
} from "../src/data/supabase/planningCopyRpc";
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
const p = (wire.records as any).original.command,
  other = "fc294000-0000-4000-8000-000000000001",
  identity = { user_id: p.scope.user_id, session_id: p.scope.session_id };
beforeEach(() => {
  state.source = "https://fixture.invalid";
  state.rpc.mockReset().mockResolvedValue({ data: { ok: true }, error: null });
  state.auth.mockReset().mockResolvedValue(identity);
  state.client = { rpc: state.rpc };
});
it("maps only the three qualified planning-copy wrappers with explicit cancellation choice", async () => {
  const call = createPlanningCopyRpc(identity),
    port = planningCopyPort(call);
  await port.writeContext(p.source_trip_id);
  await port.save(p);
  await port.outcome(p, false);
  await port.outcome(p, true);
  expect(state.rpc.mock.calls).toEqual([
    [
      "get_family_trip_planning_copy_write_context_v1",
      { p_trip_id: p.source_trip_id },
    ],
    ["copy_family_trip_with_planning_v1", { p_command: p }],
    [
      "get_family_trip_planning_copy_outcome_v2",
      { p_command: p, p_cancel: false },
    ],
    [
      "get_family_trip_planning_copy_outcome_v2",
      { p_command: p, p_cancel: true },
    ],
  ]);
});
it.each([
  ["other", {}],
  ["get_family_trip_planning_copy_write_context_v1", { p_trip_id: "bad" }],
  [
    "get_family_trip_planning_copy_write_context_v1",
    { p_trip_id: p.source_trip_id, actor: other },
  ],
  ["copy_family_trip_with_planning_v1", { p_command: p, p_cancel: true }],
  [
    "get_family_trip_planning_copy_outcome_v2",
    { p_command: p, p_cancel: null },
  ],
  ["get_family_trip_planning_copy_outcome_v2", { p_command: p }],
  ["copy_family_trip_with_planning_v1", { p_command: { ...p, title: "" } }],
])(
  "refuses malformed or unlisted %s before Auth or RPC",
  async (name, args) => {
    await expect(
      (createPlanningCopyRpc() as any)(name, args),
    ).rejects.toThrow();
    expect(state.auth).not.toHaveBeenCalled();
    expect(state.rpc).not.toHaveBeenCalled();
  },
);
it("permits successor inspection/cancellation while refusing successor submit", async () => {
  const id = { ...identity, session_id: other };
  state.auth.mockResolvedValue(id);
  const call = createPlanningCopyRpc(id);
  await expect(
    call("copy_family_trip_with_planning_v1", { p_command: p }),
  ).rejects.toThrow();
  expect(state.rpc).not.toHaveBeenCalled();
  await call("get_family_trip_planning_copy_outcome_v2", {
    p_command: p,
    p_cancel: true,
  });
  expect(state.rpc).toHaveBeenCalledTimes(1);
});
it("refuses a different user before RPC", async () => {
  state.auth.mockResolvedValue({ ...identity, user_id: other });
  await expect(
    createPlanningCopyRpc()("get_family_trip_planning_copy_outcome_v2", {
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
          createPlanningCopyRpc(identity)("copy_family_trip_with_planning_v1", {
            p_command: p,
          }),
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
