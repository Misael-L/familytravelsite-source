import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  prepareExpensePlanningDeleteOriginal,
  type ExpensePlanningDeleteOriginal,
} from "../src/lib/costs/expensePlanningDeleteContext";
import {
  createExpensePlanningDeleteCommandClient,
  parseExpensePlanningDeleteCommand,
  parseExpensePlanningDeleteAck,
  parseExpensePlanningDeleteOutcome,
  parseExpensePlanningDeleteProposal,
  parseExpensePlanningDeleteProposals,
  parseExpensePlanningDeleteReview,
  parseExpensePlanningDeleteReviewOriginal,
  prepareExpensePlanningDeleteReviewOriginal,
  parseExpensePlanningDeleteReviewAck,
  type ExpensePlanningDeletePort,
} from "../src/lib/costs/expensePlanningDeleteCommand";
const fixture = JSON.parse(
    readFileSync(
      process.env.FAMILY_EXPENSE_PLANNING_DELETE_COMMAND_SQL_FIXTURE ||
        resolve(
          import.meta.dirname,
          "expensePlanningDeleteCommandSqlFixture.json",
        ),
      "utf8",
    ),
  ),
  r = fixture.records;
const clone = <T>(v: T): T => structuredClone(v);
const id = (n: number) =>
  "fc296000-0000-4000-8000-" + n.toString(16).padStart(12, "0");
const source = "https://fixture.invalid";
const original = (p = r.planned_original) =>
  ({
    format: "family.expense-fx-delete-intent.v2",
    source_url: source,
    command: clone(p),
  }) as ExpensePlanningDeleteOriginal;
const proposal = () =>
  parseExpensePlanningDeleteProposal(r.proposal_detail, {
    trip_id: r.proposal_original.scope.trip_id,
    proposal_id: r.proposal_ack.proposal_id,
  });
const review = () =>
  prepareExpensePlanningDeleteReviewOriginal({
    source_url: source,
    operation_id: r.approve_original.operation_id,
    decision: "approve",
    note: null,
    proposal: proposal(),
  });
function setup(kind = "save") {
  const p = kind === "review" ? review() : original(),
    state = {
      source,
      scope: clone(p.command.scope),
      surface: "web",
      active: true,
    };
  const data: any =
    kind === "review"
      ? r.approve_ack
      : kind === "outcome"
        ? r.committed_outcome
        : kind === "proposal"
          ? r.proposal_detail
          : kind === "proposals"
            ? {
                format: "family.expense-fx-delete-proposals.v2",
                current_scope: r.proposal_detail.current_scope,
                proposals: [r.proposal_detail],
              }
            : r.direct_ack;
  if (kind === "proposal" || kind === "proposals")
    state.scope = clone(r.proposal_detail.current_scope);
  const response = vi.fn(async (): Promise<unknown> => clone(data));
  const port: ExpensePlanningDeletePort = {
    save: response,
    review: response,
    outcome: response,
    proposal: response,
    proposals: response,
  };
  const client = createExpensePlanningDeleteCommandClient(port, {
    source: () => state.source,
    scope: () => state.scope,
    get surface() {
      return state.surface as "web";
    },
    assertCurrent() {
      if (!state.active) throw Error("Disposed");
    },
  });
  const invoke = () =>
    kind === "save"
      ? client.save(p as any)
      : kind === "review"
        ? client.review(p as any)
        : kind === "outcome"
          ? client.outcome(p as any)
          : kind === "proposal"
            ? client.proposal({
                trip_id: state.scope.trip_id,
                proposal_id: r.proposal_ack.proposal_id,
              })
            : client.proposals(state.scope.trip_id);
  return { p, state, port, response, client, invoke, data };
}
describe("planning-aware removal command protocol", () => {
  it("is bound to actual synthetic schema296 service bytes", () => {
    expect(fixture.format).toBe(
      "family.expense-planning-delete-commands296-fixture.v1",
    );
    expect(fixture.complete && fixture.synthetic_only).toBe(true);
    expect(
      createHash("sha256")
        .update(
          readFileSync(
            resolve(
              import.meta.dirname,
              "../../supabase/migrations/20261208074721_family_planning_aware_expense_removal_commands.sql",
            ),
          ),
        )
        .digest("hex"),
    ).toBe(fixture.source_migration_sha256);
  });
  it("accepts exact direct/proposed acknowledgements and wide minor units", () => {
    expect(
      parseExpensePlanningDeleteCommand(r.planned_original).context.money.state!
        .total_minor,
    ).toBe("9007199254740993");
    expect(
      parseExpensePlanningDeleteAck(r.direct_ack, r.planned_original).removed,
    ).toBe(true);
    expect(
      parseExpensePlanningDeleteAck(r.proposal_ack, r.proposal_original).status,
    ).toBe("proposed");
    expect(
      parseExpensePlanningDeleteOutcome(r.committed_outcome, original())
        .acknowledgement,
    ).toEqual(r.direct_ack);
    expect(
      parseExpensePlanningDeleteOutcome(
        r.cancelled_outcome,
        original(r.unknown_original),
      ).status,
    ).toBe("cancelled");
  });
  it("prepares frozen v2 originals without changing their saved observation", () => {
    const input = clone(r.planned_original.context),
      p = prepareExpensePlanningDeleteOriginal({
        source_url: source,
        operation_id: id(1),
        publication: "direct",
        context: input,
      });
    input.planning.desired.person_count = 99;
    expect(Object.isFrozen(p.command.context.planning.desired)).toBe(true);
    expect(p.command.context.planning.desired).toEqual(
      r.planned_original.context.planning.desired,
    );
  });
  it.each([
    ["format", "family.expense-fx-delete-ack.v1"],
    ["operation_id", id(9)],
    ["expense_id", id(9)],
    ["trip_id", id(9)],
    ["status", "proposed"],
    ["removed", false],
    ["proposal_id", id(9)],
    ["trip_revision_after", r.direct_ack.trip_revision_after + 1],
    [
      "collection_revision_after",
      r.planned_original.context.observation.expense_collection_revision,
    ],
    ["collection_revision_after", 9007199254740993],
    ["command_sha256", "bad"],
    ["context_sha256", "A".repeat(64)],
    ["read_current_required", false],
  ])("rejects mismatched direct acknowledgement %s %#", (key, value) => {
    expect(() =>
      parseExpensePlanningDeleteAck(
        { ...r.direct_ack, [key]: value },
        r.planned_original,
      ),
    ).toThrow();
  });
  it("rejects missing and extra acknowledgement fields", () => {
    const a = clone(r.direct_ack);
    delete a.command_sha256;
    expect(() =>
      parseExpensePlanningDeleteAck(a, r.planned_original),
    ).toThrow();
    expect(() =>
      parseExpensePlanningDeleteAck(
        { ...r.direct_ack, actor: id(2) },
        r.planned_original,
      ),
    ).toThrow();
  });
  it("requires proposal responses to keep the unchanged collection witness", () => {
    expect(() =>
      parseExpensePlanningDeleteAck(
        { ...r.proposal_ack, collection_revision_after: "0" },
        r.proposal_original,
      ),
    ).toThrow();
  });
  it("validates redacted proposal business data without constructing an author scope", () => {
    const p = proposal();
    expect(p.context.money).not.toHaveProperty("scope");
    expect(p.context.money).not.toHaveProperty("authority");
    expect(p.context.planning).toEqual(r.proposal_original.context.planning);
    expect(p.current_scope).toEqual(r.approve_original.scope);
  });
  it.each(["scope", "authority", "admission"])(
    "refuses an injected %s in proposal money",
    (key) => {
      const p = clone(r.proposal_detail);
      p.context.money[key] = {};
      expect(() =>
        parseExpensePlanningDeleteProposal(p, {
          trip_id: p.trip_id,
          proposal_id: p.proposal_id,
        }),
      ).toThrow();
    },
  );
  it.each(["planning", "provenance", "receipt", "FX", "subject", "clock"])(
    "refuses corrupt proposal %s",
    (kind) => {
      const p = clone(r.proposal_detail);
      if (kind === "planning") p.context.planning.desired.day_count = 0;
      else if (kind === "provenance")
        p.context.planning_provenance.updated_at =
          "2026-02-30T00:00:00.000000Z";
      else if (kind === "receipt") p.context.receipts[0].expense_id = id(1);
      else if (kind === "FX") p.context.fx_state.expense_id = id(1);
      else if (kind === "subject") p.context.money.state.trip_id = id(1);
      else
        p.context.observation.expense_collection_revision =
          "9223372036854775808";
      expect(() =>
        parseExpensePlanningDeleteProposal(p, {
          trip_id: p.trip_id,
          proposal_id: p.proposal_id,
        }),
      ).toThrow();
    },
  );
  it("retains review selection and validates its actual SQL receipt", () => {
    const p = review();
    expect(p.command).toEqual(r.approve_original);
    expect(parseExpensePlanningDeleteReviewOriginal(p)).toEqual(p);
    expect(parseExpensePlanningDeleteReviewAck(r.approve_ack, p).decision).toBe(
      "approved",
    );
    expect(Object.isFrozen(p.proposal.context.money)).toBe(true);
  });
  it.each([
    ["proposal_id", id(8)],
    ["proposal_sha256", "0".repeat(64)],
    ["decision", "rejected"],
    ["removed", false],
    ["expense_id", id(8)],
    ["operation_id", id(8)],
    ["trip_revision_after", 0],
    ["collection_revision_after", "0"],
  ])("binds review receipt %s %#", (key, value) => {
    expect(() =>
      parseExpensePlanningDeleteReviewAck(
        { ...r.approve_ack, [key]: value },
        review(),
      ),
    ).toThrow();
  });
  it("parses actual rejection, withdrawal and review outcome replies", () => {
    for (const name of ["reject", "withdraw"]) {
      const p = prepareExpensePlanningDeleteReviewOriginal({
        source_url: source,
        operation_id: r[name + "_original"].operation_id,
        decision: r[name + "_original"].decision,
        note: null,
        proposal: r[name + "_proposal"],
      });
      expect(
        parseExpensePlanningDeleteReviewAck(r[name + "_ack"], p).removed,
      ).toBe(false);
    }
    expect(
      parseExpensePlanningDeleteOutcome(r.approve_outcome, review())
        .acknowledgement,
    ).toEqual(r.approve_ack);
    expect(() =>
      parseExpensePlanningDeleteOutcome(
        { ...r.approve_outcome, status: "proposed" },
        review(),
      ),
    ).toThrow();
  });
  it("retains an old review for successor outcome validation", () => {
    const p = review(),
      value = {
        ...r.approve_outcome,
        current_scope: { ...p.command.scope, session_id: id(93) },
      };
    expect(parseExpensePlanningDeleteOutcome(value, p).status).toBe(
      "committed",
    );
    expect(() =>
      parseExpensePlanningDeleteOutcome(
        {
          ...value,
          current_scope: { ...value.current_scope, person_id: id(90) },
        },
        p,
      ),
    ).toThrow();
  });
  it("requires current proposal flags only for preparation and preserves the capture", () => {
    const p = clone(r.proposal_detail);
    p.can_review = false;
    expect(() =>
      prepareExpensePlanningDeleteReviewOriginal({
        source_url: source,
        operation_id: id(2),
        decision: "approve",
        note: null,
        proposal: p,
      }),
    ).toThrow();
    p.can_review = true;
    p.resolution = { decision: "rejected", review_id: id(2) };
    expect(() =>
      prepareExpensePlanningDeleteReviewOriginal({
        source_url: source,
        operation_id: id(2),
        decision: "approve",
        note: null,
        proposal: p,
      }),
    ).toThrow();
  });
  it.each([
    null,
    {},
    { ...r.approve_original, decision: null },
    { ...r.approve_original, note: "é".repeat(1001) },
    { ...r.approve_original, operation_id: r.approve_original.proposal_id },
    { ...r.approve_original, scope: null },
  ])("refuses malformed review before transport %#", (v) => {
    expect(() => parseExpensePlanningDeleteReview(v)).toThrow();
  });
  it("accepts a 2000-byte note and a complete unique pending queue", () => {
    expect(
      parseExpensePlanningDeleteReview({
        ...r.approve_original,
        note: "é".repeat(1000),
      }).note?.length,
    ).toBe(1000);
    const p = proposal();
    expect(
      parseExpensePlanningDeleteProposals(
        {
          format: "family.expense-fx-delete-proposals.v2",
          current_scope: p.current_scope,
          proposals: [p],
        },
        p.trip_id,
      ).proposals,
    ).toEqual([p]);
  });
  it.each(["duplicate", "foreign scope", "resolved", "oversize"])(
    "refuses %s pending queue",
    (kind) => {
      const p = clone(r.proposal_detail),
        list = [p];
      if (kind === "duplicate") list.push(clone(p));
      else if (kind === "foreign scope") p.current_scope.family_id = id(9);
      else if (kind === "resolved") {
        p.resolution = { decision: "rejected", review_id: id(9) };
        p.can_review = false;
      } else
        for (let n = 0; n < 256; n++)
          list.push({ ...clone(p), proposal_id: id(n + 100) });
      expect(() =>
        parseExpensePlanningDeleteProposals(
          {
            format: "family.expense-fx-delete-proposals.v2",
            current_scope: r.proposal_detail.current_scope,
            proposals: list,
          },
          p.trip_id,
        ),
      ).toThrow();
    },
  );
  it.each(["unknown", "cancelled"])(
    "requires null acknowledgement for %s",
    (status) => {
      expect(() =>
        parseExpensePlanningDeleteOutcome(
          { ...r.committed_outcome, status },
          original(),
        ),
      ).toThrow();
    },
  );
  it("does not accept review receipts as removal outcomes", () => {
    expect(() =>
      parseExpensePlanningDeleteOutcome(
        { ...r.committed_outcome, acknowledgement: r.approve_ack },
        original(),
      ),
    ).toThrow();
  });
});
describe("retained removal client ownership", () => {
  for (const kind of ["save", "review", "outcome", "proposal", "proposals"])
    it(`maps ${kind} once and freezes its response`, async () => {
      const h = setup(kind),
        result = await h.invoke();
      expect(h.response).toHaveBeenCalledTimes(1);
      expect(Object.isFrozen(result)).toBe(true);
    });
  it("captures before await; caller mutation never rewrites the sent original", async () => {
    const h = setup();
    let resolve!: (v: unknown) => void;
    h.response.mockImplementation(
      () =>
        new Promise((r) => {
          resolve = r;
        }),
    );
    const result = h.invoke();
    (h.p as any).command.context.planning.desired.day_count = 90;
    resolve(h.data);
    await result;
    expect(
      (h.response.mock.calls[0] as any)[0].context.planning.desired.day_count,
    ).toBe(r.planned_original.context.planning.desired.day_count);
  });
  it("permits successor outcome inspection but refuses successor resubmission", async () => {
    const h = setup("outcome");
    h.state.scope.session_id = id(20);
    h.response.mockResolvedValue({
      ...r.committed_outcome,
      current_scope: clone(h.state.scope),
    });
    expect((await h.client.outcome(h.p)).status).toBe("committed");
    h.response.mockClear();
    await expect(h.client.save(h.p as any)).rejects.toThrow();
    expect(h.response).not.toHaveBeenCalled();
  });
  it.each(["source", "family_id", "person_id", "user_id", "trip_id"])(
    "refuses changed %s before dispatch",
    async (key) => {
      const h = setup();
      if (key === "source") h.state.source = "https://other.invalid";
      else (h.state.scope as any)[key] = id(30);
      await expect(h.invoke()).rejects.toThrow();
      expect(h.response).not.toHaveBeenCalled();
    },
  );
  it("refuses native construction and invalid cancellation choices", async () => {
    const h = setup();
    h.state.surface = "native";
    expect(() =>
      createExpensePlanningDeleteCommandClient(h.port, {
        source: () => source,
        scope: () => h.state.scope,
        surface: "native",
        assertCurrent() {},
      }),
    ).toThrow();
    await expect(h.client.outcome(h.p, "yes" as any)).rejects.toThrow();
    expect(h.response).not.toHaveBeenCalled();
  });
  for (const kind of ["save", "review", "outcome", "proposal", "proposals"])
    for (const fail of [false, true])
      it.each(["source", "session", "family", "surface", "lifetime"])(
        `${kind} fences %s after ${fail ? "failed" : "successful"} I/O`,
        async (change) => {
          const h = setup(kind);
          let resolve!: (v: unknown) => void, reject!: (e: Error) => void;
          h.response.mockImplementation(
            () =>
              new Promise((r, j) => {
                resolve = r;
                reject = j;
              }),
          );
          const pending = h.invoke();
          if (change === "source") h.state.source = "https://other.invalid";
          else if (change === "session") h.state.scope.session_id = id(5);
          else if (change === "family") h.state.scope.family_id = id(5);
          else if (change === "surface") h.state.surface = "native";
          else h.state.active = false;
          if (fail) reject(Error("Lost response"));
          else resolve(h.data);
          await expect(pending).rejects.toThrow();
          expect(h.response).toHaveBeenCalledTimes(1);
        },
      );
  it("rejects a response naming a different current sign-in", async () => {
    const h = setup("outcome");
    h.response.mockResolvedValue({
      ...r.committed_outcome,
      current_scope: { ...h.state.scope, session_id: id(9) },
    });
    await expect(h.invoke()).rejects.toThrow();
  });
  it("propagates an owned transport error with no hidden retry", async () => {
    const h = setup(),
      error = Error("Lost reply");
    h.response.mockRejectedValue(error);
    await expect(h.invoke()).rejects.toBe(error);
    expect(h.response).toHaveBeenCalledTimes(1);
  });
});
