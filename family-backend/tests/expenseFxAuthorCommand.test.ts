import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import changes from "./expenseFxCommandSqlFixture.json";
import removals from "./expenseFxDeleteSqlFixture.json";
import {
  createExpenseFxAuthorReader,
  createExpenseFxAuthorHistoryReader,
  parseExpenseFxAuthorHistoryQuery,
  parseExpenseFxAuthorHistory,
  parseExpenseFxAuthorCommand,
  parseExpenseFxAuthorQuery,
} from "../src/lib/costs/expenseFxAuthorCommand";
const supplied = process.env.FAMILY_FX_AUTHOR_SQL_FIXTURE
  ? JSON.parse(readFileSync(process.env.FAMILY_FX_AUTHOR_SQL_FIXTURE, "utf8"))
  : null;
const id = "fc270000-0000-4000-8000-000000000099";
function example(deletion = false): any {
  if (supplied)
    return structuredClone(supplied[deletion ? "deletion" : "change"]);
  const command = structuredClone(
    (deletion ? removals : changes).records.proposal_command,
  ) as any;
  return {
    format: "family.expense-fx-author-command.v1",
    current_scope: { ...command.scope, session_id: id },
    proposal_id: command.expense_id === id ? command.operation_id : id,
    command_sha256: "a".repeat(64),
    command,
  };
}
it.each([false, true])(
  "accepts a genuine immutable author command in a successor session (%s)",
  (deletion) => {
    const d = example(deletion);
    const p = parseExpenseFxAuthorCommand(d);
    expect(p.command).toEqual(d.command);
    expect(p.current_scope).toEqual(d.current_scope);
    expect(Object.isFrozen(p.command.scope)).toBe(true);
  },
);
it.each([
  "extra",
  "format",
  "hash",
  "actor",
  "family",
  "trip",
  "person",
  "publication",
  "operation",
  "oversized",
])("rejects malformed or misbound author data: %s", (kind) => {
  const d = example();
  if (kind === "extra") d.extra = true;
  if (kind === "format") d.format = "unknown";
  if (kind === "hash") d.command_sha256 = "A".repeat(64);
  if (["actor", "family", "trip", "person"].includes(kind))
    d.current_scope[
      {
        actor: "user_id",
        family: "family_id",
        trip: "trip_id",
        person: "person_id",
      }[kind]!
    ] = id;
  if (kind === "publication") d.command.publication = "direct";
  if (kind === "operation") d.proposal_id = d.command.operation_id;
  if (kind === "oversized") d.padding = "x".repeat(266241);
  expect(() => parseExpenseFxAuthorCommand(d)).toThrow();
});
it.each([
  { trip_id: id, proposal_id: id, scope: {} },
  { trip_id: id },
  { trip_id: "bad", proposal_id: id },
])("refuses query overrides and malformed UUIDs before I/O", (q) =>
  expect(() => parseExpenseFxAuthorQuery(q)).toThrow(),
);
function harness() {
  const d = example(),
    state = {
      scope: d.current_scope,
      source: "http://127.0.0.1:58071",
      live: true,
      surface: "web" as "web" | "native",
    };
  const port = vi.fn(async () => d);
  const owner = {
    assertCurrent: () => {
      if (!state.live) throw Error("ended");
    },
    scope: () => state.scope,
    source: () => state.source,
    get surface() {
      return state.surface;
    },
  };
  return {
    d,
    state,
    port,
    reader: createExpenseFxAuthorReader(port, owner),
    q: { trip_id: d.current_scope.trip_id, proposal_id: d.proposal_id },
  };
}
it("reads only the observed proposal/digest and exposes no dispatch method", async () => {
  const h = harness();
  expect((await h.reader(h.q, h.d.command_sha256)).command).toEqual(
    h.d.command,
  );
  expect(h.port).toHaveBeenCalledExactlyOnceWith(h.q);
  expect(typeof h.reader).toBe("function");
});
it.each(["digest", "proposal", "session", "source", "surface", "ended"])(
  "refuses a stale response or context: %s",
  async (kind) => {
    const h = harness();
    h.port.mockImplementation(async () => {
      const d = structuredClone(h.d);
      if (kind === "digest") d.command_sha256 = "b".repeat(64);
      if (kind === "proposal") d.proposal_id = d.command.operation_id;
      if (kind === "session")
        h.state.scope = {
          ...h.state.scope,
          session_id: d.command.scope.session_id,
        };
      if (kind === "source") h.state.source = "http://127.0.0.1:58072";
      if (kind === "surface") h.state.surface = "native";
      if (kind === "ended") h.state.live = false;
      return d;
    });
    await expect(h.reader(h.q, h.d.command_sha256)).rejects.toThrow();
  },
);

function history(): any {
  const d = example();
  return supplied?.history
    ? structuredClone(supplied.history)
    : {
        format: "family.expense-fx-author-history.v1",
        current_scope: d.current_scope,
        items: [
          {
            proposal_id: d.proposal_id,
            expense_id: d.command.expense_id,
            action: d.command.action,
            command_sha256: d.command_sha256,
            recorded_at: "2026-12-07T12:00:00.000001Z",
            resolution: null,
          },
        ],
        has_more: false,
        next_cursor: null,
      };
}
it("accepts a real author history page without inventing status rows", () => {
  const p = parseExpenseFxAuthorHistory(history());
  expect(p.items.length).toBeGreaterThan(0);
  expect(Object.isFrozen(p.items)).toBe(true);
});
it.each([0, 101, 1.5])(
  "refuses invalid history page limits before I/O: %s",
  (limit) =>
    expect(() =>
      parseExpenseFxAuthorHistoryQuery({
        trip_id: example().current_scope.trip_id,
        limit,
        before: null,
      }),
    ).toThrow(),
);
it.each(["duplicate", "cursor", "resolution", "time", "extra"])(
  "refuses incomplete or misordered history: %s",
  (kind) => {
    const p = history();
    if (kind === "duplicate") p.items.push(p.items[0]);
    if (kind === "cursor") p.has_more = !p.has_more;
    if (kind === "resolution") p.items[0].resolution = "other";
    if (kind === "time") p.items[0].recorded_at = "2026-02-30T12:00:00.000001Z";
    if (kind === "extra") p.command = {};
    expect(() => parseExpenseFxAuthorHistory(p)).toThrow();
  },
);
it("binds a history page to its current owner and cursor", async () => {
  const h = harness(),
    page = history();
  const reader = createExpenseFxAuthorHistoryReader(async () => page, {
    scope: () => page.current_scope,
    source: () => h.state.source,
    surface: "web",
    assertCurrent() {},
  });
  const query = {
    trip_id: page.current_scope.trip_id,
    limit: 100,
    before: null,
  };
  expect(await reader(query)).toEqual(page);
  await expect(
    reader({
      ...query,
      before: {
        recorded_at: page.items[0].recorded_at,
        proposal_id: page.items[0].proposal_id,
      },
    }),
  ).rejects.toThrow();
});
