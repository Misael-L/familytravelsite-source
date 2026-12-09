import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  createReceiptCommandClient,
  createReceiptReviewClient,
  parseReceiptCommand,
  parseReceiptContext,
  parseReceiptOriginal,
  parseReceiptOutcome,
  parseReceiptProposal,
  parseReceiptReviewOriginal,
  type ReceiptContext,
  type ReceiptOriginal,
  type ReceiptAck,
  type ReceiptProposal,
} from "../src/lib/costs/receiptCommands";

const ref = JSON.parse(
  readFileSync(
    resolve(import.meta.dirname, "expenseSnapshotFixture.json"),
    "utf8",
  ),
).snapshot;
const id = (n: number) =>
  "fc262000-0000-4000-8000-" + n.toString(16).padStart(12, "0");
function context(): ReceiptContext {
  return {
    format: "family.expense-receipt-context.v1",
    scope: structuredClone(ref.scope),
    expense_id: ref.entries[0].state.id,
    file_id: id(2),
    observation: {
      trip_revision: 10,
      expense_revision: "6",
      expense_sha256: "a".repeat(64),
      receipts_sha256: "b".repeat(64),
      file_sha256: "c".repeat(64),
      pending_sha256: "d".repeat(64),
      link: null,
    },
    authority: { direct: true, propose: true },
    admission: { dispatch: false, native_controls: false },
  };
}
function ack(o: ReceiptOriginal): ReceiptAck {
  const p = o.command,
    changed =
      p.action === "attach"
        ? p.observation.link === null
        : p.observation.link !== null;
  return {
    format: "family.expense-receipt-ack.v1",
    operation_id: p.operation_id,
    expense_id: p.expense_id,
    file_id: p.file_id,
    trip_id: p.scope.trip_id,
    action: p.action,
    status: p.publication === "direct" ? "committed" : "proposed",
    changed: p.publication === "direct" && changed,
    trip_revision_before: p.observation.trip_revision,
    trip_revision_after:
      p.publication === "direct"
        ? p.observation.trip_revision + (changed ? 1 : 0)
        : null,
    expense_revision_before: p.observation.expense_revision,
    expense_revision_after:
      p.publication === "direct"
        ? String(BigInt(p.observation.expense_revision) + (changed ? 1n : 0n))
        : null,
    receipt_state_sha256_after:
      p.publication === "direct" ? "e".repeat(64) : null,
    proposal_id: p.publication === "direct" ? null : id(20),
    read_current_required: true,
  };
}
function setup() {
  const c = context(),
    state = {
      source: "https://fixture.invalid",
      scope: structuredClone(c.scope),
      active: true,
      surface: "web" as "web" | "native",
    };
  const owner = {
    source: () => state.source,
    scope: (_trip: string) => state.scope,
    assertCurrent: () => {
      if (!state.active) throw Error("Disposed");
    },
    get surface() {
      return state.surface;
    },
  };
  const port = {
    context: vi.fn(async () => c),
    save: vi.fn(),
    outcome: vi.fn(),
  };
  const client = createReceiptCommandClient(port, owner);
  const o = client.prepare(c, {
    operation_id: id(10),
    action: "attach",
    publication: "direct",
  });
  port.save.mockResolvedValue(ack(o));
  port.outcome.mockResolvedValue({
    format: "family.expense-receipt-outcome.v1",
    current_scope: c.scope,
    operation_id: o.command.operation_id,
    expense_id: c.expense_id,
    status: "committed",
    acknowledgement: ack(o),
  });
  return { c, state, owner, port, client, o };
}
function detail(): ReceiptProposal {
  const { c, client } = setup(),
    o = client.prepare(c, {
      operation_id: id(30),
      action: "attach",
      publication: "propose",
    });
  const { scope: _scope, ...business } = o.command;
  return {
    format: "family.expense-receipt-proposal.v1",
    scope: c.scope,
    proposal_id: id(20),
    author_person_id: id(40),
    command_sha256: "f".repeat(64),
    original: business,
    can_review: true,
    resolution: null,
    current_state: {
      expense: structuredClone(ref.entries[0].state),
      receipts: [],
    },
    native_controls: false,
    admission: { dispatch: false, native_controls: false },
  };
}
describe("receipt original parsing and capture", () => {
  it("captures exact frozen observations and source without a token, file path or upload side effect", () => {
    const { o, c } = setup();
    expect(parseReceiptCommand(o.command)).toEqual(o.command);
    expect(parseReceiptContext(c)).toEqual(c);
    expect(Object.isFrozen(o.command.observation)).toBe(true);
    expect(o.source_url).toBe("https://fixture.invalid");
    expect(parseReceiptOriginal(JSON.parse(JSON.stringify(o)))).toEqual(o);
  });
  it.each([
    "missing",
    "extra",
    "oldFormat",
    "numericRevision",
    "unsafeRevision",
    "changedLink",
    "badTime",
    "sameId",
    "badHash",
  ])("refuses %s originals before dispatch", (kind) => {
    const p = structuredClone(setup().o.command) as any;
    if (kind === "missing") delete p.file_id;
    if (kind === "extra") p.user_id = id(88);
    if (kind === "oldFormat") p.format = "family.expense-command.v1";
    if (kind === "numericRevision") p.observation.expense_revision = 6;
    if (kind === "unsafeRevision")
      p.observation.expense_revision = "9223372036854775808";
    if (kind === "sameId") p.operation_id = p.file_id;
    if (kind === "badHash") p.observation.file_sha256 = "x";
    if (kind === "changedLink" || kind === "badTime")
      p.observation.link = {
        expense_id: p.expense_id,
        file_id: kind === "changedLink" ? id(99) : p.file_id,
        attached_at:
          kind === "badTime"
            ? "2026-02-31T12:00:00.123456Z"
            : "2026-12-05T12:00:00.123456Z",
      };
    expect(() => parseReceiptCommand(p)).toThrow();
  });
  it("does not allow prepare arguments to override observed identity", () => {
    const { c, client } = setup();
    expect(() =>
      client.prepare(c, {
        operation_id: id(12),
        action: "attach",
        publication: "direct",
        file_id: id(99),
      } as never),
    ).toThrow();
  });
  it("rejects credentials and query strings in the captured server source", () => {
    const { o } = setup();
    for (const source_url of [
      "https://u:p@fixture.invalid",
      "https://fixture.invalid?token=x",
    ])
      expect(() => parseReceiptOriginal({ ...o, source_url })).toThrow();
  });
});
describe("receipt command dispatch and outcome recovery", () => {
  it("keeps server-closed admission closed before any save", async () => {
    const { c, client, port, o } = setup();
    await expect(client.save(o, c)).rejects.toThrow();
    expect(port.save).not.toHaveBeenCalled();
  });
  it("accepts only the exact context and acknowledgement through a qualified test port", async () => {
    const { c, client, port, o } = setup();
    c.admission.dispatch = true;
    await expect(client.save(o, c)).resolves.toEqual(ack(o));
    expect(port.save).toHaveBeenCalledExactlyOnceWith(o.command);
    c.observation.file_sha256 = "9".repeat(64);
    await expect(client.save(o, c)).rejects.toThrow();
    expect(port.save).toHaveBeenCalledTimes(1);
  });
  it.each([
    "file_id",
    "expense_id",
    "trip_id",
    "operation_id",
    "action",
    "expense_revision_before",
    "proposal_id",
    "changed",
  ])("refuses an acknowledgement with changed %s", async (key) => {
    const { c, client, port, o } = setup();
    c.admission.dispatch = true;
    const a = ack(o) as any;
    a[key] = key === "action" ? "detach" : key === "changed" ? false : id(99);
    port.save.mockResolvedValue(a);
    await expect(client.save(o, c)).rejects.toThrow();
    expect(port.save).toHaveBeenCalledTimes(1);
  });
  it.each([
    "source",
    "user_id",
    "session_id",
    "person_id",
    "family_id",
    "trip_id",
    "surface",
    "disposed",
  ])("fences %s changes on accepted and failed results", async (key) => {
    for (const failed of [false, true]) {
      const { c, client, port, o, state } = setup();
      c.admission.dispatch = true;
      port.save.mockImplementation(async () => {
        if (key === "source") state.source = "https://other.invalid";
        else if (key === "surface") state.surface = "native";
        else if (key === "disposed") state.active = false;
        else (state.scope as any)[key] = id(99);
        if (failed) throw Error("Private old response");
        return ack(o);
      });
      await expect(client.save(o, c)).rejects.toThrow();
    }
  });
  it("a successor inspects/cancels the unchanged original but cannot dispatch it", async () => {
    const { client, port, o, state, c } = setup();
    state.scope.session_id = id(55);
    const current_scope = structuredClone(state.scope);
    port.outcome.mockResolvedValue({
      format: "family.expense-receipt-outcome.v1",
      current_scope,
      operation_id: o.command.operation_id,
      expense_id: o.command.expense_id,
      status: "unknown",
      acknowledgement: null,
    });
    await expect(client.outcome(o)).resolves.toMatchObject({
      status: "unknown",
    });
    expect(port.save).not.toHaveBeenCalled();
    await client.outcome(o, true);
    expect(port.outcome).toHaveBeenLastCalledWith(o.command, true);
    expect(o.command.scope.session_id).not.toBe(current_scope.session_id);
    c.admission.dispatch = true;
    await expect(client.save(o, c)).rejects.toThrow();
    expect(port.save).not.toHaveBeenCalled();
  });
  it("preserves the original after a timeout without retrying or cleaning up", async () => {
    const { c, client, port, o } = setup();
    c.admission.dispatch = true;
    const before = JSON.stringify(o);
    port.save.mockRejectedValue(Error("timeout"));
    await expect(client.save(o, c)).rejects.toThrow("timeout");
    expect(JSON.stringify(o)).toBe(before);
    expect(port.save).toHaveBeenCalledTimes(1);
    await expect(client.outcome(o)).resolves.toMatchObject({
      status: "committed",
    });
    expect(port.save).toHaveBeenCalledTimes(1);
  });
  it("recovers a serialized original through a fresh client without reconstructing a context", async () => {
    const { o, owner, port } = setup(), stored = JSON.parse(JSON.stringify(o));
    const cold = createReceiptCommandClient(port, owner);
    await expect(cold.outcome(stored)).resolves.toMatchObject({ status: "committed" });
    expect(port.context).not.toHaveBeenCalled();expect(port.save).not.toHaveBeenCalled();
    expect(port.outcome).toHaveBeenCalledExactlyOnceWith(stored.command, false);
  });
  it("rejects a cancelled or unknown outcome claiming a committed acknowledgement", () => {
    const { o, c } = setup();
    expect(() =>
      parseReceiptOutcome(
        {
          format: "family.expense-receipt-outcome.v1",
          current_scope: c.scope,
          operation_id: o.command.operation_id,
          expense_id: o.command.expense_id,
          status: "unknown",
          acknowledgement: ack(o),
        },
        o,
      ),
    ).toThrow();
  });
});
describe("independent receipt reviewer originals", () => {
  it("captures reviewer scope and exact parent hash without impersonating the author", () => {
    const { owner } = setup(),
      d = detail(),
      client = createReceiptReviewClient(
        { detail: vi.fn(), review: vi.fn(), outcome: vi.fn() },
        owner,
      );
    const o = client.prepare(d, {
      operation_id: id(60),
      accept: true,
      note: null,
    });
    expect(o.command.scope.person_id).not.toBe(d.author_person_id);
    expect(o.command.command_sha256).toBe(d.command_sha256);
    expect(parseReceiptReviewOriginal(JSON.parse(JSON.stringify(o)))).toEqual(
      o,
    );
    expect(Object.isFrozen(o.proposal.original)).toBe(true);
  });
  it("refuses a closed reviewer before dispatch and keeps cancellation separate from author withdrawal", async () => {
    const { owner } = setup(),
      d = detail(),
      port = { detail: vi.fn(), review: vi.fn(), outcome: vi.fn() },
      client = createReceiptReviewClient(port, owner);
    const o = client.prepare(d, {
      operation_id: id(60),
      accept: true,
      note: null,
    });
    await expect(client.review(o, d)).rejects.toThrow();
    expect(port.review).not.toHaveBeenCalled();
    port.outcome.mockResolvedValue({
      format: "family.expense-receipt-review-outcome.v1",
      current_scope: owner.scope(d.scope.trip_id),
      operation_id: o.command.operation_id,
      proposal_id: d.proposal_id,
      status: "cancelled",
      acknowledgement: null,
    });
    await expect(client.outcome(o, true)).resolves.toMatchObject({
      status: "cancelled",
    });
    expect(port.outcome).toHaveBeenCalledExactlyOnceWith(o.command, true);
    expect(port.review).not.toHaveBeenCalled();
  });
  it("refuses changed proposal and review hashes even through a qualified test port", async () => {
    const { owner } = setup(),
      d = detail(),
      port = { detail: vi.fn(), review: vi.fn(), outcome: vi.fn() },
      client = createReceiptReviewClient(port, owner);
    const o = client.prepare(d, {
      operation_id: id(60),
      accept: true,
      note: null,
    });
    d.admission.dispatch = true;
    d.command_sha256 = "1".repeat(64);
    await expect(client.review(o, d)).rejects.toThrow();
    expect(port.review).not.toHaveBeenCalled();
  });
  it("requires exact proposal identity, canonical links and coherent native flags", () => {
    for (const key of ["orphan", "duplicate", "flags"]) {
      const d = detail();
      if (key === "orphan") d.current_state.expense!.id = id(99);
      if (key === "duplicate")
        d.current_state.receipts = [0, 1].map(() => ({
          expense_id: d.original.expense_id,
          file_id: id(2),
          attached_at: "2026-12-05T12:00:00.123456Z",
        }));
      if (key === "flags") d.admission.native_controls = true;
      expect(() => parseReceiptProposal(d)).toThrow();
    }
  });
});

if (process.env.FAMILY_RECEIPT_COMMANDS_FIXTURE) {
  const wire = JSON.parse(
    readFileSync(process.env.FAMILY_RECEIPT_COMMANDS_FIXTURE, "utf8"),
  );
  describe("actual owned schema262 receipt command wire", () => {
    it("requires the complete synthetic SQL command qualification", () => {
      expect(wire.format).toBe("family.receipt-commands262-sql.v1");
      expect(wire.passed).toBe(true);
      expect(wire.checks).toBeGreaterThanOrEqual(52);
    });
    it("parses actual exact originals, observations and accepted outcome proof", async () => {
      const c = parseReceiptContext(wire.context),
        state = { ...c.scope },
        owner = {
          surface: "web" as const,
          source: () => "https://fixture.invalid",
          scope: () => state,
          assertCurrent: () => {},
        };
      const port = {
        context: vi.fn(async () => wire.context),
        save: vi.fn(async () => wire.ack),
        outcome: vi.fn(async () => wire.outcome),
      };
      const client = createReceiptCommandClient(port, owner),
        o = client.prepare(c, {
          operation_id: wire.original.operation_id,
          action: wire.original.action,
          publication: wire.original.publication,
        });
      expect(o.command).toEqual(wire.original);
      await expect(client.outcome(o)).resolves.toMatchObject({
        status: "committed",
      });
      await expect(client.save(o, c)).rejects.toThrow();
      expect(port.save).not.toHaveBeenCalled();
    });
    it("parses actual reviewer proof and recovers it without re-reviewing", async () => {
      const d = parseReceiptProposal(wire.proposal),
        owner = {
          surface: "web" as const,
          source: () => "https://fixture.invalid",
          scope: () => d.scope,
          assertCurrent: () => {},
        };
      const port = {
        detail: vi.fn(async () => wire.proposal),
        review: vi.fn(),
        outcome: vi.fn(async () => wire.review_outcome),
      };
      const client = createReceiptReviewClient(port, owner),
        o = client.prepare(d, {
          operation_id: wire.review_original.operation_id,
          accept: true,
          note: null,
        });
      expect(o.command).toEqual(wire.review_original);
      await expect(client.outcome(o)).resolves.toMatchObject({
        status: "committed",
        acknowledgement: wire.review_ack,
      });
      expect(port.review).not.toHaveBeenCalled();
    });
  });
}
