import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, expect, it, vi } from "vitest";
import { createRemovalCopyContextRpc } from "../src/data/supabase/removalCopyContextRpc";
import { withFamilyOperationContext } from "../src/data/supabase/operationContext";
const s = vi.hoisted(() => ({
  source: "https://synthetic.example.test",
  client: null as any,
  identity: null as any,
  auth: vi.fn(),
  rpc: vi.fn(),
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
    process.env.FAMILY_REMOVAL_COPY_CONTEXT_SQL_FIXTURE ||
      resolve(import.meta.dirname, "removalCopyContextSqlFixture.json"),
    "utf8",
  ),
);
const c = f.records.initial,
  other = "fc298000-0000-4000-8000-000000000025";
beforeEach(() => {
  s.source = "https://synthetic.example.test";
  s.identity = { user_id: c.scope.user_id, session_id: c.scope.session_id };
  s.auth.mockReset().mockImplementation(async () => ({ ...s.identity }));
  s.rpc
    .mockReset()
    .mockResolvedValue({ data: structuredClone(c), error: null });
  s.client = { rpc: s.rpc };
});
it("reads and validates the fixed v2 route without exposing a write dispatcher", async () => {
  const read = createRemovalCopyContextRpc();
  expect(await read(c.scope.trip_id)).toEqual(c);
  expect(s.rpc).toHaveBeenCalledExactlyOnceWith(
    "get_family_trip_planning_copy_context_v2",
    { p_trip_id: c.scope.trip_id },
  );
});
it("rejects an invalid trip before Auth or I/O", async () => {
  await expect(createRemovalCopyContextRpc()("invalid")).rejects.toThrow();
  expect(s.auth).not.toHaveBeenCalled();
  expect(s.rpc).not.toHaveBeenCalled();
});
it("rejects expected identity drift before dispatch", async () => {
  await expect(
    createRemovalCopyContextRpc({
      user_id: other,
      session_id: c.scope.session_id,
    })(c.scope.trip_id),
  ).rejects.toThrow();
  expect(s.rpc).not.toHaveBeenCalled();
});
it.each(["user", "session", "source", "sdk", "host", "rejected"])(
  "fences %s changes across awaited I/O",
  async (kind) => {
    let active = true;
    s.rpc.mockImplementationOnce(async () => {
      if (kind === "user") s.identity.user_id = other;
      if (kind === "session") s.identity.session_id = other;
      if (kind === "source") s.source = "https://changed.example.test";
      if (kind === "sdk") s.client = { ...s.client };
      if (kind === "host") active = false;
      if (kind === "rejected") {
        s.identity.session_id = other;
        throw Error("reply lost");
      }
      return { data: c, error: null };
    });
    await expect(
      withFamilyOperationContext(
        {
          assertCurrent() {
            if (!active) throw Error("disposed");
          },
        },
        () => createRemovalCopyContextRpc()(c.scope.trip_id),
      ),
    ).rejects.toThrow();
    expect(s.rpc).toHaveBeenCalledTimes(1);
  },
);
it.each(["v1", "admitted", "extra", "wrong-user", "wrong-session"])(
  "refuses %s responses without falling back",
  async (kind) => {
    const raw = structuredClone(c);
    if (kind === "v1") raw.format = "family.trip-planning-copy-context.v1";
    if (kind === "admitted") raw.admission.commands = true;
    if (kind === "extra") raw.observation.private_count = 1;
    if (kind === "wrong-user") {
      raw.scope.user_id = other;
      raw.financial.scope.user_id = other;
    }
    if (kind === "wrong-session") {
      raw.scope.session_id = other;
      raw.financial.scope.session_id = other;
    }
    s.rpc.mockResolvedValueOnce({ data: raw, error: null });
    await expect(
      createRemovalCopyContextRpc()(c.scope.trip_id),
    ).rejects.toThrow();
    expect(s.rpc).toHaveBeenCalledTimes(1);
  },
);
it("preserves server refusal without retry or predecessor fallback", async () => {
  s.rpc.mockResolvedValueOnce({
    data: null,
    error: Error("permission changed"),
  });
  await expect(createRemovalCopyContextRpc()(c.scope.trip_id)).rejects.toThrow(
    "permission changed",
  );
  expect(s.rpc).toHaveBeenCalledTimes(1);
});

it("binds the retained actual fixture to the immutable source migration", () => {
  expect(f.format).toBe("family.removal-copy-context298-fixture.v1");
  expect(f.complete && f.synthetic_only).toBe(true);
  const source = readFileSync(
    resolve(
      import.meta.dirname,
      "../../supabase/migrations/20261208110217_family_removal_copy_observation.sql",
    ),
  );
  expect(createHash("sha256").update(source).digest("hex")).toBe(
    f.source_migration_sha256,
  );
});
