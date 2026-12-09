import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import reference from "./expensePlanningGovernanceSqlFixture.json";
import {
  createPlanningGovernanceClient,
  parsePlanningBusiness,
  parsePlanningGovernanceAck,
  parsePlanningGovernanceCommand,
  parsePlanningGovernanceOriginal,
  parsePlanningGovernanceOutcome,
  parsePlanningProposal,
  parsePlanningProposalContext,
  parsePlanningProposalList,
  preparePlanningProposalOriginal,
  preparePlanningReviewOriginal,
  preparePlanningWithdrawalOriginal,
} from "../src/lib/costs/expensePlanningGovernance";
const fixture = process.env.FAMILY_PLANNING_GOVERNANCE_SQL_FIXTURE
  ? JSON.parse(
      readFileSync(process.env.FAMILY_PLANNING_GOVERNANCE_SQL_FIXTURE, "utf8"),
    )
  : reference;
const records = fixture.records as any;
const id = (n: number) =>
  "fc288000-0000-4000-8000-" + n.toString(16).padStart(12, "0");
const sample = () => structuredClone(records.proposal_original);
function setup(o = sample(), ack = records.proposal_ack) {
  const current = {
    scope: structuredClone(o.command.scope),
    source: "https://fixture.invalid",
    surface: "web",
    active: true,
  };
  const port = {
    context: vi.fn(async (_q: unknown) =>
      structuredClone(records.proposal_context),
    ),
    detail: vi.fn(async (_trip: string, _proposal: string) =>
      structuredClone(records.review_proposal),
    ),
    list: vi.fn(async (_trip: string) =>
      structuredClone(records.pending_owner_list),
    ),
    save: vi.fn(async (_p: unknown) => structuredClone(ack)),
    outcome: vi.fn(async (_p: unknown, _cancel: boolean) => ({
      format: "family.expense-planning-governance-outcome.v1",
      current_scope: structuredClone(current.scope),
      operation_id: o.command.operation_id,
      kind: o.command.kind,
      status: "unknown",
      acknowledgement: null,
    })),
  };
  const owner = {
    source: () => current.source,
    scope: () => current.scope,
    assertCurrent: () => {
      if (!current.active) throw Error("Disposed");
    },
    get surface() {
      return current.surface as "web" | "native";
    },
  };
  const client = createPlanningGovernanceClient(port, owner),
    query = {
      trip_id: records.proposal_context.scope.trip_id,
      expense_id: records.proposal_context.business.expense_id,
      desired: structuredClone(records.proposal_context.business.desired),
    };
  return { current, port, owner, client, query, o };
}
describe("planning governance originals and actual service contracts", () => {
  it("binds actual fixture provenance to the exact migration", () => {
    expect(fixture.format).toBe("family.planning-governance288-fixture.v1");
    expect(fixture.complete && fixture.synthetic_only).toBe(true);
    expect(
      createHash("sha256")
        .update(
          readFileSync(
            resolve(
              import.meta.dirname,
              "../../supabase/migrations/20261207213745_family_expense_planning_governance.sql",
            ),
          ),
        )
        .digest("hex"),
    ).toBe(fixture.source_migration_sha256);
  });
  it("parses a scope-free business without creating author identity or Direct flags", () => {
    const b = parsePlanningBusiness(records.proposal_context.business);
    expect(b.financial.state.total_minor).toBe("9007199254740993");
    expect((b as any).scope).toBeUndefined();
    expect((b.financial as any).authority).toBeUndefined();
    expect(Object.isFrozen(b.financial.state)).toBe(true);
    expect(JSON.stringify(b)).not.toContain(
      records.proposal_original.command.scope.user_id,
    );
    expect(JSON.stringify(b)).not.toContain(
      records.proposal_original.command.scope.session_id,
    );
  });
  it.each([
    "review_proposal",
    "approved_detail",
    "rejected_detail",
    "withdrawn_detail",
    "deleted_pending_detail",
  ])("accepts actual %s without inventing current counts", (key) => {
    const p = parsePlanningProposal(records[key]);
    expect(p).toEqual(records[key]);
    expect(Object.isFrozen(p.original_business)).toBe(true);
    if (key === "deleted_pending_detail") expect(p.current_planning).toBeNull();
  });
  it.each([
    "proposal_original",
    "review_original",
    "reject_original",
    "withdraw_original",
    "noop_original",
    "cancel_original",
    "fault_original",
    "race_original",
    "superseded_original",
    "submit_race_original",
    "deleted_reject_original",
  ])("accepts and freezes actual %s", (key) => {
    const o = parsePlanningGovernanceOriginal(records[key]);
    expect(o).toEqual(records[key]);
    expect(Object.isFrozen(o.command.scope)).toBe(true);
  });
  it.each([
    ["proposal_original", "proposal_ack"],
    ["review_original", "review_ack"],
    ["reject_original", "reject_ack"],
    ["withdraw_original", "withdraw_ack"],
    ["noop_original", "noop_ack"],
    ["fault_original", "fault_ack"],
    ["race_original", "race_ack"],
    ["deleted_reject_original", "deleted_reject_ack"],
  ])("binds actual %s / %s", (o, a) => {
    expect(parsePlanningGovernanceAck(records[a], records[o])).toEqual(
      records[a],
    );
  });
  it.each([
    ["cancel_original", "cancel_outcome"],
    ["superseded_original", "superseded_outcome"],
    ["submit_race_original", "submit_race_outcome"],
    ["review_original", "successor_outcome"],
  ])("reads actual %s / %s as historical evidence", (o, value) => {
    expect(parsePlanningGovernanceOutcome(records[value], records[o])).toEqual(
      records[value],
    );
  });
  it.each(["pending_owner_list", "pending_author_list"])(
    "accepts complete scoped %s",
    (key) => {
      expect(parsePlanningProposalList(records[key])).toEqual(records[key]);
    },
  );
  it("requires explicit proposal, review and withdrawal choices without reusing an author's scope", () => {
    const p = records.proposal_original,
      r = records.review_original,
      w = records.withdraw_original;
    expect(
      preparePlanningProposalOriginal(
        p.source_url,
        p.command.operation_id,
        records.proposal_context,
      ),
    ).toEqual(p);
    expect(
      preparePlanningReviewOriginal(
        r.source_url,
        r.command.operation_id,
        r.proposal,
        r.command.accept,
        r.command.note,
      ),
    ).toEqual(r);
    expect(
      preparePlanningWithdrawalOriginal(
        w.source_url,
        w.command.operation_id,
        w.proposal,
      ),
    ).toEqual(w);
    expect(r.command.scope.user_id).not.toBe(p.command.scope.user_id);
  });
  it("keeps current display and original planning state separate", () => {
    const d = parsePlanningProposal(records.approved_detail);
    expect(d.current_planning?.planning_revision).not.toBe(
      d.original_business.planning.planning_revision,
    );
    expect(d.original_business.planning.desired.person_count).toBeNull();
  });
  it.each([
    (o: any) => {
      o.command.context.business.scope = o.command.scope;
    },
    (o: any) => {
      o.command.context.business.financial.authority = { direct: true };
    },
    (o: any) => {
      o.command.scope.session_id = id(4);
    },
    (o: any) => {
      o.command.operation_id = o.command.context.business.expense_id;
    },
    (o: any) => {
      o.command.context.admission.commands = false;
    },
    (o: any) => {
      o.command.context.business.desired.person_count = "2";
    },
    (o: any) => {
      o.command.context.business.planning.expense_id = id(3);
    },
    (o: any) => {
      o.command.context.business.observation.expense_collection_revision = "01";
    },
  ])("rejects malformed proposal original %#", (change) => {
    const o = sample();
    change(o);
    expect(() => parsePlanningGovernanceOriginal(o)).toThrow();
  });
  it("refuses self-review, resolved review and hash substitution before dispatch", () => {
    for (const change of [
      (o: any) => {
        o.proposal.can_review = false;
      },
      (o: any) => {
        o.proposal.author_person_id = o.command.scope.person_id;
      },
      (o: any) => {
        o.command.command_sha256 = "0".repeat(64);
      },
      (o: any) => {
        o.proposal.scope.user_id = id(3);
      },
    ]) {
      const o = structuredClone(records.review_original);
      change(o);
      expect(() => parsePlanningGovernanceOriginal(o)).toThrow();
    }
    expect(() =>
      preparePlanningReviewOriginal(
        "https://fixture.invalid",
        id(44),
        records.approved_detail,
        true,
        null,
      ),
    ).toThrow();
  });
  it("refuses non-author withdrawal and coercive decision choices", () => {
    expect(() =>
      preparePlanningWithdrawalOriginal(
        "https://fixture.invalid",
        id(44),
        records.review_proposal,
      ),
    ).toThrow();
    expect(() =>
      preparePlanningReviewOriginal(
        "https://fixture.invalid",
        id(44),
        records.review_proposal,
        "yes" as any,
        null,
      ),
    ).toThrow();
    expect(() =>
      preparePlanningReviewOriginal(
        "https://fixture.invalid",
        id(44),
        records.review_proposal,
        false,
        "x".repeat(20001),
      ),
    ).toThrow();
  });
  it.each([
    (a: any) => {
      a.proposal_id = id(2);
    },
    (a: any) => {
      a.expense_id = id(3);
    },
    (a: any) => {
      a.operation_id = id(4);
    },
    (a: any) => {
      a.decision = "rejected";
    },
    (a: any) => {
      a.result = null;
    },
    (a: any) => {
      a.result.changed = false;
    },
    (a: any) => {
      a.result.state_after.planning_revision = "2";
    },
    (a: any) => {
      a.result.state_after.desired.day_count = 9;
    },
    (a: any) => {
      a.result.state_before.desired.person_count = 1;
    },
    (a: any) => {
      a.result.trip_revision_after += 2;
    },
    (a: any) => {
      a.result.business_sha256 = "bad";
    },
    (a: any) => {
      a.read_current_required = false;
    },
  ])("rejects inconsistent approval effect %#", (change) => {
    const a = structuredClone(records.review_ack);
    change(a);
    expect(() =>
      parsePlanningGovernanceAck(a, records.review_original),
    ).toThrow();
  });
  it("refuses effects on rejection/withdrawal and a noop clock advance", () => {
    expect(() =>
      parsePlanningGovernanceAck(
        { ...records.reject_ack, result: records.review_ack.result },
        records.reject_original,
      ),
    ).toThrow();
    const a = structuredClone(records.noop_ack);
    a.result.trip_revision_after++;
    expect(() =>
      parsePlanningGovernanceAck(a, records.noop_original),
    ).toThrow();
  });
  it("refuses contradictory resolution metadata and duplicate/incomplete pending lists", () => {
    for (const change of [
      (p: any) => {
        p.can_review = true;
      },
      (p: any) => {
        p.resolved_by_person_id = p.author_person_id;
      },
      (p: any) => {
        p.resolution = null;
      },
    ]) {
      const p = structuredClone(records.approved_detail);
      change(p);
      expect(() => parsePlanningProposal(p)).toThrow();
    }
    const list = structuredClone(records.pending_owner_list);
    list.pending.push(list.pending[0]);
    expect(() => parsePlanningProposalList(list)).toThrow();
    expect(() =>
      parsePlanningProposalList({
        ...records.pending_owner_list,
        complete: false,
      }),
    ).toThrow();
  });
  it("refuses result/status and current actor substitutions in recovery", () => {
    const o = structuredClone(records.successor_outcome);
    o.current_scope.person_id = id(9);
    expect(() =>
      parsePlanningGovernanceOutcome(o, records.review_original),
    ).toThrow();
    expect(() =>
      parsePlanningGovernanceOutcome(
        { ...records.successor_outcome, status: "unknown" },
        records.review_original,
      ),
    ).toThrow();
    expect(() =>
      parsePlanningGovernanceOutcome(
        { ...records.successor_outcome, acknowledgement: null },
        records.review_original,
      ),
    ).toThrow();
  });
  it.each([
    "https://user:password@fixture.invalid",
    "https://fixture.invalid/path",
    "https://fixture.invalid/?x=1",
    "https://fixture.invalid/#x",
    "file:///private/tmp",
  ])("refuses source %s", (source_url) => {
    expect(() =>
      parsePlanningGovernanceOriginal({ ...sample(), source_url }),
    ).toThrow();
  });
});
describe("owned planning governance web client", () => {
  it("reads the admitted proposal context and sends one exact original", async () => {
    const x = setup();
    expect(await x.client.context(x.query)).toEqual(records.proposal_context);
    expect(await x.client.save(x.o)).toEqual(records.proposal_ack);
    expect(x.port.save).toHaveBeenCalledExactlyOnceWith(x.o.command);
  });
  it("reads detail and the complete pending list under the reviewer's actual scope", async () => {
    const x = setup(records.review_original, records.review_ack);
    expect(
      await x.client.detail(
        x.o.command.scope.trip_id,
        x.o.proposal.proposal_id,
      ),
    ).toEqual(records.review_proposal);
    expect(await x.client.list(x.o.command.scope.trip_id)).toEqual(
      records.pending_owner_list,
    );
  });
  it("does not retry, rebase or submit after an unknown outcome", async () => {
    const x = setup();
    x.port.save.mockRejectedValueOnce(Error("Lost response"));
    await expect(x.client.save(x.o)).rejects.toThrow("Lost response");
    expect((await x.client.outcome(x.o)).status).toBe("unknown");
    expect(x.port.save).toHaveBeenCalledTimes(1);
    expect(x.port.outcome).toHaveBeenCalledExactlyOnceWith(x.o.command, false);
  });
  it("recovers a review under a successor sign-in but cannot resave it", async () => {
    const x = setup(records.review_original, records.review_ack);
    x.current.scope = structuredClone(records.successor_outcome.current_scope);
    x.port.outcome.mockResolvedValueOnce(records.successor_outcome);
    expect(await x.client.outcome(x.o)).toEqual(records.successor_outcome);
    await expect(x.client.save(x.o)).rejects.toThrow();
    expect(x.port.save).not.toHaveBeenCalled();
  });
  it("sends explicit cancellation without converting an accepted proposal into withdrawal", async () => {
    const x = setup();
    x.port.outcome.mockResolvedValueOnce({
      format: "family.expense-planning-governance-outcome.v1",
      current_scope: x.current.scope,
      operation_id: x.o.command.operation_id,
      kind: "propose",
      status: "proposed",
      acknowledgement: records.proposal_ack,
    });
    expect((await x.client.outcome(x.o, true)).status).toBe("proposed");
    expect(x.port.outcome).toHaveBeenCalledExactlyOnceWith(x.o.command, true);
  });
  it.each([
    "source",
    "surface",
    "user_id",
    "person_id",
    "family_id",
    "trip_id",
    "session_id",
    "dispose",
  ])("rejects %s changes while saving", async (key) => {
    const x = setup();
    x.port.save.mockImplementationOnce(async () => {
      if (key === "source") x.current.source = "https://other.invalid";
      else if (key === "surface") x.current.surface = "native";
      else if (key === "dispose") x.current.active = false;
      else x.current.scope[key] = id(77);
      return records.proposal_ack;
    });
    await expect(x.client.save(x.o)).rejects.toThrow();
  });
  it("fences rejected calls and refuses disposed owners before I/O", async () => {
    const x = setup();
    x.port.outcome.mockImplementationOnce(async () => {
      x.current.active = false;
      throw Error("Private old error");
    });
    await expect(x.client.outcome(x.o)).rejects.toThrow("Disposed");
    x.port.outcome.mockClear();
    await expect(x.client.outcome(x.o)).rejects.toThrow("Disposed");
    expect(x.port.outcome).not.toHaveBeenCalled();
  });
  it("owns originals and queries across port/caller mutation", async () => {
    const x = setup(),
      retained = parsePlanningGovernanceOriginal(x.o);
    x.port.save.mockImplementationOnce(async (p: any) => {
      p.context.business.desired.person_count = 99;
      return records.proposal_ack;
    });
    expect(await x.client.save(retained)).toEqual(records.proposal_ack);
    expect(
      retained.command.kind === "propose" &&
        retained.command.context.business.desired.person_count,
    ).toBe(2);
  });
  it("refuses malformed inputs and a raw command before dispatch", async () => {
    const x = setup();
    await expect(x.client.save(x.o.command)).rejects.toThrow();
    await expect(
      x.client.context({
        ...x.query,
        desired: { ...x.query.desired, day_count: 1.5 },
      }),
    ).rejects.toThrow();
    await expect(x.client.outcome(x.o, "false" as any)).rejects.toThrow();
    expect(x.port.save).not.toHaveBeenCalled();
    expect(x.port.context).not.toHaveBeenCalled();
    expect(x.port.outcome).not.toHaveBeenCalled();
  });
  it("rejects matching-shaped but misbound read responses", async () => {
    const x = setup();
    x.port.context.mockImplementationOnce(async () => {
      const c = structuredClone(records.proposal_context);
      c.business.desired.day_count = 6;
      return c;
    });
    await expect(x.client.context(x.query)).rejects.toThrow();
    const y = setup(records.review_original, records.review_ack);
    y.port.detail.mockResolvedValueOnce(records.approved_detail);
    await expect(
      y.client.detail(y.o.command.scope.trip_id, id(66)),
    ).rejects.toThrow();
  });
  it("refuses old recovery scope and native write admission", async () => {
    const x = setup(records.review_original, records.review_ack);
    x.port.outcome.mockResolvedValueOnce(records.successor_outcome);
    await expect(x.client.outcome(x.o)).rejects.toThrow();
    x.current.surface = "native";
    expect(() => createPlanningGovernanceClient(x.port, x.owner)).toThrow();
  });
});
