import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import reference from "./expenseFxObservationSqlFixture.json";
import {
  assertExpenseFxDraftCurrent,
  createExpenseFxContextReader,
  parseExpenseFxContext,
  parseExpenseFxDraft,
  parseExpenseFxSelection,
} from "../src/lib/costs/expenseFxObservation";
const records: typeof reference.records = process.env
  .FAMILY_FX_OBSERVATION_SQL_FIXTURE
  ? JSON.parse(
      readFileSync(process.env.FAMILY_FX_OBSERVATION_SQL_FIXTURE, "utf8"),
    ).records
  : reference.records;
const id = (n: number) =>
  "fc269000-0000-4000-8000-" + n.toString(16).padStart(12, "0");
const sample = () => structuredClone(records.manual_context) as any;
function draft(context = sample()) {
  return parseExpenseFxDraft({
    format: "family.expense-fx-draft.v1",
    source_url: "https://fixture.invalid",
    operation_id: id(88),
    publication: "direct",
    context,
  });
}
function setup(value = sample()) {
  const current = {
    scope: structuredClone(value.money.scope),
    source: "https://fixture.invalid",
    surface: "web",
    active: true,
  };
  const port = vi.fn(async (_query: unknown) => structuredClone(value));
  const read = createExpenseFxContextReader(port, {
    source: () => current.source,
    scope: () => current.scope,
    assertCurrent: () => {
      if (!current.active) throw Error("Disposed");
    },
    get surface() {
      return current.surface as "web" | "native";
    },
  });
  const query = {
    trip_id: value.money.scope.trip_id,
    expense_id: value.money.expense_id,
    desired: value.desired,
    selection: value.selection,
    file_ids: value.receipt_files.map((x: any) => x.file_id),
  };
  return { current, port, read, query, value };
}
describe("observed FX input and retained preparation", () => {
  it.each([
    "manual_context",
    "identity_context",
    "provider_context",
    "legacy_context",
    "preserve_context",
    "receipts_context",
  ] as const)("accepts the actual PostgreSQL %s", (name) => {
    const c = parseExpenseFxContext(records[name]);
    expect(c).toEqual(records[name]);
    expect(Object.isFrozen(c.selection)).toBe(true);
  });
  it("preserves historical USD while exposing current GBP as a separate target", () => {
    const c = parseExpenseFxContext(records.preserve_context);
    expect(c.fx_state?.target?.currency_code).toBe("USD");
    expect(c.fx_targets.trip_target?.currency_code).toBe("GBP");
    expect(
      parseExpenseFxContext(records.legacy_context).fx_state?.provenance.kind,
    ).toBe("legacy_unknown");
  });
  it("retains the complete observed original without offering a dispatch method", () => {
    const d = draft();
    expect(Object.isFrozen(d.context.desired)).toBe(true);
    expect(d.context.admission.commands).toBe(false);
    expect(() =>
      assertExpenseFxDraftCurrent(d, parseExpenseFxContext(sample())),
    ).not.toThrow();
    expect((d as any).save).toBeUndefined();
  });
  it.each(["FXrevision", "Trip", "receiptABA", "target", "scope"])(
    "refuses changed %s on explicit recovery comparison",
    (kind) => {
      const c = structuredClone(records.preserve_context) as any,
        d = draft(c);
      if (kind === "FXrevision")
        c.fx_state.revision = (BigInt(c.fx_state.revision) + 1n).toString();
      if (kind === "Trip") c.money.observation.trip_revision++;
      if (kind === "receiptABA") c.observation.receipts_sha256 = "b".repeat(64);
      if (kind === "target") c.fx_targets.trip_target.currency_code = "JPY";
      if (kind === "scope") c.money.scope.session_id = id(90);
      expect(() =>
        assertExpenseFxDraftCurrent(d, parseExpenseFxContext(c)),
      ).toThrow();
    },
  );
  it.each([
    "incomplete",
    "numericRate",
    "reversePair",
    "fakeProvider",
    "extraTime",
    "badDate",
    "newUnknown",
    "badIdentity",
  ])("refuses malformed %s selection", (kind) => {
    const c = sample(),
      s = c.selection;
    if (kind === "incomplete") delete s.target;
    if (kind === "numericRate") s.rate = 1.25;
    if (kind === "reversePair") s.provenance = { kind: "identity" };
    if (kind === "fakeProvider")
      s.provenance = { kind: "provider", provider_key: "claimed-brand" };
    if (kind === "extraTime")
      s.provenance.observed_at = "2026-12-05T00:00:00.000000Z";
    if (kind === "badDate")
      s.provenance.effective_at = "2026-02-30T00:00:00.000000Z";
    if (kind === "newUnknown") s.provenance = { kind: "legacy_unknown" };
    if (kind === "badIdentity") {
      s.source = structuredClone(s.target);
      s.provenance = { kind: "identity" };
    }
    expect(() => parseExpenseFxSelection(s)).toThrow();
  });
  it.each([
    "extra",
    "wrongRate",
    "wrongSource",
    "wrongTarget",
    "floatMinor",
    "forgedQuote",
    "missingQuote",
    "foreignFx",
    "partialFx",
    "duplicateReceipt",
    "receiptOrder",
    "open",
  ])("refuses inconsistent %s context", (kind) => {
    const c = (
      ["forgedQuote", "missingQuote"].includes(kind)
        ? structuredClone(records.provider_context)
        : kind === "foreignFx" || kind === "partialFx"
          ? structuredClone(records.legacy_context)
          : kind === "duplicateReceipt" || kind === "receiptOrder"
            ? structuredClone(records.receipts_context)
            : sample()
    ) as any;
    if (kind === "extra") c.extra = true;
    if (kind === "wrongRate") c.desired.exchange_rate = "2";
    if (kind === "wrongSource") c.selection.source.currency_code = "JPY";
    if (kind === "wrongTarget") c.selection.target.currency_code = "GBP";
    if (kind === "floatMinor") c.selection.source.minor_unit = 1.5;
    if (kind === "forgedQuote") c.fx_targets.provider_quote.quote_id = id(99);
    if (kind === "missingQuote") c.fx_targets.provider_quote = null;
    if (kind === "foreignFx") c.fx_state.expense_id = id(99);
    if (kind === "partialFx") c.fx_state = null;
    if (kind === "duplicateReceipt") c.receipt_files[1] = c.receipt_files[0];
    if (kind === "receiptOrder") c.receipt_files.reverse();
    if (kind === "open") c.admission.commands = true;
    expect(() => parseExpenseFxContext(c)).toThrow();
  });
  it("rejects draft source credentials and unavailable publication authority", () => {
    const d = structuredClone(draft());
    d.source_url = "https://user:secret@fixture.invalid";
    expect(() => parseExpenseFxDraft(d)).toThrow();
    const c = sample();
    c.money.authority.direct = false;
    expect(() => draft(c)).toThrow();
  });
  it("reads a bound context while preserving the exact submitted inputs", async () => {
    const t = setup();
    const result = await t.read(t.query);
    expect(result).toEqual(t.value);
    expect(t.port).toHaveBeenCalledWith(t.query);
  });
  it.each([
    "duplicateFiles",
    "malformedDesired",
    "badSelection",
    "badScope",
    "badSource",
  ])("refuses %s before an authenticated request", async (kind) => {
    const t = setup(structuredClone(records.receipts_context));
    if (kind === "duplicateFiles")
      t.query.file_ids = [t.query.file_ids[0], t.query.file_ids[0]];
    if (kind === "malformedDesired") t.query.desired.total = 1;
    if (kind === "badSelection") delete t.query.selection.target;
    if (kind === "badScope") t.current.scope.session_id = "invalid";
    if (kind === "badSource")
      t.current.source = "https://person:credential@fixture.invalid";
    await expect(t.read(t.query)).rejects.toThrow();
    expect(t.port).not.toHaveBeenCalled();
  });
  it.each(["source", "session", "surface", "disposed"])(
    "fences pending %s changes",
    async (kind) => {
      const t = setup();
      let release!: (v: unknown) => void;
      t.port.mockImplementation(
        () =>
          new Promise((resolve) => {
            release = resolve;
          }),
      );
      const pending = t.read(t.query);
      if (kind === "source") t.current.source = "https://other.invalid";
      if (kind === "session") t.current.scope.session_id = id(99);
      if (kind === "surface") t.current.surface = "native";
      if (kind === "disposed") t.current.active = false;
      release(t.value);
      await expect(pending).rejects.toThrow();
    },
  );
  it("does not accept a response for another desired original", async () => {
    const t = setup();
    const changed = sample();
    changed.desired.name = "Another original";
    t.port.mockResolvedValue(changed);
    await expect(t.read(t.query)).rejects.toThrow();
  });
});
