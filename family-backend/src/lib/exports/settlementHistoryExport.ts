import { SETTLEMENT_GOVERNANCE_EXPORT_POLICY } from "./settlementGovernanceExport";
import { PAYMENT_GOVERNANCE_EXPORT_POLICY } from "./paymentGovernanceExport";
import { expenseId } from "../costs/expenseContract";
import { boundedMinor } from "../costs/exactMoney";
import {
  parseSettlementBatchCommand,
  parseSettlementBatchAck,
  sameSettlementData,
} from "../costs/settlementBatch";
type Row = Record<string, any>;
export const SETTLEMENT_EXPORT_TABLES = [
  "payment_batches_v1",
  "payment_batch_effects_v1",
  "payment_batch_items_v1",
  "payment_batch_people_v1",
] as const;
export const SETTLEMENT_EXPORT_POLICY = Object.freeze({
  format: "family.payment-export-policy.v3",
  mode: "preserve_only",
  payment_command_history:
    "requester_owned_with_published_individual_and_batch_effects",
  replay_allowed: false,
});
function check(v: unknown): asserts v {
  if (!v) throw Error("Invalid preserved settlement batch history");
}
function fields(v: unknown, keys: string): Row {
  check(v && typeof v === "object" && !Array.isArray(v));
  const r = v as Row;
  check(Object.keys(r).sort().join(",") === keys.split(" ").sort().join(","));
  return r;
}
function rows(v: unknown): Row[] {
  check(
    Array.isArray(v) &&
      v.every((x) => x && typeof x === "object" && !Array.isArray(x)),
  );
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
/** Data preservation only. Other authors' scope/sign-in/private attempts are not
 * published. Historical generated payments remain after correction or deletion. */
export function checkedSettlementHistoryExportGraph(
  snapshot: Row,
  trips: Set<string>,
) {
  check(
    (snapshot.schema_version === 8 &&
      snapshot.financial_format === "family.financial-export.v7" &&
      sameSettlementData(
        snapshot.payment_restore_policy,
        SETTLEMENT_EXPORT_POLICY,
      )) ||
      (snapshot.schema_version === 9 &&
        snapshot.financial_format === "family.financial-export.v8" &&
        sameSettlementData(
          snapshot.payment_restore_policy,
          PAYMENT_GOVERNANCE_EXPORT_POLICY,
        )) ||
      (snapshot.schema_version === 10 &&
        snapshot.financial_format === "family.financial-export.v9" &&
        sameSettlementData(
          snapshot.payment_restore_policy,
          SETTLEMENT_GOVERNANCE_EXPORT_POLICY,
        )),
  );
  const t = snapshot.tables,
    batches = rows(t.payment_batches_v1),
    effects = rows(t.payment_batch_effects_v1),
    items = rows(t.payment_batch_items_v1),
    references = rows(t.payment_batch_people_v1),
    people = new Map(rows(t.people).map((p) => [expenseId(p.id), p]));
  const person = (id: unknown) => {
    const p = people.get(expenseId(id));
    check(p && p.family_id === snapshot.family_id);
  };
  const generations = new Map(
    rows(t.trip_payment_versions_v1).map((v) => [
      expenseId(v.trip_id),
      boundedMinor(v.revision),
    ]),
  );
  const published = new Map<string, Row>(),
    requiredPeople = new Map<string, Set<string>>(),
    created = new Set<string>();
  for (const e of effects) {
    fields(e, "id trip_id actor_person_id acknowledgement recorded_at");
    const id = expenseId(e.id);
    check(!published.has(id) && trips.has(expenseId(e.trip_id)));
    person(e.actor_person_id);
    stamp(e.recorded_at);
    const a = parseSettlementBatchAck(e.acknowledgement);
    check(
      a.trip_id === e.trip_id &&
        (generations.get(e.trip_id) ?? 0n) >=
          boundedMinor(a.payment_collection_revision_after),
    );
    const refs = new Set<string>([e.actor_person_id]);
    for (const m of [a.money_before, a.money_after])
      for (const p of m.money!.balances) {
        person(p.person_id);
        refs.add(p.person_id);
      }
    for (const p of a.payments) {
      check(
        !created.has(p.id) &&
          p.created_by_person_id === e.actor_person_id &&
          p.fx.recorded_by_person_id === e.actor_person_id,
      );
      created.add(p.id);
      for (const id of [p.from_person_id, p.to_person_id]) {
        person(id);
        refs.add(id);
      }
    }
    requiredPeople.set(id, refs);
    published.set(id, { ...e, parsed: a });
  }
  const own = new Set<string>(),
    operations = new Set(
      rows(t.payment_operations_v1).map((o) => o.operation_id),
    );
  for (const b of batches) {
    fields(
      b,
      "id trip_id family_id actor_user_id actor_person_id operation_id original_session_id command request_sha256 status acknowledgement recorded_at",
    );
    const id = expenseId(b.id),
      c = parseSettlementBatchCommand(b.command);
    check(!own.has(id) && !operations.has(b.operation_id));
    own.add(id);
    operations.add(b.operation_id);
    check(
      trips.has(expenseId(b.trip_id)) &&
        b.family_id === snapshot.family_id &&
        b.actor_user_id === snapshot.requester_user_id &&
        b.actor_person_id === snapshot.requester_person_id,
    );
    person(b.actor_person_id);
    stamp(b.recorded_at);
    check(
      typeof b.request_sha256 === "string" &&
        /^[a-f0-9]{64}$/.test(b.request_sha256),
    );
    check(
      c.operation_id === b.operation_id &&
        c.scope.trip_id === b.trip_id &&
        c.scope.family_id === b.family_id &&
        c.scope.user_id === b.actor_user_id &&
        c.scope.person_id === b.actor_person_id &&
        c.scope.session_id === b.original_session_id,
    );
    if (b.status === "committed") {
      const a = parseSettlementBatchAck(b.acknowledgement, c),
        e = published.get(id);
      check(
        e &&
          e.actor_person_id === b.actor_person_id &&
          e.recorded_at === b.recorded_at &&
          sameSettlementData(e.acknowledgement, a),
      );
    } else {
      check(
        b.status === "cancelled" &&
          b.acknowledgement === null &&
          !published.has(id),
      );
      requiredPeople.set(id, new Set([b.actor_person_id]));
    }
  }
  const seenItems = new Set<string>(),
    seenPayments = new Set<string>();
  for (const item of items) {
    fields(item, "batch_id family_id ordinal payment_id");
    const id = expenseId(item.batch_id),
      e = published.get(id);
    check(
      e &&
        item.family_id === snapshot.family_id &&
        Number.isSafeInteger(item.ordinal) &&
        item.ordinal >= 0 &&
        item.ordinal < 128,
    );
    const key = id + ":" + item.ordinal;
    expenseId(item.payment_id);
    check(
      !seenItems.has(key) &&
        !seenPayments.has(item.payment_id) &&
        e.parsed.payments[item.ordinal]?.id === item.payment_id,
    );
    seenItems.add(key);
    seenPayments.add(item.payment_id);
  }
  for (const [id, e] of published)
    for (let n = 0; n < e.parsed.payment_count; n++)
      check(seenItems.has(id + ":" + n));
  check(seenPayments.size === created.size);
  const got = new Map<string, Set<string>>();
  for (const ref of references) {
    fields(ref, "batch_id family_id person_id");
    const id = expenseId(ref.batch_id);
    check(ref.family_id === snapshot.family_id && requiredPeople.has(id));
    person(ref.person_id);
    const set = got.get(id) ?? new Set<string>();
    check(!set.has(ref.person_id));
    set.add(ref.person_id);
    got.set(id, set);
  }
  check(got.size === requiredPeople.size);
  for (const [id, expected] of requiredPeople)
    check(
      sameSettlementData([...(got.get(id) ?? [])].sort(), [...expected].sort()),
    );
  return { batches, effects, items, references };
}
