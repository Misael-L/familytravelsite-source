import { readFileSync } from "node:fs";
import { beforeEach, expect, it, vi } from "vitest";
import fixture from "./expenseFxCopySqlFixture.json";
import { parseTripFxCopyOutcome } from "../src/lib/costs/expenseFxCopy";
import {
  createTripFxCopyClient,
  parseTripFxCopyOriginal,
  type TripFxCopyOwner,
  type TripFxCopyOriginal,
} from "../src/lib/costs/tripFxCopyClient";
import {
  expenseFxCopyPort,
  type ExpenseFxRpc,
} from "../src/data/supabase/expenseFxRpc";
const records = process.env.FAMILY_COPY_RETRY_SQL_FIXTURE
  ? JSON.parse(readFileSync(process.env.FAMILY_COPY_RETRY_SQL_FIXTURE, "utf8"))
      .records
  : fixture.records;
const actual = parseTripFxCopyOutcome(records.copy_outcome),
  next = "fc272000-0000-4000-8000-000000000099",
  source = "http://127.0.0.1:58071";
let original: TripFxCopyOriginal,
  scope: TripFxCopyOriginal["command"]["scope"],
  owner: TripFxCopyOwner,
  enabled: boolean,
  active: boolean,
  server: string;
const copy = vi.fn(),
  outcome = vi.fn();
const client = () => createTripFxCopyClient({ copy, outcome }, owner);
const reply = () => ({
  ...structuredClone(actual),
  scope: structuredClone(scope),
});
beforeEach(() => {
  copy.mockReset();
  outcome.mockReset();
  enabled = true;
  active = true;
  server = source;
  scope = structuredClone(actual.scope);
  original = parseTripFxCopyOriginal(
    records.original ?? {
      format: "family.trip-fx-copy-intent.v1",
      source_url: source,
      command: {
        operation_id: actual.operation_id,
        scope: actual.scope,
        title: "Exact copy",
      },
    },
  );
  owner = {
    source: () => server,
    scope: () => scope,
    canDispatch: () => enabled,
    surface: "web",
    assertCurrent: () => {
      if (!active) throw Error("retired owner");
    },
  };
  copy.mockImplementation(async () => structuredClone(actual.receipt));
  outcome.mockImplementation(async () => reply());
});
it("submits the exact original once and accepts only its complete checked outcome", async () => {
  const result = await client().submit(original);
  expect(result).toEqual(reply());
  expect(copy).toHaveBeenCalledExactlyOnceWith(original.command, scope);
  expect(outcome).toHaveBeenCalledExactlyOnceWith(
    original.command.operation_id,
    scope,
  );
  expect(Object.isFrozen(result.origins)).toBe(true);
});
it("retains one frozen operation/source/title across an explicitly requested retry after a lost reply", async () => {
  const c = client();
  copy.mockRejectedValueOnce(Error("lost reply"));
  await expect(c.submit(original)).rejects.toThrow("lost reply");
  expect(outcome).not.toHaveBeenCalled();
  await expect(c.retry(original)).resolves.toEqual(reply());
  expect(copy).toHaveBeenCalledTimes(2);
  expect(copy.mock.calls[0][0]).toEqual(copy.mock.calls[1][0]);
  expect(copy.mock.calls[1][0].operation_id).toBe(
    original.command.operation_id,
  );
});
it("a refusal during inspection never causes an automatic copy", async () => {
  outcome.mockRejectedValue({ code: "42501" });
  await expect(client().inspect(original)).rejects.toMatchObject({
    code: "42501",
  });
  expect(copy).not.toHaveBeenCalled();
  expect(outcome).toHaveBeenCalledTimes(1);
});
it("permits an explicit successor retry without rewriting the saved original sign-in", async () => {
  const old = original.command.scope.session_id;
  scope = { ...scope, session_id: next };
  await expect(client().submit(original)).rejects.toThrow();
  expect(copy).not.toHaveBeenCalled();
  const result = await client().retry(original);
  expect(result.scope.session_id).toBe(next);
  expect(copy.mock.calls[0][0].scope.session_id).toBe(old);
  expect(original.command.scope.session_id).toBe(old);
  expect(copy.mock.calls[0][1]).toEqual(scope);
  expect(outcome.mock.calls[0][1]).toEqual(scope);
  expect(Object.isFrozen(copy.mock.calls[0][1])).toBe(true);
});
it("keeps inspection available when new dispatch is disabled", async () => {
  enabled = false;
  scope = { ...scope, session_id: next };
  await expect(client().inspect(original)).resolves.toEqual(reply());
  expect(copy).not.toHaveBeenCalled();
});
it.each(["submit", "retry"] as const)(
  "closed admission prevents %s before the port",
  async (action) => {
    enabled = false;
    await expect(client()[action](original)).rejects.toThrow();
    expect(copy).not.toHaveBeenCalled();
    expect(outcome).not.toHaveBeenCalled();
  },
);
it.each(["submit", "retry"] as const)(
  "native controls cannot %s",
  async (action) => {
    owner.surface = "native";
    await expect(client()[action](original)).rejects.toThrow();
    expect(copy).not.toHaveBeenCalled();
  },
);
it.each(["user_id", "person_id", "family_id", "trip_id"] as const)(
  "cannot cross %s when retrying",
  async (key) => {
    scope = { ...scope, [key]: next };
    await expect(client().retry(original)).rejects.toThrow();
    expect(copy).not.toHaveBeenCalled();
  },
);
it.each([
  "source",
  "retired",
  "scope",
  "session",
  "surface",
  "disabled",
] as const)("suppresses a late copy reply after %s changes", async (kind) => {
  copy.mockImplementation(async () => {
    if (kind === "source") server = "https://other.invalid";
    if (kind === "retired") active = false;
    if (kind === "scope") scope = { ...scope, family_id: next };
    if (kind === "session") scope = { ...scope, session_id: next };
    if (kind === "surface") owner.surface = "native";
    if (kind === "disabled") enabled = false;
    return actual.receipt;
  });
  await expect(client().retry(original)).rejects.toThrow();
  expect(copy).toHaveBeenCalledTimes(1);
  expect(outcome).not.toHaveBeenCalled();
});
it.each(["scope", "session", "retired"] as const)(
  "rejects late outcome data after %s changes",
  async (kind) => {
    outcome.mockImplementation(async () => {
      const result = reply();
      if (kind === "scope") scope = { ...scope, person_id: next };
      if (kind === "session") scope = { ...scope, session_id: next };
      if (kind === "retired") active = false;
      return result;
    });
    await expect(client().inspect(original)).rejects.toThrow();
    expect(copy).not.toHaveBeenCalled();
  },
);
it.each(["42501", "PGRST202", "PT409", "0A000"])(
  "never falls back or replaces the operation after %s",
  async (code) => {
    copy.mockRejectedValue({ code });
    await expect(client().retry(original)).rejects.toMatchObject({ code });
    expect(copy).toHaveBeenCalledTimes(1);
    expect(outcome).not.toHaveBeenCalled();
  },
);
it.each(["operation", "sourceTrip", "session", "origins", "receipt"] as const)(
  "refuses a mismatched %s outcome",
  async (kind) => {
    outcome.mockImplementation(async () => {
      const result = reply();
      if (kind === "operation") result.operation_id = next;
      if (kind === "sourceTrip") result.source_trip_id = next;
      if (kind === "session") result.scope.session_id = next;
      if (kind === "origins") result.origins = [];
      if (kind === "receipt") result.receipt.reminder_days++;
      return result;
    });
    await expect(client().retry(original)).rejects.toThrow();
    expect(copy).toHaveBeenCalledTimes(1);
    expect(outcome).toHaveBeenCalledTimes(1);
  },
);
it("rejects a partial or predecessor receipt without a follow-up outcome or repeat send", async () => {
  copy.mockResolvedValue({
    trip_id: actual.receipt.trip_id,
    proposal_id: actual.receipt.proposal_id,
  });
  await expect(client().retry(original)).rejects.toThrow();
  expect(copy).toHaveBeenCalledTimes(1);
  expect(outcome).not.toHaveBeenCalled();
});
it.each(["title", "source", "operation", "extra"] as const)(
  "rejects an invalid %s original before owner observation or transport",
  async (kind) => {
    const p = structuredClone(original) as any;
    if (kind === "title") p.command.title = " ";
    if (kind === "source") p.source_url = "https://u:p@other.invalid";
    if (kind === "operation") p.command.operation_id = "bad";
    if (kind === "extra") p.command.extra = true;
    const read = vi.spyOn(owner, "scope");
    await expect(client().retry(p)).rejects.toThrow();
    expect(read).not.toHaveBeenCalled();
    expect(copy).not.toHaveBeenCalled();
  },
);
it("captures the command before asynchronous work and never mutates the caller original", async () => {
  const p = structuredClone(original);
  copy.mockImplementation(async () => {
    p.command.operation_id = next;
    p.command.title = "replacement";
    return actual.receipt;
  });
  await expect(client().retry(p)).resolves.toEqual(reply());
  expect(outcome).toHaveBeenCalledWith(original.command.operation_id, scope);
  expect(copy.mock.calls[0][0]).toEqual(original.command);
});
it("passes the exact versioned copy/outcome arguments to the qualified RPC adapter", async () => {
  const call = vi
    .fn<ExpenseFxRpc>()
    .mockImplementation(async (name) =>
      name === "copy_family_trip_with_fx_v2" ? actual.receipt : reply(),
    );
  const c = createTripFxCopyClient(expenseFxCopyPort(call), owner);
  await c.retry(original);
  expect(call.mock.calls).toEqual([
    [
      "copy_family_trip_with_fx_v2",
      {
        p_operation_id: original.command.operation_id,
        p_source_trip_id: original.command.scope.trip_id,
        p_title: original.command.title,
        p_scope: scope,
      },
    ],
    [
      "get_family_trip_fx_copy_outcome_v2",
      {
        p_operation_id: original.command.operation_id,
        p_source_trip_id: scope.trip_id,
        p_scope: scope,
      },
    ],
  ]);
});
