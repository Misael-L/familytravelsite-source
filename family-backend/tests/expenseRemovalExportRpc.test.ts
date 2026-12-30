import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, expect, it, vi } from "vitest";
import { createExpenseRemovalExportTransport, createTripMetadataExportTransport, checkedTripMetadataExportJob } from "../src/data/supabase/expenseRemovalExportRpc";
import { withFamilyOperationContext } from "../src/data/supabase/operationContext";
const s = vi.hoisted(() => ({
  source: "https://fixture.invalid",
  client: null as any,
  auth: vi.fn(),
  rpc: vi.fn(),
  invoke: vi.fn(),
}));
vi.mock("../src/data/supabase/client", () => ({
  getSupabaseBrowserClient: () => s.client,
}));
vi.mock("../src/data/supabase/env", () => ({ getSupabaseUrl: () => s.source }));
vi.mock("../src/data/supabase/stayRpc", () => ({
  stayAuthIdentity: () => s.auth(),
}));
const d = JSON.parse(
  readFileSync(
    resolve(import.meta.dirname, "expenseRemovalExportSqlFixture.json"),
    "utf8",
  ),
).records.owner_export;
const family = d.family_id,
  person = d.requester_person_id,
  user = d.requester_user_id,
  id = "fe297000-0000-4000-8000-000000000011",
  session = "fe297000-0000-4000-8000-000000000012",
  other = "fe297000-0000-4000-8000-000000000013";
const identity = { user_id: user, session_id: session };
const job = () => ({
  id,
  status: "completed" as const,
  schemaVersion: 14,
  requestedByPersonId: person,
  byteSize: 500,
  sha256: "a".repeat(64),
  rowCounts: d.row_counts,
  errorCode: null,
  attemptCount: 1,
  expiresAt: "2099-01-01T00:00:00Z",
  createdAt: "2026-12-08T00:00:00Z",
  completedAt: "2026-12-08T00:00:01Z",
});
const queued = () => ({
  id,
  family_id: family,
  schema_version: 14,
  status: "queued",
  can_manage: true,
  created_at: "2026-12-08T00:00:00Z",
  expires_at: "2099-01-01T00:00:00Z",
});
const filename = `family-export-${family}-${id}.json`;
const manifest = () => ({
  signed_url: `https://fixture.invalid/storage/v1/object/sign/family-exports/${family}/${id}/attempt-1.json?token=signed-token`,
  filename,
  expires_in: 120,
  sha256: "a".repeat(64),
  byte_size: 500,
});
const authorization = () => ({
  family_id: family,
  job_id: id,
  schema_version: 14,
  filename,
  sha256: "a".repeat(64),
  byte_size: 500,
  expires_at: "2099-01-01T00:00:00Z",
});
beforeEach(() => {
  s.source = "https://fixture.invalid";
  s.auth.mockReset().mockResolvedValue(identity);
  s.rpc
    .mockReset()
    .mockImplementation(async (name) => ({
      data:
        name === "request_family_expense_removal_export_v2"
          ? queued()
          : authorization(),
      error: null,
    }));
  s.invoke.mockReset().mockResolvedValue({ data: manifest(), error: null });
  s.client = { rpc: s.rpc, functions: { invoke: s.invoke } };
});
it("requests exactly format14 and does not select a predecessor API", async () => {
  expect(
    await createExpenseRemovalExportTransport(identity).request(family),
  ).toMatchObject({ id, schemaVersion: 14, status: "queued" });
  expect(s.rpc).toHaveBeenCalledTimes(1);
  expect(s.rpc).toHaveBeenCalledWith(
    "request_family_expense_removal_export_v2",
    { p_family_id: family },
  );
});
it("signs once, reads under the captured owner and reauthorizes before return", async () => {
  const read = vi.fn(async (artifact, owner) => {
    expect(s.rpc).not.toHaveBeenCalled();
    expect(owner.user_id).toBe(user);
    expect(owner.source).toBe(s.source);
    owner.assertCurrent();
    return "exact bytes";
  });
  expect(
    await createExpenseRemovalExportTransport().readArtifact(
      family,
      job(),
      read,
    ),
  ).toEqual({ value: "exact bytes", filename });
  expect(s.invoke).toHaveBeenCalledWith("get-family-export-download", {
    body: { family_id: family, job_id: id },
  });
  expect(s.invoke).toHaveBeenCalledTimes(1);
  expect(s.rpc).toHaveBeenCalledWith("authorize_family_export_download", {
    p_family_id: family,
    p_job_id: id,
  });
  expect(s.rpc).toHaveBeenCalledTimes(1);
});
it.each(["unavailable", "lost reply"])(
  "does not retry a %s request",
  async (kind) => {
    if (kind === "unavailable")
      s.rpc.mockResolvedValue({ data: null, error: { code: "0A000" } });
    else s.rpc.mockRejectedValue(Error("reply lost"));
    await expect(
      createExpenseRemovalExportTransport().request(family),
    ).rejects.toBeDefined();
    expect(s.rpc).toHaveBeenCalledTimes(1);
  },
);
it("refuses malformed Family before Auth or RPC", async () => {
  await expect(async () =>
    createExpenseRemovalExportTransport().request("../x"),
  ).rejects.toThrow();
  expect(s.auth).not.toHaveBeenCalled();
  expect(s.rpc).not.toHaveBeenCalled();
});
it.each(["user_id", "session_id"])(
  "fences changed %s after request",
  async (key) => {
    s.rpc.mockImplementation(async () => {
      s.auth.mockResolvedValue({ ...identity, [key]: other });
      return { data: queued(), error: null };
    });
    await expect(
      createExpenseRemovalExportTransport().request(family),
    ).rejects.toThrow();
  },
);
it.each(["source", "client", "host"])(
  "fences changed %s before reading private bytes",
  async (kind) => {
    let active = true;
    const read = vi.fn();
    const port = withFamilyOperationContext(
      {
        assertCurrent() {
          if (!active) throw Error("disposed");
        },
      },
      () => createExpenseRemovalExportTransport(),
    );
    s.invoke.mockImplementation(async () => {
      if (kind === "source") s.source = "https://changed.invalid";
      else if (kind === "client") s.client = {};
      else active = false;
      return { data: manifest(), error: null };
    });
    await expect(port.readArtifact(family, job(), read)).rejects.toThrow();
    expect(read).not.toHaveBeenCalled();
  },
);
it("refuses a different captured sign-in", async () => {
  await expect(
    createExpenseRemovalExportTransport({
      ...identity,
      session_id: other,
    }).request(family),
  ).rejects.toThrow();
  expect(s.rpc).not.toHaveBeenCalled();
});
it("discards bytes after sign-in changes during read", async () => {
  await expect(
    createExpenseRemovalExportTransport().readArtifact(
      family,
      job(),
      async () => {
        s.auth.mockResolvedValue({ ...identity, session_id: other });
        return "bytes";
      },
    ),
  ).rejects.toThrow();
  expect(s.rpc).not.toHaveBeenCalled();
});
it("reauthorization denial never returns a read artifact", async () => {
  s.rpc.mockResolvedValue({ data: null, error: { code: "42501" } });
  const read = vi.fn(async () => "bytes");
  await expect(
    createExpenseRemovalExportTransport().readArtifact(family, job(), read),
  ).rejects.toBeDefined();
  expect(read).toHaveBeenCalledTimes(1);
  expect(s.rpc).toHaveBeenCalledTimes(1);
});
it("a failed read is not retried, signed again or reauthorized", async () => {
  const read = vi.fn(async () => {
    throw Error("bad hash");
  });
  await expect(
    createExpenseRemovalExportTransport().readArtifact(family, job(), read),
  ).rejects.toThrow();
  expect(read).toHaveBeenCalledTimes(1);
  expect(s.invoke).toHaveBeenCalledTimes(1);
  expect(s.rpc).not.toHaveBeenCalled();
});
const changes: Array<[string, (m: any) => void]> = [
  [
    "foreign origin",
    (m) =>
      (m.signed_url = m.signed_url.replace("fixture.invalid", "other.invalid")),
  ],
  [
    "downgrade",
    (m) => (m.signed_url = m.signed_url.replace("https:", "http:")),
  ],
  [
    "credentials",
    (m) =>
      (m.signed_url = m.signed_url.replace("https://", "https://user:pass@")),
  ],
  ["fragment", (m) => (m.signed_url += "#x")],
  [
    "foreign Family",
    (m) => (m.signed_url = m.signed_url.replace(family, other)),
  ],
  ["foreign job", (m) => (m.signed_url = m.signed_url.replace(id, other))],
  [
    "different attempt",
    (m) => (m.signed_url = m.signed_url.replace("attempt-1", "attempt-2")),
  ],
  ["no token", (m) => (m.signed_url = m.signed_url.split("?")[0])],
  ["duplicate token", (m) => (m.signed_url += "&token=other")],
  ["extra parameter", (m) => (m.signed_url += "&extra=1")],
  ["filename", (m) => (m.filename = "../private.json")],
  ["hash", (m) => (m.sha256 = "b".repeat(64))],
  ["size", (m) => m.byte_size++],
  ["excess TTL", (m) => (m.expires_in = 121)],
  ["fractional TTL", (m) => (m.expires_in = 1.5)],
  ["zero TTL", (m) => (m.expires_in = 0)],
  ["unknown field", (m) => (m.storage_path = "private")],
];
it.each(changes)(
  "refuses %s signer metadata before consuming",
  async (_, change) => {
    const m = manifest();
    change(m);
    s.invoke.mockResolvedValue({ data: m, error: null });
    const read = vi.fn();
    await expect(
      createExpenseRemovalExportTransport().readArtifact(family, job(), read),
    ).rejects.toThrow();
    expect(read).not.toHaveBeenCalled();
    expect(s.rpc).not.toHaveBeenCalled();
  },
);
it.each([
  ["status", (j: any) => (j.status = "queued")],
  ["format", (j: any) => (j.schemaVersion = 13)],
  ["Person", (j: any) => (j.requestedByPersonId = null)],
  ["hash", (j: any) => (j.sha256 = null)],
  ["size", (j: any) => (j.byteSize = 8388609)],
  ["attempt", (j: any) => (j.attemptCount = 6)],
  ["counts", (j: any) => (j.rowCounts = { x: -1 })],
] as const)("refuses invalid %s job before Auth/signing", async (_, change) => {
  const j = job();
  change(j);
  await expect(async () =>
    createExpenseRemovalExportTransport().readArtifact(family, j, vi.fn()),
  ).rejects.toThrow();
  expect(s.auth).not.toHaveBeenCalled();
  expect(s.invoke).not.toHaveBeenCalled();
});
it.each(["family_id", "job_id", "sha256", "byte_size", "schema_version"])(
  "refuses reauthorization drift in %s",
  async (key) => {
    const a: any = authorization();
    a[key] = typeof a[key] === "number" ? a[key] + 1 : other;
    s.rpc.mockResolvedValue({ data: a, error: null });
    await expect(
      createExpenseRemovalExportTransport().readArtifact(
        family,
        job(),
        async () => "bytes",
      ),
    ).rejects.toThrow();
  },
);

it("requests fixed20 once and never falls back to a predecessor", async () => {
  s.rpc.mockResolvedValueOnce({data:{...queued(),schema_version:20},error:null});
  const result = await createTripMetadataExportTransport(identity).request(family);
  expect(result.schemaVersion).toBe(20);
  expect(s.rpc).toHaveBeenCalledExactlyOnceWith("request_family_trip_metadata_export_v1",{p_family_id:family});
});
it("keeps20 read descriptors bound to the selected dialect", () => {
  expect(checkedTripMetadataExportJob({...job(),schemaVersion:20}).schemaVersion).toBe(20);
  expect(()=>checkedTripMetadataExportJob(job())).toThrow();
});
it("does not retry20 after an uncertain request", async () => {
  s.rpc.mockRejectedValueOnce(Error("lost20"));
  await expect(createTripMetadataExportTransport().request(family)).rejects.toThrow("lost20");
  expect(s.rpc).toHaveBeenCalledTimes(1);
});
