import { beforeEach, expect, it, vi } from "vitest";
import wire from "./expenseBundleSqlFixture.json";
import {
  parseExpenseBundleContext,
  parseExpenseBundleCommand,
} from "../src/lib/costs/expenseBundle";
import {
  createExpenseBundleUploadPreflightClient,
  parseExpenseBundleUploadPreflight,
  parseExpenseBundleUploadQuery,
} from "../src/lib/costs/expenseBundleUploadPreflight";
import type { ExpenseClientOwner } from "../src/lib/costs/expenseCommandClient";
import { parseExpenseScope } from "../src/lib/costs/expenseContract";
const query = () => ({
  trip_id: wire.fixtures.bundle_context.scope.trip_id,
  expense_id: wire.fixtures.bundle_context.expense_id,
  ...wire.fixtures.bundle_context.targets,
  publication: "direct" as const,
});
function response() {
  const c = structuredClone(wire.fixtures.bundle_context);
  return {
    format: "family.expense-bundle-upload-preflight.v1",
    scope: c.scope,
    expense_id: c.expense_id,
    publication: "direct",
    targets: c.targets,
    observation: c.observation,
    authority: { costs: true, files_metadata: true, upload: true },
    admission: { uploads: false, commands: false, native_controls: false },
  };
}
let scope = parseExpenseScope(response().scope),
  source = "http://127.0.0.1:58071",
  live = true,
  surface: "native" | "web" = "native";
const owner: ExpenseClientOwner = {
  source: () => source,
  scope: () => scope,
  assertCurrent: () => {
    if (!live) throw Error("Ended");
  },
  get surface() {
    return surface;
  },
};
const port = vi.fn();
const client = () => createExpenseBundleUploadPreflightClient(port, owner);
beforeEach(() => {
  scope = parseExpenseScope(response().scope);
  source = "http://127.0.0.1:58071";
  live = true;
  surface = "native";
  port.mockReset().mockResolvedValue(response());
});
it("reads a frozen independent preflight without modifying caller data or inventing file observations", async () => {
  const raw = response(),
    parsed = parseExpenseBundleUploadPreflight(raw);
  expect(parsed).toEqual(raw);
  expect(Object.isFrozen(parsed.authority)).toBe(true);
  expect(Object.isFrozen(raw.authority)).toBe(false);
  raw.authority.upload = false;
  expect(parsed.authority.upload).toBe(true);
  expect(parsed).not.toHaveProperty("receipt_files");
  expect(await client().read(query())).toEqual(parsed);
});
it("never interprets upload preflight as a registered-file context or an expense command", () => {
  expect(() => parseExpenseBundleContext(response())).toThrow();
  expect(() => parseExpenseBundleCommand(response())).toThrow();
});
it("requires all explicit bundle admission flags before returning upload admission", async () => {
  await expect(client().require(query())).rejects.toThrow("not admitted");
  expect(port).toHaveBeenCalledOnce();
  port.mockResolvedValue({
    ...response(),
    admission: { uploads: true, commands: true, native_controls: true },
  });
  expect((await client().require(query())).admission.uploads).toBe(true);
});
it.each(["costs", "files_metadata", "upload"] as const)(
  "refuses missing current %s authority despite open flags",
  async (key) => {
    const r = response();
    r.authority[key] = false;
    r.admission = { uploads: true, commands: true, native_controls: true };
    port.mockResolvedValue(r);
    await expect(client().require(query())).rejects.toThrow();
  },
);
it.each(["uploads", "commands", "native_controls"] as const)(
  "refuses a missing %s admission flag",
  async (key) => {
    const r = response();
    r.admission = { uploads: true, commands: true, native_controls: true };
    r.admission[key] = false;
    port.mockResolvedValue(r);
    await expect(client().require(query())).rejects.toThrow();
  },
);
it.each([
  "extra",
  "files",
  "currency",
  "publication",
  "scope",
  "target",
] as const)("rejects malformed query %s before a request", async (kind) => {
  const q = query();
  if (kind === "extra") Object.assign(q, { user_id: scope.user_id });
  if (kind === "files") Object.assign(q, { file_ids: [] });
  if (kind === "currency") q.currency_code = "usd";
  if (kind === "publication") Object.assign(q, { publication: "replace" });
  if (kind === "scope") Object.assign(q, { scope });
  if (kind === "target") q.expense_id = "42";
  expect(() => parseExpenseBundleUploadQuery(q)).toThrow();
  await expect(client().read(q)).rejects.toThrow();
  expect(port).not.toHaveBeenCalled();
});
it.each([
  "format",
  "extra",
  "authority",
  "legacy-admission",
  "files",
  "existing-expense",
  "numeric-observation",
] as const)("refuses malformed response %s", (kind) => {
  const r = response();
  if (kind === "format") r.format = "family.expense-command-context.v1";
  if (kind === "extra") Object.assign(r, { storage_path: "unqualified" });
  if (kind === "authority") Object.assign(r.authority, { upload: 1 });
  if (kind === "legacy-admission")
    Object.assign(r, { admission: { dispatch: true, native_controls: true } });
  if (kind === "files") Object.assign(r, { receipt_files: [] });
  if (kind === "existing-expense")
    Object.assign(r.observation, { expense_revision: "1" });
  if (kind === "numeric-observation")
    Object.assign(r.observation, { trip_revision: "1" });
  expect(() => parseExpenseBundleUploadPreflight(r)).toThrow();
});
it.each([
  "expense_id",
  "publication",
  "currency",
  "reservation",
  "person",
] as const)("refuses unrelated response %s", async (kind) => {
  const r = response();
  if (kind === "expense_id") r.expense_id = crypto.randomUUID();
  if (kind === "publication") r.publication = "propose";
  if (kind === "currency") r.targets.currency_code = "EUR";
  if (kind === "reservation") r.targets.reservation_id = crypto.randomUUID();
  if (kind === "person") r.scope.person_id = crypto.randomUUID();
  port.mockResolvedValue(r);
  await expect(client().read(query())).rejects.toThrow();
});
it.each([
  "source",
  "user_id",
  "person_id",
  "family_id",
  "trip_id",
  "session_id",
  "surface",
  "owner",
] as const)("fences success and error after %s changes", async (kind) => {
  for (const error of [false, true]) {
    scope = parseExpenseScope(response().scope);
    source = "http://127.0.0.1:58071";
    live = true;
    surface = "native";
    const c = client();
    port.mockImplementationOnce(async () => {
      if (kind === "source") source = "https://other.invalid";
      else if (kind === "surface") surface = "web";
      else if (kind === "owner") live = false;
      else scope = { ...scope, [kind]: crypto.randomUUID() };
      if (error) throw Error("Stale error");
      return response();
    });
    await expect(c.read(query())).rejects.not.toThrow("Stale error");
  }
});
it("copies request bytes before any await and preserves a lost response without retry", async () => {
  const q = query(),
    wanted = structuredClone(q),
    c = client(),
    promise = c.read(q);
  q.currency_code = "EUR";
  await promise;
  expect(port).toHaveBeenCalledExactlyOnceWith(wanted);
  const lost = Error("Lost reply");
  port.mockReset().mockRejectedValue(lost);
  await expect(c.read(query())).rejects.toBe(lost);
  expect(port).toHaveBeenCalledOnce();
});
