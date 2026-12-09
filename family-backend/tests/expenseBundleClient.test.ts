import { beforeEach, expect, it, vi } from "vitest";
import wire from "./expenseBundleSqlFixture.json";
import {
  parseExpenseBundleCommand,
  parseExpenseBundleContext,
  parseExpenseBundleOriginal,
  parseExpenseBundleProposal,
} from "../src/lib/costs/expenseBundle";
import {
  createExpenseBundleCommandClient,
  createExpenseBundleReviewClient,
  parseExpenseBundleContextQuery,
  parseExpenseBundleReviewOriginal,
} from "../src/lib/costs/expenseBundleClient";
import type { ExpenseClientOwner } from "../src/lib/costs/expenseCommandClient";
const sample = <K extends keyof typeof wire.fixtures>(key: K) =>
  structuredClone(wire.fixtures[key]);
const direct = () =>
  parseExpenseBundleCommand(sample("bundle_direct_original"));
const detail = () =>
  parseExpenseBundleProposal(sample("bundle_reviewer_detail"));
let scope = direct().scope,
  source = "http://127.0.0.1:58071",
  current = true;
let surface: "web" | "native" = "web";
const owner: ExpenseClientOwner = {
  source: () => source,
  scope: () => scope,
  assertCurrent: () => {
    if (!current) throw Error("Owner ended");
  },
  get surface() {
    return surface;
  },
};
const authorPort = { context: vi.fn(), save: vi.fn(), outcome: vi.fn() };
const reviewPort = { detail: vi.fn(), review: vi.fn(), outcome: vi.fn() };
const author = () => createExpenseBundleCommandClient(authorPort, owner);
const reviewer = () => createExpenseBundleReviewClient(reviewPort, owner);
function context() {
  const p = direct();
  return parseExpenseBundleContext({
    ...sample("bundle_context"),
    scope: p.scope,
    expense_id: p.expense_id,
    targets: p.targets,
    observation: p.observation,
    receipt_files: p.receipt_files,
    admission: { dispatch: true, native_controls: true },
  });
}
const original = () =>
  parseExpenseBundleOriginal({
    format: "family.expense-bundle-intent.v1",
    source_url: source,
    command: direct(),
  });
const query = () => ({
  trip_id: direct().scope.trip_id,
  expense_id: direct().expense_id,
  ...direct().targets,
  file_ids: direct().receipt_files.map((f) => f.file_id),
});
function observed() {
  return parseExpenseBundleProposal({
    ...detail(),
    admission: { dispatch: true, native_controls: true },
    native_controls: true,
  });
}
function reviewOriginal() {
  const p = observed();
  scope = p.scope;
  return reviewer().prepare(p, {
    operation_id: sample("bundle_approved_review").operation_id,
    accept: true,
    note: null,
  });
}
beforeEach(() => {
  scope = structuredClone(direct().scope);
  source = "http://127.0.0.1:58071";
  current = true;
  surface = "web";
  authorPort.context.mockReset().mockResolvedValue(context());
  authorPort.save.mockReset().mockResolvedValue(sample("bundle_direct_ack"));
  authorPort.outcome
    .mockReset()
    .mockResolvedValue(sample("bundle_direct_outcome"));
  reviewPort.detail.mockReset().mockResolvedValue(observed());
  reviewPort.review
    .mockReset()
    .mockResolvedValue(sample("bundle_approved_ack"));
  reviewPort.outcome
    .mockReset()
    .mockResolvedValue(sample("bundle_approved_outcome"));
});
it("captures the observed create as immutable data and binds actual SQL acceptance and recovery", async () => {
  const c = author(),
    ctx = await c.context(query());
  const p = c.prepare(ctx, {
    operation_id: direct().operation_id,
    publication: "direct",
    desired: direct().desired!,
  });
  expect(p).toEqual(original());
  expect(Object.isFrozen(p.command.receipt_files[0])).toBe(true);
  expect((await c.save(p, ctx)).status).toBe("committed");
  expect((await c.outcome(p)).acknowledgement).toEqual(
    sample("bundle_direct_ack"),
  );
  expect(authorPort.save).toHaveBeenCalledExactlyOnceWith(p.command);
});
it("keeps reviewer intent and the redacted author business separate", async () => {
  const p = reviewOriginal(),
    c = reviewer();
  expect(p.proposal.original).not.toHaveProperty("scope");
  expect(
    parseExpenseBundleReviewOriginal(JSON.parse(JSON.stringify(p))),
  ).toEqual(p);
  expect(await c.detail(scope.trip_id, p.command.proposal_id)).toEqual(
    observed(),
  );
  expect((await c.review(p, observed())).decision).toBe("approved");
  expect((await c.outcome(p)).status).toBe("committed");
});
it.each([
  "extra",
  "currency",
  "empty",
  "duplicate",
  "reverse",
  "target",
  "invalid",
  "many",
] as const)(
  "rejects malformed context query %s before any request",
  async (kind) => {
    const q = query();
    if (kind === "extra") Object.assign(q, { user_id: scope.user_id });
    if (kind === "currency") q.currency_code = "usd";
    if (kind === "empty") q.file_ids = [];
    if (kind === "duplicate") q.file_ids[1] = q.file_ids[0];
    if (kind === "reverse") q.file_ids.reverse();
    if (kind === "target") q.file_ids = [q.expense_id];
    if (kind === "invalid") q.file_ids = ["12"];
    if (kind === "many") q.file_ids = Array(129).fill(q.file_ids[0]);
    expect(() => parseExpenseBundleContextQuery(q)).toThrow();
    await expect(author().context(q)).rejects.toThrow();
    expect(authorPort.context).not.toHaveBeenCalled();
  },
);
it.each(["target", "currency", "reservation", "files", "account"] as const)(
  "refuses unrelated observed context %s",
  async (kind) => {
    const c = structuredClone(context());
    if (kind === "target") c.expense_id = crypto.randomUUID();
    if (kind === "currency") c.targets.currency_code = "EUR";
    if (kind === "reservation") c.targets.reservation_id = crypto.randomUUID();
    if (kind === "files") c.receipt_files = c.receipt_files.slice(0, 1);
    if (kind === "account") c.scope.person_id = crypto.randomUUID();
    authorPort.context.mockResolvedValue(c);
    await expect(author().context(query())).rejects.toThrow();
  },
);
it.each([
  "observation",
  "files",
  "authority",
  "dispatch",
  "native",
  "scope",
] as const)(
  "refuses substituted context or unqualified dispatch %s before save",
  async (kind) => {
    if (kind === "native") surface = "native";
    const c = structuredClone(context());
    if (kind === "observation") c.observation.pending_sha256 = "f".repeat(64);
    if (kind === "files") c.receipt_files[0].state_sha256 = "f".repeat(64);
    if (kind === "authority") c.authority.direct = false;
    if (kind === "dispatch") c.admission.dispatch = false;
    if (kind === "native") c.admission.native_controls = false;
    if (kind === "scope") c.scope.session_id = crypto.randomUUID();
    await expect(author().save(original(), c)).rejects.toThrow();
    expect(authorPort.save).not.toHaveBeenCalled();
  },
);
it.each(["author", "reviewer"] as const)(
  "permits successor %s inspection but never original dispatch",
  async (kind) => {
    const p = kind === "author" ? original() : reviewOriginal();
    scope = { ...scope, session_id: crypto.randomUUID() };
    if (kind === "author") {
      authorPort.outcome.mockResolvedValue({
        ...sample("bundle_direct_outcome"),
        current_scope: scope,
      });
      await expect(
        author().save(p as ReturnType<typeof original>, context()),
      ).rejects.toThrow();
      expect(
        (await author().outcome(p as ReturnType<typeof original>)).status,
      ).toBe("committed");
    } else {
      reviewPort.outcome.mockResolvedValue({
        ...sample("bundle_approved_outcome"),
        current_scope: scope,
      });
      await expect(
        reviewer().review(p as ReturnType<typeof reviewOriginal>, observed()),
      ).rejects.toThrow();
      expect(
        (await reviewer().outcome(p as ReturnType<typeof reviewOriginal>))
          .status,
      ).toBe("committed");
    }
    expect(authorPort.save).not.toHaveBeenCalled();
    expect(reviewPort.review).not.toHaveBeenCalled();
  },
);
it.each([
  "source",
  "user_id",
  "person_id",
  "family_id",
  "trip_id",
  "surface",
  "owner",
] as const)(
  "fences a successful or failed reply after %s drift",
  async (kind) => {
    for (const failed of [false, true]) {
      scope = structuredClone(direct().scope);
      source = "http://127.0.0.1:58071";
      current = true;
      surface = "web";
      const p = original(),
        c = author();
      authorPort.save.mockImplementationOnce(async () => {
        if (kind === "source") source = "https://other.invalid";
        else if (kind === "surface") surface = "native";
        else if (kind === "owner") current = false;
        else scope = { ...scope, [kind]: crypto.randomUUID() };
        if (failed) throw Error("Old response");
        return sample("bundle_direct_ack");
      });
      await expect(c.save(p, context())).rejects.not.toThrow("Old response");
    }
  },
);
it.each(["author", "reviewer"] as const)(
  "never dispatches or deletes uploads on unknown %s outcome",
  async (kind) => {
    if (kind === "author") {
      const p = original();
      authorPort.outcome.mockResolvedValue({
        ...sample("bundle_direct_outcome"),
        acknowledgement: null,
        status: "unknown",
      });
      expect((await author().outcome(p)).status).toBe("unknown");
    } else {
      const p = reviewOriginal();
      reviewPort.outcome.mockResolvedValue({
        ...sample("bundle_approved_outcome"),
        acknowledgement: null,
        status: "unknown",
      });
      expect((await reviewer().outcome(p)).status).toBe("unknown");
    }
    expect(authorPort.save).not.toHaveBeenCalled();
    expect(reviewPort.review).not.toHaveBeenCalled();
  },
);
it.each(["author", "reviewer"] as const)(
  "freezes %s inputs before an awaited call",
  async (kind) => {
    if (kind === "author") {
      const q = query(),
        expected = structuredClone(q);
      const pending = author().context(q);
      q.file_ids.pop();
      await pending;
      expect(authorPort.context).toHaveBeenCalledExactlyOnceWith(expected);
    } else {
      const p = reviewOriginal(),
        raw = JSON.parse(JSON.stringify(p)),
        expected = structuredClone(raw.command);
      const pending = reviewer().review(raw, observed());
      raw.command.note = "changed";
      await pending;
      expect(reviewPort.review).toHaveBeenCalledExactlyOnceWith(expected);
    }
  },
);
it.each(["dispatch", "authority", "observation", "business", "actor"] as const)(
  "refuses stale reviewer admission or proposal substitution %s",
  async (kind) => {
    const p = reviewOriginal(),
      d = structuredClone(observed());
    if (kind === "dispatch") d.admission.dispatch = false;
    if (kind === "authority") d.can_review = false;
    if (kind === "observation") d.command_sha256 = "f".repeat(64);
    if (kind === "business")
      d.original.receipt_files[0].state_sha256 = "f".repeat(64);
    if (kind === "actor") d.author_person_id = crypto.randomUUID();
    await expect(reviewer().review(p, d)).rejects.toThrow();
    expect(reviewPort.review).not.toHaveBeenCalled();
  },
);
it("preserves a lost acceptance without automatic retry", async () => {
  const p = original(),
    error = Error("Lost reply");
  authorPort.save.mockRejectedValue(error);
  await expect(author().save(p, context())).rejects.toBe(error);
  expect(authorPort.save).toHaveBeenCalledOnce();
  expect(authorPort.outcome).not.toHaveBeenCalled();
  expect(p).toEqual(original());
});
