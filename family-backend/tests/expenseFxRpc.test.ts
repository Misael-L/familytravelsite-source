import { readFileSync } from "node:fs";
import { beforeEach, expect, it, vi } from "vitest";
import reference from "./expenseFxApiSqlFixture.json";
import deleteWire from "./expenseFxDeleteSqlFixture.json";
import {
  createExpenseFxRpc,
  expenseFxCommandPort,
  expenseFxDeletePort,
  type ExpenseFxRpcArgs,
} from "../src/data/supabase/expenseFxRpc";
import { withFamilyOperationContext } from "../src/data/supabase/operationContext";
import {
  parseExpenseFxCommand,
  parseExpenseFxReview,
} from "../src/lib/costs/expenseFxCommand";
import {
  parseExpenseFxDeleteCommand,
  parseExpenseFxDeleteReview,
} from "../src/lib/costs/expenseFxDelete";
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
const records = process.env.FAMILY_FX_API_SQL_FIXTURE
  ? JSON.parse(readFileSync(process.env.FAMILY_FX_API_SQL_FIXTURE, "utf8"))
      .records
  : reference.records;
const c = parseExpenseFxCommand(records.save_command),
  d = parseExpenseFxDeleteCommand(records.delete_command),
  r = parseExpenseFxReview(records.review_command),
  dr = parseExpenseFxDeleteReview(deleteWire.records.review_command);
const args: Omit<
  ExpenseFxRpcArgs,
  | "get_family_payment_context_v1"
  | "save_family_payment_command_v1"
  | "get_family_payment_outcome_v1"
  | "request_family_payment_history_export_v1"
  | "get_family_settlement_batch_context_v1"
  | "save_family_settlement_batch_v1"
  | "get_family_settlement_batch_outcome_v1"
  | "request_family_settlement_export_v1"
  | "get_family_payment_proposal_context_v1"
  | "get_family_payment_proposal_v1"
  | "get_family_payment_proposals_v1"
  | "save_family_payment_governance_v1"
  | "get_family_payment_governance_outcome_v1"
  | "request_family_payment_governance_export_v1"
  | "get_family_settlement_proposal_context_v1"
  | "get_family_settlement_proposal_v1"
  | "get_family_settlement_proposals_v1"
  | "save_family_settlement_governance_v1"
  | "get_family_settlement_governance_outcome_v1"
  | "request_family_settlement_governance_export_v1"
> = {
  get_family_expense_snapshot_v3: { p_trip_id: c.scope.trip_id },
  get_family_settlement_snapshot_v1: { p_trip_id: c.scope.trip_id },
  get_family_expense_fx_context_v1: {
    p_trip_id: c.scope.trip_id,
    p_expense_id: c.expense_id,
    p_desired: c.context.desired,
    p_selection: c.context.selection,
    p_file_ids: c.context.receipt_files.map((f) => f.file_id),
  },
  get_family_expense_fx_delete_context_v1: {
    p_trip_id: d.scope.trip_id,
    p_expense_id: d.expense_id,
  },
  save_family_expense_fx_command_v1: { p_command: c },
  get_family_expense_fx_outcome_v1: { p_command: c, p_cancel: false },
  review_family_expense_fx_command_v1: { p_command: r },
  get_family_expense_fx_review_outcome_v1: { p_command: r, p_cancel: false },
  get_family_expense_fx_proposals_v1: { p_trip_id: c.scope.trip_id },
  get_family_expense_fx_proposal_v1: {
    p_trip_id: r.scope.trip_id,
    p_proposal_id: r.proposal_id,
  },
  save_family_expense_fx_delete_v1: { p_command: d },
  get_family_expense_fx_delete_outcome_v1: { p_command: d, p_cancel: false },
  review_family_expense_fx_delete_v1: { p_command: dr },
  get_family_expense_fx_delete_review_outcome_v1: {
    p_command: dr,
    p_cancel: false,
  },
  get_family_expense_fx_delete_proposals_v1: { p_trip_id: d.scope.trip_id },
  get_family_expense_fx_delete_proposal_v1: {
    p_trip_id: dr.scope.trip_id,
    p_proposal_id: dr.proposal_id,
  },
  copy_family_trip_with_fx_v2: {
    p_operation_id: c.operation_id,
    p_source_trip_id: c.scope.trip_id,
    p_title: "Exact title",
    p_scope: c.scope,
  },
  get_family_trip_fx_copy_outcome_v2: {
    p_operation_id: c.operation_id,
    p_source_trip_id: c.scope.trip_id,
    p_scope: c.scope,
  },
  request_family_fx_export_v1: { p_family_id: c.scope.family_id },
  request_family_payment_export_v1: { p_family_id: c.scope.family_id },
};
beforeEach(() => {
  state.source = "https://fixture.invalid";
  state.rpc
    .mockReset()
    .mockResolvedValue({ data: records.save_ack, error: null });
  state.client = { rpc: state.rpc };
  state.auth.mockReset().mockResolvedValue({
    user_id: c.scope.user_id,
    session_id: c.scope.session_id,
  });
});
it.each(Object.keys(args) as (keyof typeof args)[])(
  "uses the exact allowlisted wrapper and bytes for %s",
  async (name) => {
    const input = args[name];
    if ("p_command" in input)
      state.auth.mockResolvedValue({
        user_id: input.p_command.scope.user_id,
        session_id: input.p_command.scope.session_id,
      });
    expect(await createExpenseFxRpc()(name, input)).toEqual(records.save_ack);
    expect(state.rpc).toHaveBeenCalledExactlyOnceWith(name, input);
  },
);
it.each([
  "legacy",
  "private",
  "actor-override",
  "missing-cancel",
  "null-cancel",
  "numeric-rate",
  "context-extra",
  "file-order",
  "empty-copy-title",
] as const)("rejects %s before authentication or network", async (kind) => {
  let name: string = "get_family_expense_fx_outcome_v1",
    input: unknown = args.get_family_expense_fx_outcome_v1;
  if (kind === "legacy") name = "save_family_expense_command_v1";
  if (kind === "private") name = "save_expense_fx_command_v1";
  if (kind === "actor-override")
    input = { ...(input as object), actor_user_id: c.scope.user_id };
  if (kind === "missing-cancel") input = { p_command: c };
  if (kind === "null-cancel") input = { p_command: c, p_cancel: null };
  if (kind === "numeric-rate") {
    const p = structuredClone(c);
    p.context.desired.exchange_rate = 1 as never;
    input = { p_command: p, p_cancel: false };
  }
  if (kind === "context-extra") {
    name = "get_family_expense_fx_context_v1";
    input = { ...args.get_family_expense_fx_context_v1, p_override: true };
  }
  if (kind === "file-order") {
    name = "get_family_expense_fx_context_v1";
    input = {
      ...args.get_family_expense_fx_context_v1,
      p_file_ids: [c.expense_id, c.expense_id],
    };
  }
  if (kind === "empty-copy-title") {
    name = "copy_family_trip_with_fx_v2";
    input = { ...args.copy_family_trip_with_fx_v2, p_title: "  " };
  }
  await expect(
    createExpenseFxRpc()(name as never, input as never),
  ).rejects.toThrow();
  expect(state.auth).not.toHaveBeenCalled();
  expect(state.rpc).not.toHaveBeenCalled();
});
it("maps command/delete ports without falling back to old commands or tables", async () => {
  const call = vi.fn().mockResolvedValue({});
  const p = expenseFxCommandPort(call),
    q = expenseFxDeletePort(call);
  await p.context({
    trip_id: c.scope.trip_id,
    expense_id: c.expense_id,
    desired: c.context.desired,
    selection: c.context.selection,
    file_ids: [],
  });
  await p.save(c);
  await p.outcome(c, true);
  await q.context(d.scope.trip_id, d.expense_id);
  await q.save(d);
  await q.outcome(d, true);
  expect(call.mock.calls.map((a) => a[0])).toEqual([
    "get_family_expense_fx_context_v1",
    "save_family_expense_fx_command_v1",
    "get_family_expense_fx_outcome_v1",
    "get_family_expense_fx_delete_context_v1",
    "save_family_expense_fx_delete_v1",
    "get_family_expense_fx_delete_outcome_v1",
  ]);
});
it.each([false, true])(
  "successor inspection is allowed but direct submission is refused (deletion=%s)",
  async (deletion) => {
    const p = deletion ? d : c;
    state.auth.mockResolvedValue({
      user_id: p.scope.user_id,
      session_id: "fc274000-0000-4000-8000-000000000099",
    });
    const rpc = createExpenseFxRpc();
    await rpc(
      deletion
        ? "get_family_expense_fx_delete_outcome_v1"
        : "get_family_expense_fx_outcome_v1",
      { p_command: p as never, p_cancel: false },
    );
    expect(state.rpc).toHaveBeenCalledTimes(1);
    state.rpc.mockClear();
    await expect(
      rpc(
        deletion
          ? "save_family_expense_fx_delete_v1"
          : "save_family_expense_fx_command_v1",
        { p_command: p as never },
      ),
    ).rejects.toThrow();
    expect(state.rpc).not.toHaveBeenCalled();
  },
);
it.each([
  "opening-user",
  "before-session",
  "after-session",
  "source",
  "client",
  "host",
] as const)(
  "fences %s changes without accepting another lifecycle result",
  async (kind) => {
    const id = "fc274000-0000-4000-8000-000000000099",
      opening = { user_id: c.scope.user_id, session_id: c.scope.session_id },
      changed = { ...opening, session_id: id };
    let disposed = false;
    const owner = {
      assertCurrent: () => {
        if (disposed) throw Error("disposed");
      },
    };
    if (kind === "opening-user")
      state.auth.mockResolvedValue({ ...opening, user_id: id });
    if (kind === "before-session")
      state.auth.mockResolvedValueOnce(opening).mockResolvedValue(changed);
    if (kind === "after-session")
      state.auth
        .mockResolvedValueOnce(opening)
        .mockResolvedValueOnce(opening)
        .mockResolvedValue(changed);
    if (["source", "client", "host"].includes(kind))
      state.rpc.mockImplementation(async () => {
        if (kind === "source") state.source = "https://other.invalid";
        if (kind === "client") state.client = { rpc: vi.fn() };
        if (kind === "host") disposed = true;
        return { data: records.save_ack, error: null };
      });
    await expect(
      withFamilyOperationContext(owner, () =>
        createExpenseFxRpc()("save_family_expense_fx_command_v1", {
          p_command: c,
        }),
      ),
    ).rejects.toThrow();
    expect(state.rpc).toHaveBeenCalledTimes(
      ["opening-user", "before-session"].includes(kind) ? 0 : 1,
    );
  },
);
it("propagates a server rejection without changing or retrying the retained original", async () => {
  const error = { code: "PT409", message: "Retain original" };
  state.rpc.mockResolvedValue({ error, data: null });
  await expect(
    createExpenseFxRpc()("save_family_expense_fx_command_v1", { p_command: c }),
  ).rejects.toEqual(error);
  expect(state.rpc).toHaveBeenCalledTimes(1);
});

it.each([
  "copy_family_trip_with_fx_v2",
  "get_family_trip_fx_copy_outcome_v2",
] as const)("refuses malformed or stale current scope for %s", async (name) => {
  const input = structuredClone(args[name]);
  for (const bad of [
    null,
    { ...c.scope, extra: true },
    { ...c.scope, trip_id: c.expense_id },
  ]) {
    await expect(
      createExpenseFxRpc()(name, { ...input, p_scope: bad } as never),
    ).rejects.toThrow();
    expect(state.auth).not.toHaveBeenCalled();
  }
  for (const key of ["user_id", "session_id"] as const) {
    await expect(
      createExpenseFxRpc()(name, {
        ...input,
        p_scope: { ...c.scope, [key]: "fc275000-0000-4000-8000-000000000099" },
      } as never),
    ).rejects.toThrow("Expected current copy sign-in required");
    expect(state.rpc).not.toHaveBeenCalled();
  }
});
it.each(["copy_family_trip_with_fx_v1", "get_family_trip_fx_copy_outcome_v1"])(
  "refuses unbound predecessor %s before Auth or network",
  async (name) => {
    await expect(
      createExpenseFxRpc()(name as never, {} as never),
    ).rejects.toThrow();
    expect(state.auth).not.toHaveBeenCalled();
    expect(state.rpc).not.toHaveBeenCalled();
  },
);
it("passes current successor scope separately from the immutable original", async () => {
  const scope = {
    ...c.scope,
    session_id: "fc275000-0000-4000-8000-000000000099",
  };
  state.auth.mockResolvedValue({
    user_id: scope.user_id,
    session_id: scope.session_id,
  });
  const input = { ...args.copy_family_trip_with_fx_v2, p_scope: scope };
  await createExpenseFxRpc()("copy_family_trip_with_fx_v2", input);
  expect(state.rpc).toHaveBeenCalledExactlyOnceWith(
    "copy_family_trip_with_fx_v2",
    input,
  );
});

it.each([
  "copy_family_trip_with_fx_v2",
  "get_family_trip_fx_copy_outcome_v2",
] as const)(
  "captures the exact current scope before asynchronous Auth for %s",
  async (name) => {
    const input = structuredClone(args[name]),
      expected = structuredClone(input);
    state.auth.mockImplementation(async () => {
      input.p_scope.person_id = "fc275000-0000-4000-8000-000000000099";
      return { user_id: c.scope.user_id, session_id: c.scope.session_id };
    });
    await createExpenseFxRpc()(name, input);
    expect(state.rpc).toHaveBeenCalledExactlyOnceWith(name, expected);
  },
);
