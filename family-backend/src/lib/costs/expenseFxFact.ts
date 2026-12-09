import { boundedMinor, currencyUnit, recordedRate } from "./exactMoney";
import { expenseId } from "./expenseContract";

type Currency = Readonly<{ currency_code: string; minor_unit: number }>;
type Base = {
  format: "family.expense-fx-fact.v1";
  expense_id: string;
  trip_id: string;
  revision: string;
  source: Currency;
  recorded_at: string;
};
export type ExpenseFxFact = Readonly<
  Base &
    (
      | {
          rate: string | null;
          direction: null;
          target: null;
          provenance: { kind: "legacy_unknown" };
          recorded_by_person_id: null;
        }
      | {
          rate: string;
          direction: "target_per_source";
          target: Currency;
          recorded_by_person_id: string;
          provenance:
            | { kind: "identity" }
            | { kind: "manual"; effective_at: string | null }
            | {
                kind: "provider";
                quote_id: string;
                provider_key: string;
                provider_reference: string | null;
                quoted_at: string;
                observed_at: string;
                payload_sha256: string;
              };
        }
    )
>;
function requireValue(ok: unknown): asserts ok {
  if (!ok) throw Error("Incomplete or invalid frozen expense FX fact");
}
function record(value: unknown, names: string): Record<string, unknown> {
  requireValue(value && typeof value === "object" && !Array.isArray(value));
  const r = value as Record<string, unknown>,
    keys = names.split(" ");
  requireValue(
    Object.keys(r).length === keys.length &&
      keys.every((k) => Object.prototype.hasOwnProperty.call(r, k)),
  );
  return r;
}
function currency(value: unknown): Currency {
  const r = record(value, "currency_code minor_unit");
  requireValue(
    typeof r.currency_code === "string" && /^[A-Z]{3}$/.test(r.currency_code),
  );
  currencyUnit(r.minor_unit);
  return r as Currency;
}
function stamp(value: unknown) {
  requireValue(
    typeof value === "string" &&
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(value) &&
      +value.slice(0, 4) > 0,
  );
  const n = Date.parse(value);
  requireValue(
    Number.isFinite(n) &&
      new Date(n).toISOString().slice(0, 19) === value.slice(0, 19),
  );
}
function freeze<T>(value: T): T {
  if (value && typeof value === "object") {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}
/** Private SQL descriptor only: validation conveys no authority to apply a provider quote. */
export function parseExpenseFxFact(value: unknown): ExpenseFxFact {
  const r = record(
    value,
    "format expense_id trip_id revision source rate direction target provenance recorded_at recorded_by_person_id",
  );
  requireValue(r.format === "family.expense-fx-fact.v1");
  expenseId(r.expense_id);
  expenseId(r.trip_id);
  requireValue(boundedMinor(r.revision) > 0n);
  const source = currency(r.source);
  stamp(r.recorded_at);
  requireValue(
    r.provenance &&
      typeof r.provenance === "object" &&
      !Array.isArray(r.provenance),
  );
  const kind = (r.provenance as Record<string, unknown>).kind;
  if (kind === "legacy_unknown") {
    record(r.provenance, "kind");
    requireValue(
      r.direction === null &&
        r.target === null &&
        r.recorded_by_person_id === null,
    );
    // Preserve the observed legacy value (including NULL or invalid numeric text),
    // without treating it as a usable rate or inferring a historical target.
    requireValue(
      r.rate === null || (typeof r.rate === "string" && r.rate.length <= 128),
    );
  } else {
    requireValue(r.direction === "target_per_source");
    recordedRate(r.rate);
    expenseId(r.recorded_by_person_id);
    const target = currency(r.target);
    if (kind === "identity") {
      record(r.provenance, "kind");
      requireValue(
        source.currency_code === target.currency_code &&
          source.minor_unit === target.minor_unit &&
          rateUnits(r.rate as string) === 100000000n,
      );
    } else if (kind === "manual") {
      const p = record(r.provenance, "kind effective_at");
      requireValue(source.currency_code !== target.currency_code);
      if (p.effective_at !== null) stamp(p.effective_at);
    } else if (kind === "provider") {
      const p = record(
        r.provenance,
        "kind quote_id provider_key provider_reference quoted_at observed_at payload_sha256",
      );
      requireValue(source.currency_code !== target.currency_code);
      expenseId(p.quote_id);
      stamp(p.quoted_at);
      stamp(p.observed_at);
      requireValue(
        typeof p.provider_key === "string" &&
          p.provider_key.length > 0 &&
          p.provider_key.length <= 128 &&
          p.provider_key.trim() === p.provider_key,
      );
      requireValue(
        p.provider_reference === null ||
          (typeof p.provider_reference === "string" &&
            p.provider_reference.length > 0 &&
            p.provider_reference.length <= 512),
      );
      requireValue(
        typeof p.payload_sha256 === "string" &&
          /^[a-f0-9]{64}$/.test(p.payload_sha256),
      );
    } else requireValue(false);
  }
  return freeze(structuredClone(r) as ExpenseFxFact);
}
function rateUnits(rate: string): bigint {
  recordedRate(rate);
  const [whole, fraction = ""] = rate.split(".");
  return BigInt(whole + fraction.slice(0, 8).padEnd(8, "0"));
}
/** Historical target-labelled money; integer arithmetic, one rounding, signed ties away from zero. */
export function convertExpenseFxMinor(amount: string, value: ExpenseFxFact) {
  const fact = parseExpenseFxFact(value);
  if (
    fact.provenance.kind === "legacy_unknown" ||
    fact.target === null ||
    fact.rate === null
  )
    throw Error("Historical FX target and provenance are unknown");
  return calculateExpenseFxMinor(amount, fact.source, fact.target, fact.rate);
}
/** Draft arithmetic only. This does not create a historical fact or attest provenance. */
export function calculateExpenseFxMinor(
  amount: string,
  sourceValue: Currency,
  targetValue: Currency,
  rate: string,
) {
  const source = currency(sourceValue),
    target = currency(targetValue);
  const numerator =
    boundedMinor(amount) * rateUnits(rate) * 10n ** BigInt(target.minor_unit);
  const denominator = 100000000n * 10n ** BigInt(source.minor_unit);
  const absolute = numerator < 0n ? -numerator : numerator;
  const rounded = (absolute * 2n + denominator) / (2n * denominator);
  const converted = (numerator < 0n ? -rounded : rounded).toString();
  boundedMinor(converted);
  return Object.freeze({
    ...target,
    amount_minor: converted,
    rounding: "half_away_from_zero" as const,
  });
}
