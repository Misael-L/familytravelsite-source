import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, expect, it, vi } from "vitest";
import {
  createExpensePlanningDeleteCommandRpc,
  expensePlanningDeleteCommandPort,
} from "../src/data/supabase/expensePlanningDeleteCommandRpc";
import { withFamilyOperationContext } from "../src/data/supabase/operationContext";
const fixture = JSON.parse(
    readFileSync(
      process.env.FAMILY_EXPENSE_PLANNING_DELETE_COMMAND_SQL_FIXTURE ||
        resolve(
          import.meta.dirname,
          "expensePlanningDeleteCommandSqlFixture.json",
        ),
      "utf8",
    ),
  ),
  r = fixture.records;
const s = vi.hoisted(() => ({
  rpc: vi.fn(),
  auth: vi.fn(),
  source: "https://fixture.invalid",
  client: {} as { rpc: ReturnType<typeof vi.fn> },
}));
vi.mock("../src/data/supabase/client", () => ({
  getSupabaseBrowserClient: () => s.client,
}));
vi.mock("../src/data/supabase/env", () => ({ getSupabaseUrl: () => s.source }));
vi.mock("../src/data/supabase/stayRpc", () => ({
  stayAuthIdentity: () => s.auth(),
}));
const id = (n: number) =>
  "fc296000-0000-4000-8000-" + n.toString(16).padStart(12, "0");
const identity = {
  user_id: r.planned_original.scope.user_id,
  session_id: r.planned_original.scope.session_id,
};
beforeEach(() => {
  s.source = "https://fixture.invalid";
  s.rpc.mockReset().mockResolvedValue({ data: { ok: true }, error: null });
  s.auth.mockReset().mockResolvedValue(identity);
  s.client = { rpc: s.rpc };
});
it("maps exactly five versioned APIs through the explicit port", async () => {
  const call = createExpensePlanningDeleteCommandRpc(),
    port = expensePlanningDeleteCommandPort(call);
  await port.save(r.planned_original);
  s.auth.mockResolvedValue({
    user_id: r.approve_original.scope.user_id,
    session_id: r.approve_original.scope.session_id,
  });
  await port.review(r.approve_original);
  await port.outcome(r.approve_original, false);
  await port.proposal({
    trip_id: r.proposal_detail.trip_id,
    proposal_id: r.proposal_ack.proposal_id,
  });
  await port.proposals(r.proposal_detail.trip_id);
  expect(s.rpc.mock.calls.map((c) => c[0])).toEqual([
    "save_family_expense_fx_delete_v2",
    "review_family_expense_fx_delete_v2",
    "get_family_expense_fx_delete_outcome_v2",
    "get_family_expense_fx_delete_proposal_v2",
    "get_family_expense_fx_delete_proposals_v2",
  ]);
  expect(s.rpc.mock.calls[2][1]).toEqual({
    p_command: r.approve_original,
    p_cancel_unknown: false,
  });
});
it.each([
  ["save_family_expense_fx_delete_v1", { p_command: r.planned_original }],
  ["save_family_expense_fx_delete_v2", { p_command: r.approve_original }],
  ["review_family_expense_fx_delete_v2", { p_command: r.planned_original }],
  [
    "get_family_expense_fx_delete_outcome_v2",
    { p_command: r.planned_original },
  ],
  [
    "get_family_expense_fx_delete_outcome_v2",
    { p_command: r.planned_original, p_cancel_unknown: "false" },
  ],
  [
    "get_family_expense_fx_delete_outcome_v2",
    {
      p_command: { ...r.approve_original, decision: null },
      p_cancel_unknown: false,
    },
  ],
  [
    "get_family_expense_fx_delete_proposal_v2",
    { p_trip_id: r.planned_original.scope.trip_id, p_proposal_id: null },
  ],
  [
    "get_family_expense_fx_delete_proposals_v2",
    { p_trip_id: r.planned_original.scope.trip_id, extra: true },
  ],
  ["from", {}],
])(
  "refuses malformed/unsupported %s before Auth or network %#",
  async (name, p) => {
    await expect(
      (createExpensePlanningDeleteCommandRpc() as any)(name, p),
    ).rejects.toThrow();
    expect(s.auth).not.toHaveBeenCalled();
    expect(s.rpc).not.toHaveBeenCalled();
  },
);
it("captures command input before asynchronous Auth checks", async () => {
  const p = structuredClone(r.planned_original),
    pending = createExpensePlanningDeleteCommandRpc()(
      "save_family_expense_fx_delete_v2",
      { p_command: p },
    );
  p.context.planning.desired.person_count = 999;
  await pending;
  expect(
    s.rpc.mock.calls[0][1].p_command.context.planning.desired.person_count,
  ).toBe(r.planned_original.context.planning.desired.person_count);
});
it.each(["user_id", "session_id"])(
  "refuses a different %s before send",
  async (key) => {
    s.auth.mockResolvedValue({ ...identity, [key]: id(2) });
    await expect(
      createExpensePlanningDeleteCommandRpc()(
        "save_family_expense_fx_delete_v2",
        { p_command: r.planned_original },
      ),
    ).rejects.toThrow();
    expect(s.rpc).not.toHaveBeenCalled();
  },
);
it("allows a same-user successor only for outcome inspection/cancellation", async () => {
  s.auth.mockResolvedValue({ ...identity, session_id: id(5) });
  await createExpensePlanningDeleteCommandRpc()(
    "get_family_expense_fx_delete_outcome_v2",
    { p_command: r.planned_original, p_cancel_unknown: true },
  );
  expect(s.rpc).toHaveBeenCalledTimes(1);
});
it("clones the expected opening identity", async () => {
  const expected = { ...identity },
    call = createExpensePlanningDeleteCommandRpc(expected);
  expected.session_id = id(3);
  await call("save_family_expense_fx_delete_v2", {
    p_command: r.planned_original,
  });
  s.auth.mockResolvedValue({ ...identity, session_id: id(5) });
  await expect(
    call("get_family_expense_fx_delete_outcome_v2", {
      p_command: r.planned_original,
      p_cancel_unknown: false,
    }),
  ).rejects.toThrow();
  expect(s.rpc).toHaveBeenCalledTimes(1);
});
it("never sends after an Auth failure", async () => {
  s.auth.mockRejectedValue(Error("No session"));
  await expect(
    createExpensePlanningDeleteCommandRpc()(
      "save_family_expense_fx_delete_v2",
      { p_command: r.planned_original },
    ),
  ).rejects.toThrow();
  expect(s.rpc).not.toHaveBeenCalled();
});
for (const fail of [false, true])
  it.each(["source", "client", "session", "account", "lifetime"])(
    `fences %s after ${fail ? "failed" : "successful"} network I/O`,
    async (change) => {
      let alive = true,
        resolve!: (v: any) => void,
        reject!: (e: Error) => void;
      s.rpc.mockImplementation(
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
          createExpensePlanningDeleteCommandRpc()(
            "save_family_expense_fx_delete_v2",
            { p_command: r.planned_original },
          ),
      );
      await vi.waitFor(() => expect(s.rpc).toHaveBeenCalled());
      if (change === "source") s.source = "https://other.invalid";
      else if (change === "client") s.client = { rpc: vi.fn() };
      else if (change === "session")
        s.auth.mockResolvedValue({ ...identity, session_id: id(5) });
      else if (change === "account")
        s.auth.mockResolvedValue({ ...identity, user_id: id(5) });
      else alive = false;
      if (fail) reject(Error("Lost network"));
      else resolve({ data: { ok: true }, error: null });
      await expect(pending).rejects.toThrow();
      expect(s.rpc).toHaveBeenCalledTimes(1);
    },
  );
it("discards ownership lost during opening Auth before any RPC", async () => {
  s.auth.mockImplementation(async () => {
    s.source = "https://other.invalid";
    return identity;
  });
  await expect(
    createExpensePlanningDeleteCommandRpc()(
      "save_family_expense_fx_delete_v2",
      { p_command: r.planned_original },
    ),
  ).rejects.toThrow();
  expect(s.rpc).not.toHaveBeenCalled();
});
it("propagates an owned server rejection without fallback", async () => {
  const error = Error("Denied");
  s.rpc.mockResolvedValue({ data: null, error });
  await expect(
    createExpensePlanningDeleteCommandRpc()(
      "save_family_expense_fx_delete_v2",
      { p_command: r.planned_original },
    ),
  ).rejects.toBe(error);
  expect(s.rpc).toHaveBeenCalledTimes(1);
});
