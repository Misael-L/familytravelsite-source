import { SETTLEMENT_GOVERNANCE_EXPORT_POLICY } from "./settlementGovernanceExport";
import { PAYMENT_GOVERNANCE_EXPORT_POLICY } from "./paymentGovernanceExport";
import { SETTLEMENT_EXPORT_POLICY } from "./settlementHistoryExport";
import { expenseId } from "../costs/expenseContract";
import { boundedMinor } from "../costs/exactMoney";
import {
  parsePaymentCommand,
  parsePaymentAck,
  samePaymentValue,
} from "../costs/paymentCommand";
import { sameExpenseFxRate } from "../costs/expenseFxSnapshot";
import { parseFxExportQuote } from "./fxExport";
type Row = Record<string, any>;
export const PAYMENT_HISTORY_TABLES = [
  "payment_operations_v1",
  "payment_effects_v1",
  "payment_operation_people_v1",
] as const;
export const PAYMENT_HISTORY_POLICY = Object.freeze({
  format: "family.payment-export-policy.v2",
  mode: "preserve_only",
  payment_command_history: "requester_owned_with_published_effects",
  replay_allowed: false,
});
function check(v: unknown): asserts v {
  if (!v) throw Error("Invalid retained payment export history");
}
function fields(v: unknown, keys: string): Row {
  check(v && typeof v === "object" && !Array.isArray(v));
  const r = v as Row;
  check(Object.keys(r).sort().join(",") === keys.split(" ").sort().join(","));
  return r;
}
function rows(v: unknown): Row[] {
  check(Array.isArray(v));
  check(v.every((x) => x && typeof x === "object" && !Array.isArray(x)));
  return v as Row[];
}
function stamp(v: unknown) {
  check(
    typeof v === "string" &&
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(v) &&
      +v.slice(0, 4) > 0 &&
      Number.isFinite(Date.parse(v)) &&
      new Date(v).toISOString().slice(0, 19) === v.slice(0, 19),
  );
}
/** Published effects are immutable history; other authors' originals and sign-in
 * identities remain private. Cancelled originals preserve attempted input only. */
export function checkedPaymentHistoryExportGraph(
  snapshot: Row,
  trips: Set<string>,
) {
  check(
    (snapshot.schema_version === 7 &&
      snapshot.financial_format === "family.financial-export.v6" &&
      samePaymentValue(
        snapshot.payment_restore_policy,
        PAYMENT_HISTORY_POLICY,
      )) ||
      (snapshot.schema_version === 8 &&
        snapshot.financial_format === "family.financial-export.v7" &&
        samePaymentValue(
          snapshot.payment_restore_policy,
          SETTLEMENT_EXPORT_POLICY,
        )) ||
      (snapshot.schema_version === 9 &&
        snapshot.financial_format === "family.financial-export.v8" &&
        samePaymentValue(
          snapshot.payment_restore_policy,
          PAYMENT_GOVERNANCE_EXPORT_POLICY,
        )) ||
      (snapshot.schema_version === 10 &&
        snapshot.financial_format === "family.financial-export.v9" &&
        samePaymentValue(
          snapshot.payment_restore_policy,
          SETTLEMENT_GOVERNANCE_EXPORT_POLICY,
        )),
  );
  const t = snapshot.tables,
    operations = rows(t.payment_operations_v1),
    effects = rows(t.payment_effects_v1),
    references = rows(t.payment_operation_people_v1),
    people = new Map(rows(t.people).map((p) => [expenseId(p.id), p]));
  const person = (id: unknown) => {
    const p = people.get(expenseId(id));
    check(p && p.family_id === snapshot.family_id);
  };
  const quotes = new Map(
      rows(t.expense_fx_provider_quotes_v1).map((q) => {
        const p = parseFxExportQuote(q);
        return [p.quote_id as string, p] as const;
      }),
    ),
    quoteIds = new Set<string>();
  const generations = new Map(
    rows(t.trip_payment_versions_v1).map((v) => [
      expenseId(v.trip_id),
      boundedMinor(v.revision),
    ]),
  );
  const usedPeople = new Map<string, Set<string>>(),
    published = new Map<string, Row>();
  for (const e of effects) {
    fields(e, "id trip_id actor_person_id acknowledgement recorded_at");
    const id = expenseId(e.id);
    check(!published.has(id) && trips.has(expenseId(e.trip_id)));
    person(e.actor_person_id);
    stamp(e.recorded_at);
    const a = parsePaymentAck(e.acknowledgement);
    check(a.trip_id === e.trip_id);
    check(
      generations.has(e.trip_id) &&
        (generations.get(e.trip_id) ?? 0n) >=
          boundedMinor(a.payment_collection_revision_after),
    );
    const refs = new Set<string>([e.actor_person_id]);
    for (const p of [a.state_before, a.state_after])
      if (p) {
        for (const id of [
          p.from_person_id,
          p.to_person_id,
          p.created_by_person_id,
          p.fx.recorded_by_person_id,
        ])
          if (id !== null) {
            person(id);
            refs.add(id);
          }
        const f = p.fx.provenance;
        if (f.kind === "provider") {
          const q = quotes.get(f.quote_id);
          check(
            q &&
              samePaymentValue(q.source, {
                currency_code: p.source.currency_code,
                minor_unit: p.source.minor_unit,
              }) &&
              samePaymentValue(q.target, p.fx.target) &&
              sameExpenseFxRate(q.rate as string, p.fx.rate),
          );
          const { source: _, target: __, rate: ___, ...metadata } = q;
          check(samePaymentValue(metadata, (({ kind, ...rest }) => rest)(f)));
          quoteIds.add(f.quote_id);
        }
      }
    usedPeople.set(id, refs);
    published.set(id, e);
  }
  const seen = new Set<string>();
  for (const op of operations) {
    fields(
      op,
      "id trip_id family_id actor_user_id actor_person_id operation_id original_session_id payment_id command request_sha256 status acknowledgement recorded_at",
    );
    const id = expenseId(op.id),
      c = parsePaymentCommand(op.command);
    check(!seen.has(id) && trips.has(expenseId(op.trip_id)));
    seen.add(id);
    check(
      op.family_id === snapshot.family_id &&
        op.actor_user_id === snapshot.requester_user_id &&
        op.actor_person_id === snapshot.requester_person_id,
    );
    person(op.actor_person_id);
    stamp(op.recorded_at);
    check(
      typeof op.request_sha256 === "string" &&
        /^[a-f0-9]{64}$/.test(op.request_sha256),
    );
    check(
      c.operation_id === op.operation_id &&
        c.payment_id === op.payment_id &&
        c.scope.trip_id === op.trip_id &&
        c.scope.family_id === op.family_id &&
        c.scope.user_id === op.actor_user_id &&
        c.scope.person_id === op.actor_person_id &&
        c.scope.session_id === op.original_session_id,
    );
    if (op.status === "committed") {
      const a = parsePaymentAck(op.acknowledgement, c),
        e = published.get(id);
      check(
        e &&
          samePaymentValue(e.acknowledgement, a) &&
          e.actor_person_id === op.actor_person_id &&
          e.recorded_at === op.recorded_at,
      );
    } else {
      check(
        op.status === "cancelled" &&
          op.acknowledgement === null &&
          !published.has(id),
      );
      usedPeople.set(id, new Set([op.actor_person_id]));
    }
  }
  const got = new Map<string, Set<string>>();
  for (const ref of references) {
    fields(ref, "operation_id family_id person_id");
    const id = expenseId(ref.operation_id);
    check(ref.family_id === snapshot.family_id && usedPeople.has(id));
    person(ref.person_id);
    const set = got.get(id) ?? new Set<string>();
    check(!set.has(ref.person_id));
    set.add(ref.person_id);
    got.set(id, set);
  }
  check(got.size === usedPeople.size);
  for (const [id, expected] of usedPeople)
    check(
      samePaymentValue([...(got.get(id) ?? [])].sort(), [...expected].sort()),
    );
  return {
    operations,
    effects,
    references,
    quoteIds: Object.freeze([...quoteIds].sort()),
  };
}
