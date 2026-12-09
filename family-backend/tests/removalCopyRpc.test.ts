import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, expect, it, vi } from "vitest";
import {
  createRemovalCopyRpc,
  removalCopyPort,
} from "../src/data/supabase/removalCopyRpc";
import { withFamilyOperationContext } from "../src/data/supabase/operationContext";
const s = vi.hoisted(() => ({
  source: "http://127.0.0.1:58071",
  client: null as any,
  identity: null as any,
  rpc: vi.fn(),
  auth: vi.fn(),
}));
vi.mock("../src/data/supabase/client", () => ({
  getSupabaseBrowserClient: () => s.client,
}));
vi.mock("../src/data/supabase/env", () => ({ getSupabaseUrl: () => s.source }));
vi.mock("../src/data/supabase/stayRpc", () => ({
  stayAuthIdentity: () => s.auth(),
}));
const f = JSON.parse(
    readFileSync(
      process.env.FAMILY_REMOVAL_COPY_CAPTURE_SQL_FIXTURE ||
        resolve(import.meta.dirname, "removalCopySqlFixture.json"),
      "utf8",
    ),
  ),
  p = f.records.original.command,
  id = "fc299000-0000-4000-8000-000000000022";
beforeEach(() => {
  s.source = "http://127.0.0.1:58071";
  s.identity = { user_id: p.scope.user_id, session_id: p.scope.session_id };
  s.auth.mockReset().mockImplementation(async () => ({ ...s.identity }));
  s.rpc.mockReset().mockResolvedValue({ data: f.records.ack, error: null });
  s.client = { rpc: s.rpc };
});
it("uses only the three fixed v2 routes and exact command", async () => {
  const port = removalCopyPort(createRemovalCopyRpc());
  await port.writeContext(p.source_trip_id);
  await port.save(p);
  await port.outcome(p);
  expect(s.rpc.mock.calls).toEqual([
    [
      "get_family_trip_removal_copy_write_context_v2",
      { p_trip_id: p.source_trip_id },
    ],
    ["copy_family_trip_with_removal_history_v2", { p_command: p }],
    ["get_family_trip_removal_copy_outcome_v2", { p_command: p }],
  ]);
});
it("invalid input is refused before Auth or network I/O", async () => {
  await expect(
    createRemovalCopyRpc()("copy_family_trip_with_removal_history_v2", {
      p_command: { ...p, format: "old" },
    } as any),
  ).rejects.toThrow();
  expect(s.auth).not.toHaveBeenCalled();
  expect(s.rpc).not.toHaveBeenCalled();
});
it("successor session may inspect but cannot resend an original", async () => {
  s.identity.session_id = id;
  await expect(
    removalCopyPort(createRemovalCopyRpc()).save(p),
  ).rejects.toThrow();
  expect(s.rpc).not.toHaveBeenCalled();
  await removalCopyPort(createRemovalCopyRpc()).outcome(p);
  expect(s.rpc).toHaveBeenCalledOnce();
});
it.each(["user", "session", "source", "sdk", "host", "failure"])(
  "refuses %s drift across awaited dispatch",
  async (kind) => {
    let active = true;
    s.rpc.mockImplementationOnce(async () => {
      if (kind === "user") s.identity.user_id = id;
      if (kind === "session") s.identity.session_id = id;
      if (kind === "source") s.source = "https://changed.example.test";
      if (kind === "sdk") s.client = { ...s.client };
      if (kind === "host") active = false;
      if (kind === "failure") {
        s.identity.session_id = id;
        throw Error("lost reply");
      }
      return { data: f.records.ack, error: null };
    });
    await expect(
      withFamilyOperationContext(
        {
          assertCurrent() {
            if (!active) throw Error("disposed");
          },
        },
        () => removalCopyPort(createRemovalCopyRpc()).save(p),
      ),
    ).rejects.toThrow();
    expect(s.rpc).toHaveBeenCalledTimes(1);
  },
);
it("does not retry or fall back after the server loses a reply", async () => {
  s.rpc.mockRejectedValueOnce(Error("lost reply"));
  await expect(removalCopyPort(createRemovalCopyRpc()).save(p)).rejects.toThrow(
    "lost reply",
  );
  expect(s.rpc).toHaveBeenCalledTimes(1);
});
