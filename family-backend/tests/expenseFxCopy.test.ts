import { readFileSync } from "node:fs";
import { describe, it, expect } from "vitest";
import fixture from "./expenseFxCopySqlFixture.json";
import { parseTripFxCopyOutcome } from "../src/lib/costs/expenseFxCopy";
const records: typeof fixture.records = process.env.FAMILY_FX_COPY_SQL_FIXTURE
  ? JSON.parse(readFileSync(process.env.FAMILY_FX_COPY_SQL_FIXTURE, "utf8"))
      .records
  : fixture.records;
const sample = () => structuredClone(records.copy_outcome) as any;
const id = "fc272000-0000-4000-8000-000000000099";
describe("frozen FX copy provenance", () => {
  it.each([
    "copy_outcome",
    "successor_outcome",
    "precision_outcome",
    "empty_outcome",
    "legacy_outcome",
  ] as const)("reads actual SQL %s", (key) => {
    const parsed = parseTripFxCopyOutcome(records[key]);
    expect(parsed).toEqual(records[key]);
    expect(Object.isFrozen(parsed.origins)).toBe(true);
    expect((parsed as any).replay).toBeUndefined();
  });
  it("retains the source quote while leaving the fresh estimate conversion unconfirmed", () => {
    const o = parseTripFxCopyOutcome(sample()).origins[0];
    expect(o.source_fx.provenance.kind).toBe("provider");
    expect(o.source_fx.target?.currency_code).toBe("USD");
    expect(o.template_fx.provenance.kind).toBe("legacy_unknown");
    expect(o.template_fx.target).toBe(null);
    expect(o.template_money.total_minor).toBe("9007199254740993");
  });
  it("keeps frozen source precision distinct from the new exact planning price", () => {
    const o = parseTripFxCopyOutcome(records.precision_outcome).origins[0];
    expect(o.source_fx.source.minor_unit).toBe(2);
    expect(o.template_fx.source.minor_unit).toBe(3);
    expect(o.template_money.total_minor).toBe("90071992547409930");
  });
  it.each([
    "extra",
    "format",
    "scope",
    "operation",
    "destination",
    "author",
    "policy",
    "count",
    "admission",
    "duplicateSource",
    "duplicateDestination",
    "missingFx",
    "sourceExpense",
    "sourceTrip",
    "templateExpense",
    "templateTrip",
    "sourceRate",
    "templateRate",
    "templateUnit",
    "confirmedTemplate",
    "moneyId",
    "moneyTrip",
    "moneyAuthor",
    "allocations",
    "revision",
    "hash",
  ])("refuses malformed or unrelated %s provenance", (kind) => {
    const s = sample(),
      o = s.origins[0];
    if (kind === "extra") s.dispatch = true;
    if (kind === "format") s.format = "family.trip-copy.v1";
    if (kind === "scope") s.scope.trip_id = id;
    if (kind === "operation") s.operation_id = id;
    if (kind === "destination") s.receipt.trip_id = s.source_trip_id;
    if (kind === "author") s.receipt.proposed_by_person_id = id;
    if (kind === "policy")
      s.receipt.financial.fx_policy = "current_provider_quote";
    if (kind === "count") s.receipt.financial.origin_count = 0;
    if (kind === "admission") s.admission.commands = true;
    if (kind === "duplicateSource") {
      s.origins.push(structuredClone(o));
      s.receipt.financial.origin_count = 2;
    }
    if (kind === "duplicateDestination") {
      const v = structuredClone(o);
      v.source_expense_id = id;
      v.source_fx.expense_id = id;
      s.origins.push(v);
      s.origins.sort((a: any, b: any) =>
        a.source_expense_id.localeCompare(b.source_expense_id),
      );
      s.receipt.financial.origin_count = 2;
    }
    if (kind === "missingFx") delete o.source_fx;
    if (kind === "sourceExpense") o.source_fx.expense_id = id;
    if (kind === "sourceTrip") o.source_fx.trip_id = id;
    if (kind === "templateExpense") o.template_fx.expense_id = id;
    if (kind === "templateTrip") o.template_fx.trip_id = id;
    if (kind === "sourceRate") o.source_fx.rate = "1.5";
    if (kind === "templateRate") o.template_fx.rate = "1.5";
    if (kind === "templateUnit") o.template_fx.source.minor_unit = 3;
    if (kind === "confirmedTemplate")
      o.template_fx = structuredClone(o.source_fx);
    if (kind === "moneyId") o.template_money.id = id;
    if (kind === "moneyTrip") o.template_money.trip_id = id;
    if (kind === "moneyAuthor") o.template_money.created_by_person_id = id;
    if (kind === "allocations") o.template_money.split_mode = "equal";
    if (kind === "revision") o.source_expense_revision = "0";
    if (kind === "hash") o.source_fx_sha256 = "claimed";
    expect(() => parseTripFxCopyOutcome(s)).toThrow();
  });
});
