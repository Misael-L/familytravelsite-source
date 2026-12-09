import { beforeEach, expect, it, vi } from "vitest";
import { createExpensePlanningDeleteContextRpc } from "../src/data/supabase/expensePlanningDeleteRpc";
import { withFamilyOperationContext } from "../src/data/supabase/operationContext";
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
    "fc295000-0000-4000-8000-" + n.toString(16).padStart(12, "0"),
  identity = { user_id: id(1), session_id: id(2) };
const query = () => ({ trip_id: id(3), expense_id: id(4) });
beforeEach(() => {
  s.source = "https://fixture.invalid";
  s.rpc.mockReset().mockResolvedValue({ data: { ok: true }, error: null });
  s.auth.mockReset().mockResolvedValue(identity);
  s.client = { rpc: s.rpc };
});
it("maps only the v2 read with owned selectors", async () => {
  const q = query(),
    p = createExpensePlanningDeleteContextRpc(identity)(q);
  q.expense_id = id(9);
  expect(await p).toEqual({ ok: true });
  expect(s.rpc.mock.calls).toEqual([
    [
      "get_family_expense_fx_delete_context_v2",
      { p_trip_id: id(3), p_expense_id: id(4) },
    ],
  ]);
});
it.each([
  null,
  {},
  { ...query(), actor: id(9) },
  { ...query(), expense_id: "bad" },
  { ...query(), trip_id: null },
])("refuses malformed selectors before Auth or RPC %#", async (q) => {
  await expect(
    createExpensePlanningDeleteContextRpc()(q as any),
  ).rejects.toThrow();
  expect(s.auth).not.toHaveBeenCalled();
  expect(s.rpc).not.toHaveBeenCalled();
});
it("refuses another signed user or sign-in", async () => {
  s.auth.mockResolvedValue({ ...identity, session_id: id(9) });
  await expect(
    createExpensePlanningDeleteContextRpc(identity)(query()),
  ).rejects.toThrow();
  expect(s.rpc).not.toHaveBeenCalled();
});
for (const fail of [false, true])
  it.each(["source", "client", "session", "lifetime"])(
    `fences %s after ${fail ? "failed" : "successful"} I/O`,
    async (kind) => {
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
      const p = withFamilyOperationContext(
        {
          assertCurrent() {
            if (!alive) throw Error("Disposed");
          },
        },
        () => createExpensePlanningDeleteContextRpc(identity)(query()),
      );
      await vi.waitFor(() => expect(s.rpc).toHaveBeenCalled());
      if (kind === "source") s.source = "https://other.invalid";
      else if (kind === "client") s.client = { rpc: vi.fn() };
      else if (kind === "session")
        s.auth.mockResolvedValue({ ...identity, session_id: id(9) });
      else alive = false;
      if (fail) reject(Error("Lost read"));
      else resolve({ data: { ok: true }, error: null });
      await expect(p).rejects.toThrow();
      expect(s.rpc).toHaveBeenCalledTimes(1);
    },
  );
it("propagates a current read error without fallback", async () => {
  const error = Error("Denied");
  s.rpc.mockResolvedValue({ data: null, error });
  await expect(createExpensePlanningDeleteContextRpc()(query())).rejects.toBe(
    error,
  );
  expect(s.rpc).toHaveBeenCalledTimes(1);
});
