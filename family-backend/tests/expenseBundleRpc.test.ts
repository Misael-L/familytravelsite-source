import { beforeEach, expect, it, vi } from "vitest";
import wire from "./expenseBundleSqlFixture.json";
import {
  createExpenseBundleRpc,
  expenseBundleRpc,
  expenseBundleCommandPort,
  expenseBundleReviewPort,
  type ExpenseBundleRpcArgs,
} from "../src/data/supabase/expenseBundleRpc";
import { withFamilyOperationContext } from "../src/data/supabase/operationContext";
import {
  parseExpenseBundleCommand,
  parseExpenseBundleReview,
} from "../src/lib/costs/expenseBundle";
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
const command = () =>
    structuredClone(
      parseExpenseBundleCommand(wire.fixtures.bundle_direct_original),
    ),
  review = () => parseExpenseBundleReview(wire.fixtures.bundle_approved_review);
const args: ExpenseBundleRpcArgs = {
  get_family_expense_bundle_context_v1: {
    p_trip_id: command().scope.trip_id,
    p_expense_id: command().expense_id,
    p_currency_code: command().targets.currency_code,
    p_reservation_id: command().targets.reservation_id,
    p_file_ids: command().receipt_files.map((f) => f.file_id),
  },
  save_family_expense_bundle_v1: { p_command: command() },
  get_family_expense_bundle_outcome_v1: {
    p_command: command(),
    p_cancel: false,
  },
  review_family_expense_bundle_v1: { p_command: review() },
  get_family_expense_bundle_review_outcome_v1: {
    p_command: review(),
    p_cancel: false,
  },
  get_family_expense_bundle_proposals_v1: {
    p_trip_id: command().scope.trip_id,
  },
  get_family_expense_bundle_proposal_v1: {
    p_trip_id: review().scope.trip_id,
    p_proposal_id: review().proposal_id,
  },
};
beforeEach(() => {
  state.source = "http://127.0.0.1:58071";
  state.rpc
    .mockReset()
    .mockResolvedValue({
      data: wire.fixtures.bundle_direct_outcome,
      error: null,
    });
  state.client = { rpc: state.rpc };
  state.auth.mockReset().mockResolvedValue({
    user_id: command().scope.user_id,
    session_id: command().scope.session_id,
  });
});
it.each(Object.keys(args) as (keyof ExpenseBundleRpcArgs)[])(
  "uses exact wrapper and fields for %s",
  async (name) => {
    const input = args[name];
    if ("p_command" in input)
      state.auth.mockResolvedValue({
        user_id: input.p_command.scope.user_id,
        session_id: input.p_command.scope.session_id,
      });
    expect(await expenseBundleRpc(name, input)).toEqual(
      wire.fixtures.bundle_direct_outcome,
    );
    expect(state.rpc).toHaveBeenCalledExactlyOnceWith(name, input);
  },
);
it.each([
  ["legacy", "save_family_expense_command_v1", {}],
  [
    "actor override",
    "get_family_expense_bundle_proposals_v1",
    {
      p_trip_id: command().scope.trip_id,
      p_actor_user_id: command().scope.user_id,
    },
  ],
  [
    "missing cancellation",
    "get_family_expense_bundle_outcome_v1",
    { p_command: command() },
  ],
  [
    "numeric revision",
    "save_family_expense_bundle_v1",
    {
      p_command: {
        ...command(),
        observation: { ...command().observation, expense_revision: 9 },
      },
    },
  ],
  [
    "missing file",
    "get_family_expense_bundle_context_v1",
    { ...args.get_family_expense_bundle_context_v1, p_file_ids: undefined },
  ],
] as const)(
  "refuses %s before authentication or RPC",
  async (_label, name, input) => {
    await expect(
      expenseBundleRpc(name as never, input as never),
    ).rejects.toThrow();
    expect(state.rpc).not.toHaveBeenCalled();
    expect(state.auth).not.toHaveBeenCalled();
  },
);
it("maps SDK ports to the new protocols without legacy tables, raw writes or fallback", async () => {
  const c = command();
  await expenseBundleCommandPort().context({
    trip_id: c.scope.trip_id,
    expense_id: c.expense_id,
    currency_code: c.targets.currency_code,
    reservation_id: c.targets.reservation_id,
    file_ids: c.receipt_files.map((f) => f.file_id),
  });
  await expenseBundleCommandPort().save(c);
  await expenseBundleCommandPort().outcome(c, true);
  const r = review();
  state.auth.mockResolvedValue({
    user_id: r.scope.user_id,
    session_id: r.scope.session_id,
  });
  await expenseBundleReviewPort().detail(r.scope.trip_id, r.proposal_id);
  await expenseBundleReviewPort().review(r);
  await expenseBundleReviewPort().outcome(r, true);
  expect(state.rpc.mock.calls.map((c) => c[0])).toEqual([
    "get_family_expense_bundle_context_v1",
    "save_family_expense_bundle_v1",
    "get_family_expense_bundle_outcome_v1",
    "get_family_expense_bundle_proposal_v1",
    "review_family_expense_bundle_v1",
    "get_family_expense_bundle_review_outcome_v1",
  ]);
});
it.each(["author", "reviewer"])(
  "permits successor recovery but refuses predecessor dispatch for %s",
  async (kind) => {
    const p = kind === "author" ? command() : review();
    state.auth.mockResolvedValue({
      user_id: p.scope.user_id,
      session_id: crypto.randomUUID(),
    });
    await expect(
      kind === "author"
        ? expenseBundleCommandPort().save(p as ReturnType<typeof command>)
        : expenseBundleReviewPort().review(p as ReturnType<typeof review>),
    ).rejects.toThrow("sign-in");
    expect(state.rpc).not.toHaveBeenCalled();
    await expenseBundleRpc(
      kind === "author"
        ? "get_family_expense_bundle_outcome_v1"
        : "get_family_expense_bundle_review_outcome_v1",
      { p_command: p, p_cancel: true } as never,
    );
    expect(state.rpc).toHaveBeenCalledOnce();
  },
);
it("refuses another actor and captures query identity independently of request data", async () => {
  state.auth.mockResolvedValue({
    user_id: crypto.randomUUID(),
    session_id: command().scope.session_id,
  });
  await expect(
    expenseBundleCommandPort().outcome(command(), false),
  ).rejects.toThrow("sign-in");
  await expect(
    createExpenseBundleRpc({
      user_id: command().scope.user_id,
      session_id: command().scope.session_id,
    })(
      "get_family_expense_bundle_proposals_v1",
      args.get_family_expense_bundle_proposals_v1,
    ),
  ).rejects.toThrow("sign-in");
  expect(state.rpc).not.toHaveBeenCalled();
});
it.each(["source", "client", "sign-in", "owner"] as const)(
  "fences success and error after %s drift",
  async (kind) => {
    for (const failed of [false, true]) {
      let active = true;
      const client = state.client,
        source = state.source;
      state.rpc.mockImplementationOnce(async () => {
        if (kind === "source") state.source = "https://other.invalid";
        if (kind === "client") state.client = { rpc: vi.fn() };
        if (kind === "sign-in")
          state.auth.mockResolvedValue({
            user_id: command().scope.user_id,
            session_id: crypto.randomUUID(),
          });
        if (kind === "owner") active = false;
        if (failed) throw Error("Old response");
        return { data: wire.fixtures.bundle_direct_outcome, error: null };
      });
      await expect(
        withFamilyOperationContext(
          {
            assertCurrent: () => {
              if (!active) throw Error("Owner ended");
            },
          },
          () => expenseBundleCommandPort().save(command()),
        ),
      ).rejects.not.toThrow("Old response");
      state.client = client;
      state.source = source;
      state.auth.mockResolvedValue({
        user_id: command().scope.user_id,
        session_id: command().scope.session_id,
      });
    }
  },
);
it("retains exact argument bytes while authentication is pending", async () => {
  let release!: () => void;
  const wait = new Promise<void>((r) => {
    release = r;
  });
  state.auth.mockImplementationOnce(async () => {
    await wait;
    return {
      user_id: command().scope.user_id,
      session_id: command().scope.session_id,
    };
  });
  const input = command(),
    before = structuredClone(input),
    promise = expenseBundleCommandPort().save(input);
  input.observation.expense_revision = "19";
  release();
  await promise;
  expect(state.rpc.mock.calls[0][1]).toEqual({ p_command: before });
});
it("preserves current server refusals without retry or cleanup", async () => {
  const error = { code: "42501", message: "Current Family authority required" };
  state.rpc.mockResolvedValue({ data: null, error });
  await expect(expenseBundleCommandPort().save(command())).rejects.toBe(error);
  expect(state.rpc).toHaveBeenCalledOnce();
});
