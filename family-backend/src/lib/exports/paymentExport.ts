import { SETTLEMENT_GOVERNANCE_EXPORT_POLICY } from "./settlementGovernanceExport";
import { PAYMENT_GOVERNANCE_EXPORT_POLICY } from "./paymentGovernanceExport";
import { SETTLEMENT_EXPORT_POLICY } from "./settlementHistoryExport";
import { PAYMENT_HISTORY_POLICY } from "./paymentHistoryExport";
import { expenseId, expenseIdentity } from "../costs/expenseContract";
import { boundedMinor } from "../costs/exactMoney";
import { sameExpenseFxRate } from "../costs/expenseFxSnapshot";
import { parseExactPaymentState } from "../costs/settlementSnapshot";
import { parseFxExportQuote } from "./fxExport";
type Row = Record<string, unknown>;
export const PAYMENT_EXPORT_TABLES = ["trip_payment_versions_v1"] as const;
export const PAYMENT_EXPORT_POLICY = Object.freeze({
  format: "family.payment-export-policy.v1",
  mode: "preserve_only",
  payment_command_history: "not_installed",
  replay_allowed: false,
});
function check(value: unknown): asserts value {
  if (!value) throw Error("Invalid lossless payment export evidence");
}
function object(value: unknown): Row {
  check(value && typeof value === "object" && !Array.isArray(value));
  return value as Row;
}
function fields(value: unknown, keys: string): Row {
  const r = object(value);
  check(Object.keys(r).sort().join(",") === keys.split(" ").sort().join(","));
  return r;
}
function rows(value: unknown): Row[] {
  check(Array.isArray(value));
  return value.map(object);
}
const same = (a: unknown, b: unknown) =>
  expenseIdentity(a) === expenseIdentity(b);
/** Canonical published payment state. Format6 is state-only; format7 adds a
 * separately validated original/effect graph. Neither grants restore or replay. */
export function checkedPaymentExportGraph(snapshot: Row, trips: Set<string>) {
  check(
    (snapshot.schema_version === 6 &&
      snapshot.financial_format === "family.financial-export.v5" &&
      same(snapshot.payment_restore_policy, PAYMENT_EXPORT_POLICY)) ||
      (snapshot.schema_version === 7 &&
        snapshot.financial_format === "family.financial-export.v6" &&
        same(snapshot.payment_restore_policy, PAYMENT_HISTORY_POLICY)) ||
      (snapshot.schema_version === 8 &&
        snapshot.financial_format === "family.financial-export.v7" &&
        same(snapshot.payment_restore_policy, SETTLEMENT_EXPORT_POLICY)) ||
      (snapshot.schema_version === 9 &&
        snapshot.financial_format === "family.financial-export.v8" &&
        same(
          snapshot.payment_restore_policy,
          PAYMENT_GOVERNANCE_EXPORT_POLICY,
        )) ||
      (snapshot.schema_version === 10 &&
        snapshot.financial_format === "family.financial-export.v9" &&
        same(
          snapshot.payment_restore_policy,
          SETTLEMENT_GOVERNANCE_EXPORT_POLICY,
        )),
  );
  const t = object(snapshot.tables),
    parents = rows(t.trip_expense_settlements),
    versions = rows(t.trip_payment_versions_v1),
    people = rows(t.people);
  const peopleById = new Map(people.map((p) => [expenseId(p.id), p]));
  check(peopleById.size === people.length);
  const person = (id: unknown) => {
    const p = peopleById.get(expenseId(id));
    check(p && p.family_id === snapshot.family_id);
  };
  const generations = new Map<string, bigint>();
  for (const v of versions) {
    fields(v, "trip_id revision");
    const trip = expenseId(v.trip_id);
    check(trips.has(trip) && !generations.has(trip));
    const revision = boundedMinor(v.revision);
    check(revision >= 0n);
    generations.set(trip, revision);
  }
  const quotes = new Map(
    rows(t.expense_fx_provider_quotes_v1).map((q) => {
      const parsed = parseFxExportQuote(q);
      return [parsed.quote_id as string, parsed] as const;
    }),
  );
  check(quotes.size === rows(t.expense_fx_provider_quotes_v1).length);
  const quoteIds = new Set<string>(),
    seen = new Set<string>();
  const payments = parents.map((raw) => {
    const r = fields(
      raw,
      "id trip_id from_person_id to_person_id amount currency_code exchange_rate created_by_person_id created_at currency_minor_unit amount_minor payment_revision settled_on note fx_kind fx_target_currency_code fx_target_minor_unit fx_effective_at fx_provider_quote_id fx_recorded_at fx_recorded_by_person_id",
    );
    const trip = expenseId(r.trip_id);
    check(trips.has(trip));
    let provenance: Row = { kind: r.fx_kind };
    if (r.fx_kind === "manual") provenance.effective_at = r.fx_effective_at;
    else if (r.fx_kind === "provider") {
      const q = quotes.get(expenseId(r.fx_provider_quote_id));
      check(q);
      const { source: _source, target: _target, rate: _rate, ...metadata } = q;
      provenance = { ...provenance, ...metadata };
    }
    const known = r.fx_kind !== "legacy_unknown";
    const p = parseExactPaymentState({
      format: "family.payment-state.v1",
      id: r.id,
      trip_id: trip,
      revision: r.payment_revision,
      from_person_id: r.from_person_id,
      to_person_id: r.to_person_id,
      source: {
        currency_code: r.currency_code,
        minor_unit: r.currency_minor_unit,
        amount: r.amount,
        amount_minor: r.amount_minor,
      },
      fx: {
        rate: r.exchange_rate,
        direction: known ? "target_per_source" : null,
        target: known
          ? {
              currency_code: r.fx_target_currency_code,
              minor_unit: r.fx_target_minor_unit,
            }
          : null,
        provenance,
        recorded_at: r.fx_recorded_at,
        recorded_by_person_id: r.fx_recorded_by_person_id,
      },
      settled_on: r.settled_on,
      note: r.note,
      created_at: r.created_at,
      created_by_person_id: r.created_by_person_id,
    });
    check(!seen.has(p.id));
    seen.add(p.id);
    person(p.from_person_id);
    person(p.to_person_id);
    if (p.created_by_person_id !== null) person(p.created_by_person_id);
    const generation = generations.get(trip);
    check(
      generation !== undefined && generation >= boundedMinor(p.revision) - 1n,
    );
    const f = p.fx,
      origin = f.provenance;
    if (origin.kind === "legacy_unknown")
      check(
        r.fx_target_currency_code === null &&
          r.fx_target_minor_unit === null &&
          r.fx_effective_at === null &&
          r.fx_provider_quote_id === null,
      );
    else {
      check(generation > 0n && f.target !== null);
      person(f.recorded_by_person_id);
      check(
        r.fx_effective_at ===
          (origin.kind === "manual" ? origin.effective_at : null) &&
          r.fx_provider_quote_id ===
            (origin.kind === "provider" ? origin.quote_id : null),
      );
      if (origin.kind === "provider") {
        const q = quotes.get(origin.quote_id);
        check(
          q && p.source.currency_code !== null && p.source.minor_unit !== null,
        );
        check(
          same(q.source, {
            currency_code: p.source.currency_code,
            minor_unit: p.source.minor_unit,
          }) &&
            same(q.target, f.target) &&
            sameExpenseFxRate(q.rate as string, f.rate) &&
            q.provider_key === origin.provider_key &&
            q.provider_reference === origin.provider_reference &&
            q.quoted_at === origin.quoted_at &&
            q.observed_at === origin.observed_at &&
            q.payload_sha256 === origin.payload_sha256,
        );
        quoteIds.add(origin.quote_id);
      }
    }
    return p;
  });
  return { payments, versions, quoteIds: Object.freeze([...quoteIds].sort()) };
}
