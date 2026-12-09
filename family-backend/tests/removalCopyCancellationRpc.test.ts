import { parseRemovalCopyCommand } from "../src/lib/costs/removalCopy";
import { beforeEach, expect, it, vi } from "vitest";
import wire from "./removalCopySqlFixture.json";
import {
  createRemovalCopyCancellationRpc as create,
  removalCopyCancellationPort,
} from "../src/data/supabase/removalCopyCancellationRpc";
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
const p = parseRemovalCopyCommand(wire.records.original.command),
  other = "fc301000-0000-4000-8000-000000000001",
  identity = { user_id: p.scope.user_id, session_id: p.scope.session_id };
beforeEach(() => {
  s.source = "https://fixture.invalid";
  s.auth.mockReset().mockResolvedValue(identity);
  s.rpc.mockReset().mockResolvedValue({ data: { ok: true }, error: null });
  s.client = { rpc: s.rpc };
});
it("uses only the explicit recovery route and boolean", async () => {
  const c = removalCopyCancellationPort(create(identity));
  await c.outcome(p, false);
  await c.outcome(p, true);
  expect(s.rpc.mock.calls).toEqual([
    [
      "get_family_trip_removal_copy_outcome_v3",
      { p_command: p, p_cancel: false },
    ],
    [
      "get_family_trip_removal_copy_outcome_v3",
      { p_command: p, p_cancel: true },
    ],
  ]);
});
it.each([undefined, null, "true", 1])(
  "refuses nonboolean %s before Auth",
  async (v) => {
    await expect((create() as any)(p, v)).rejects.toThrow();
    expect(s.auth).not.toHaveBeenCalled();
    expect(s.rpc).not.toHaveBeenCalled();
  },
);
it("refuses invalid command before Auth", async () => {
  await expect((create() as any)({ ...p, title: "" }, false)).rejects.toThrow();
  expect(s.auth).not.toHaveBeenCalled();
});
it("allows same-account successor recovery but refuses other account", async () => {
  s.auth.mockResolvedValue({ ...identity, session_id: other });
  await create()(p, true);
  expect(s.rpc).toHaveBeenCalledOnce();
  s.rpc.mockClear();
  s.auth.mockResolvedValue({ ...identity, user_id: other });
  await expect(create()(p, false)).rejects.toThrow();
  expect(s.rpc).not.toHaveBeenCalled();
});
it.each(["source", "client", "user", "session", "host"])(
  "fences %s drift after success and failure",
  async (kind) => {
    for (const fail of [false, true]) {
      s.source = "https://fixture.invalid";
      s.auth.mockResolvedValue(identity);
      let current = true;
      s.client = { rpc: s.rpc };
      s.rpc.mockImplementation(async () => {
        if (kind === "source") s.source = "https://other.invalid";
        if (kind === "client") s.client = { rpc: s.rpc };
        if (kind === "user")
          s.auth.mockResolvedValue({ ...identity, user_id: other });
        if (kind === "session")
          s.auth.mockResolvedValue({ ...identity, session_id: other });
        if (kind === "host") current = false;
        if (fail) throw Error("lost");
        return { data: { ok: true }, error: null };
      });
      await expect(
        withFamilyOperationContext(
          {
            assertCurrent() {
              if (!current) throw Error("disposed");
            },
          },
          () => create()(p, false),
        ),
      ).rejects.toThrow();
    }
  },
);
it("never retries a failed cancellation", async () => {
  s.rpc.mockRejectedValue(Error("lost"));
  await expect(create()(p, true)).rejects.toThrow();
  expect(s.rpc).toHaveBeenCalledOnce();
});
