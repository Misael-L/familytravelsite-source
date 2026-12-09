import { beforeEach, expect, it, vi } from "vitest";
import wire from "./expenseBundleSqlFixture.json";
import { createExpenseBundleUploadPreflightRpc } from "../src/data/supabase/expenseBundleUploadPreflightRpc";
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
const c = wire.fixtures.bundle_context;
const query = () => ({
  trip_id: c.scope.trip_id,
  expense_id: c.expense_id,
  ...c.targets,
  publication: "direct" as const,
});
const actor = () => ({
  user_id: c.scope.user_id,
  session_id: c.scope.session_id,
});
beforeEach(() => {
  state.source = "http://127.0.0.1:58071";
  state.rpc
    .mockReset()
    .mockResolvedValue({ data: { example: true }, error: null });
  state.auth.mockReset().mockResolvedValue(actor());
  state.client = { rpc: state.rpc };
});
it("uses the exact new wrapper and five arguments without files, actor overrides or writes", async () => {
  expect(await createExpenseBundleUploadPreflightRpc(actor())(query())).toEqual(
    { example: true },
  );
  expect(state.rpc).toHaveBeenCalledExactlyOnceWith(
    "get_family_expense_bundle_upload_preflight_v1",
    {
      p_trip_id: c.scope.trip_id,
      p_expense_id: c.expense_id,
      p_currency_code: c.targets.currency_code,
      p_reservation_id: null,
      p_publication: "direct",
    },
  );
});
it.each(["extra", "files", "legacy", "missing", "numeric-id"] as const)(
  "rejects %s before authentication or RPC",
  async (kind) => {
    const q = query();
    if (kind === "extra") Object.assign(q, { user_id: c.scope.user_id });
    if (kind === "files") Object.assign(q, { file_ids: [] });
    if (kind === "legacy") Object.assign(q, { publication: "create" });
    if (kind === "missing")
      delete (q as { currency_code?: string }).currency_code;
    if (kind === "numeric-id") Object.assign(q, { expense_id: 1 });
    await expect(createExpenseBundleUploadPreflightRpc()(q)).rejects.toThrow();
    expect(state.auth).not.toHaveBeenCalled();
    expect(state.rpc).not.toHaveBeenCalled();
  },
);
it("copies pending arguments before authentication completes", async () => {
  let release!: () => void;
  const wait = new Promise<void>((r) => {
    release = r;
  });
  state.auth.mockImplementationOnce(async () => {
    await wait;
    return actor();
  });
  const q = query(),
    wanted = structuredClone(q),
    pending = createExpenseBundleUploadPreflightRpc()(q);
  q.currency_code = "EUR";
  release();
  await pending;
  expect(state.rpc.mock.calls[0][1].p_currency_code).toBe(wanted.currency_code);
});
it("binds a copied expected sign-in before any RPC", async () => {
  const identity = actor(),
    call = createExpenseBundleUploadPreflightRpc(identity);
  identity.session_id = crypto.randomUUID();
  await call(query());
  state.rpc.mockClear();
  state.auth.mockResolvedValue({ ...actor(), session_id: identity.session_id });
  await expect(call(query())).rejects.toThrow("sign-in");
  expect(state.rpc).not.toHaveBeenCalled();
});
it.each(["source", "client", "sign-in", "owner"] as const)(
  "fences success and error after %s drift",
  async (kind) => {
    for (const failed of [false, true]) {
      const client = state.client,
        source = state.source;
      let current = true;
      state.rpc.mockImplementationOnce(async () => {
        if (kind === "source") state.source = "https://other.invalid";
        if (kind === "client") state.client = { rpc: vi.fn() };
        if (kind === "sign-in")
          state.auth.mockResolvedValue({
            ...actor(),
            session_id: crypto.randomUUID(),
          });
        if (kind === "owner") current = false;
        if (failed) throw Error("Stale reply");
        return { data: {}, error: null };
      });
      await expect(
        withFamilyOperationContext(
          {
            assertCurrent: () => {
              if (!current) throw Error("Ended");
            },
          },
          () => createExpenseBundleUploadPreflightRpc(actor())(query()),
        ),
      ).rejects.not.toThrow("Stale reply");
      state.client = client;
      state.source = source;
      state.auth.mockResolvedValue(actor());
    }
  },
);
it("preserves an authoritative refusal without a legacy fallback or retry", async () => {
  const error = { code: "42501", message: "Current authority required" };
  state.rpc.mockResolvedValue({ data: null, error });
  await expect(createExpenseBundleUploadPreflightRpc()(query())).rejects.toBe(
    error,
  );
  expect(state.rpc).toHaveBeenCalledOnce();
});
