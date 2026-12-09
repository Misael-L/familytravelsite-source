import { beforeEach, expect, it, vi } from "vitest";
import wire from "./expenseFxCommandSqlFixture.json";
import {
  createExpenseFxAuthorRpc,
  createExpenseFxAuthorHistoryRpc,
} from "../src/data/supabase/expenseFxAuthorRpc";
import { withFamilyOperationContext } from "../src/data/supabase/operationContext";
const state = vi.hoisted(() => ({
  rpc: vi.fn(),
  auth: vi.fn(),
  source: "http://127.0.0.1:58071",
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
const c = wire.records.proposal_command,
  query = () => ({
    trip_id: c.scope.trip_id,
    proposal_id: "fc270000-0000-4000-8000-000000000099",
  }),
  identity = () => ({
    user_id: c.scope.user_id,
    session_id: c.scope.session_id,
  });
beforeEach(() => {
  state.source = "http://127.0.0.1:58071";
  state.rpc
    .mockReset()
    .mockResolvedValue({ data: { retained: true }, error: null });
  state.auth.mockReset().mockResolvedValue(identity());
  state.client = { rpc: state.rpc };
});
it("calls only the author reader with two UUID arguments", async () => {
  expect(await createExpenseFxAuthorRpc(identity())(query())).toEqual({
    retained: true,
  });
  expect(state.rpc).toHaveBeenCalledExactlyOnceWith(
    "get_family_expense_fx_author_command_v1",
    { p_trip_id: c.scope.trip_id, p_proposal_id: query().proposal_id },
  );
});
it("refuses caller-supplied scope or command before authentication", async () => {
  await expect(
    createExpenseFxAuthorRpc()({ ...query(), scope: {} } as any),
  ).rejects.toThrow();
  expect(state.auth).not.toHaveBeenCalled();
  expect(state.rpc).not.toHaveBeenCalled();
});
it("refuses a different opening user before the request", async () => {
  await expect(
    createExpenseFxAuthorRpc({ ...identity(), user_id: query().proposal_id })(
      query(),
    ),
  ).rejects.toThrow();
  expect(state.rpc).not.toHaveBeenCalled();
});
it.each(["session", "source", "client", "owner"])(
  "fences a mid-request %s change",
  async (kind) => {
    let live = true;
    state.rpc.mockImplementation(async () => {
      if (kind === "session")
        state.auth.mockResolvedValue({
          ...identity(),
          session_id: query().proposal_id,
        });
      if (kind === "source") state.source = "http://127.0.0.1:58072";
      if (kind === "client") state.client = { rpc: vi.fn() };
      if (kind === "owner") live = false;
      return { data: { retained: true }, error: null };
    });
    const work = () => createExpenseFxAuthorRpc(identity())(query());
    await expect(
      withFamilyOperationContext(
        {
          assertCurrent() {
            if (!live) throw Error("ended");
          },
        },
        work,
      ),
    ).rejects.toThrow();
    expect(state.rpc).toHaveBeenCalledTimes(1);
  },
);
it("preserves a backend refusal without converting it to success", async () => {
  const failure = { code: "42501", message: "Own command unavailable" };
  state.rpc.mockResolvedValue({ data: null, error: failure });
  await expect(createExpenseFxAuthorRpc()(query())).rejects.toEqual(failure);
});

it("calls only the bounded history reader with explicit nullable cursor fields", async () => {
  await createExpenseFxAuthorHistoryRpc(identity())({
    trip_id: c.scope.trip_id,
    limit: 2,
    before: null,
  });
  expect(state.rpc).toHaveBeenCalledExactlyOnceWith(
    "list_family_expense_fx_author_history_v1",
    {
      p_trip_id: c.scope.trip_id,
      p_limit: 2,
      p_before_at: null,
      p_before_id: null,
    },
  );
});
it("refuses malformed history cursor inputs before authentication", async () => {
  await expect(
    createExpenseFxAuthorHistoryRpc()({
      trip_id: c.scope.trip_id,
      limit: 2,
      before: { recorded_at: "wrong", proposal_id: query().proposal_id },
    }),
  ).rejects.toThrow();
  expect(state.auth).not.toHaveBeenCalled();
  expect(state.rpc).not.toHaveBeenCalled();
});
