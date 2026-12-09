import { expenseId } from "../costs/expenseContract";
import {
  parseSettlementGovernanceCommand,
  parseSettlementGovernanceAck,
  sameSettlementGovernance,
} from "../costs/settlementGovernance";
import { parseSettlementBatchAck } from "../costs/settlementBatch";
type Row = Record<string, any>;
export const SETTLEMENT_GOVERNANCE_EXPORT_TABLES = [
  "settlement_governance_operations_v1",
  "settlement_proposal_references_v1",
  "settlement_proposal_resolutions_v1",
  "settlement_governance_effects_v1",
  "settlement_governance_people_v1",
] as const;
export const SETTLEMENT_GOVERNANCE_EXPORT_POLICY = Object.freeze({
  format: "family.payment-export-policy.v5",
  mode: "preserve_only",
  payment_command_history:
    "requester_owned_with_published_payments_and_all_governance",
  replay_allowed: false,
});
function check(v: unknown): asserts v {
  if (!v) throw Error("Invalid preserved payment governance history");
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
  return v;
}
function hash(v: unknown) {
  check(typeof v === "string" && /^[a-f0-9]{64}$/.test(v));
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
/** Immutable evidence only. A foreign author's reference reveals no saved Auth
 * scope, unpublished payment note, or executable original. */
export function checkedSettlementGovernanceExportGraph(
  snapshot: Row,
  trips: Set<string>,
) {
  check(
    snapshot.schema_version === 10 &&
      snapshot.financial_format === "family.financial-export.v9" &&
      sameSettlementGovernance(
        snapshot.payment_restore_policy,
        SETTLEMENT_GOVERNANCE_EXPORT_POLICY,
      ),
  );
  const t = snapshot.tables,
    ops = rows(t.settlement_governance_operations_v1),
    refs = rows(t.settlement_proposal_references_v1),
    resolutions = rows(t.settlement_proposal_resolutions_v1),
    effects = rows(t.settlement_governance_effects_v1),
    people = rows(t.settlement_governance_people_v1);
  const personMap = new Map(rows(t.people).map((p) => [expenseId(p.id), p]));
  const person = (id: unknown) =>
    check(personMap.get(expenseId(id))?.family_id === snapshot.family_id);
  const proposals = new Map<string, Row>(),
    resolved = new Map<string, Row>(),
    published = new Map<string, Row>(),
    batches = new Map(
      rows(t.payment_batch_effects_v1).map((x) => [expenseId(x.id), x]),
    ),
    required = new Map<string, Set<string>>();
  for (const ref of refs) {
    const p = fields(ref, "id trip_id mode author_person_id command_sha256");
    check(!proposals.has(expenseId(p.id)) && trips.has(expenseId(p.trip_id)));
    check(["quick", "all"].includes(p.mode));
    person(p.author_person_id);
    hash(p.command_sha256);
    proposals.set(p.id, p);
  }
  const usedExecutions = new Set<string>();
  for (const raw of resolutions) {
    const x = fields(
        raw,
        "proposal_id family_id decision operation_id execution_settlement_batch_id",
      ),
      parent = proposals.get(expenseId(x.proposal_id));
    check(
      parent &&
        x.family_id === snapshot.family_id &&
        !resolved.has(x.proposal_id) &&
        ["approved", "rejected", "withdrawn"].includes(x.decision),
    );
    expenseId(x.operation_id);
    check(
      ![...resolved.values()].some((r) => r.operation_id === x.operation_id),
    );
    if (x.decision === "approved") {
      check(!usedExecutions.has(expenseId(x.execution_settlement_batch_id)));
      usedExecutions.add(x.execution_settlement_batch_id);
    } else check(x.execution_settlement_batch_id === null);
    resolved.set(x.proposal_id, x);
  }
  for (const raw of effects) {
    const e = fields(
        raw,
        "id proposal_id trip_id mode actor_person_id acknowledgement recorded_at",
      ),
      id = expenseId(e.id),
      parent = proposals.get(expenseId(e.proposal_id)),
      r = resolved.get(e.proposal_id),
      a = parseSettlementGovernanceAck(e.acknowledgement);
    check(
      !published.has(id) &&
        parent &&
        r &&
        r.operation_id === id &&
        trips.has(expenseId(e.trip_id)) &&
        e.trip_id === parent.trip_id &&
        e.mode === parent.mode &&
        a.proposal_id === parent.id &&
        a.mode === e.mode &&
        a.trip_id === e.trip_id &&
        a.decision === r.decision &&
        a.kind !== "propose",
    );
    person(e.actor_person_id);
    stamp(e.recorded_at);
    const ids = new Set<string>([e.actor_person_id]);
    if (a.decision === "approved") {
      check(e.actor_person_id !== parent.author_person_id);
      const result = parseSettlementBatchAck(a.result),
        i = batches.get(r.execution_settlement_batch_id);
      check(
        i &&
          i.trip_id === e.trip_id &&
          i.actor_person_id === e.actor_person_id &&
          result.mode === e.mode &&
          sameSettlementGovernance(result, i.acknowledgement),
      );
      for (const money of [result.money_before, result.money_after])
        for (const p of money.money!.balances) {
          person(p.person_id);
          ids.add(p.person_id);
        }
      for (const p of result.payments)
        for (const id of [
          p.from_person_id,
          p.to_person_id,
          p.created_by_person_id,
          p.fx.recorded_by_person_id,
        ])
          if (id !== null) {
            person(id);
            ids.add(id);
          }
    } else if (a.decision === "withdrawn")
      check(e.actor_person_id === parent.author_person_id);
    else check(e.actor_person_id !== parent.author_person_id);
    published.set(id, e);
    required.set(id, ids);
  }
  check(published.size === resolved.size);
  const operations = new Set(
      [...rows(t.payment_operations_v1), ...rows(t.payment_batches_v1)].map(
        (x) => x.operation_id,
      ),
    ),
    own = new Set<string>(),
    quoteIds = new Set<string>();
  for (const raw of ops) {
    const o = fields(
        raw,
        "id trip_id family_id actor_user_id actor_person_id original_session_id operation_id mode kind proposal_id command request_sha256 status acknowledgement recorded_at",
      ),
      id = expenseId(o.id),
      c = parseSettlementGovernanceCommand(o.command);
    check(!own.has(id) && !operations.has(c.operation_id));
    own.add(id);
    operations.add(c.operation_id);
    check(
      trips.has(expenseId(o.trip_id)) &&
        o.family_id === snapshot.family_id &&
        o.actor_user_id === snapshot.requester_user_id &&
        o.actor_person_id === snapshot.requester_person_id &&
        o.kind === c.kind &&
        o.operation_id === c.operation_id &&
        sameSettlementGovernance(c.scope, {
          version: 1,
          layer: c.scope.layer,
          trip_id: o.trip_id,
          family_id: o.family_id,
          user_id: o.actor_user_id,
          person_id: o.actor_person_id,
          session_id: o.original_session_id,
        }),
    );
    person(o.actor_person_id);
    stamp(o.recorded_at);
    hash(o.request_sha256);
    const ids = required.get(id) ?? new Set<string>([o.actor_person_id]);
    if (c.kind === "propose") {
      check(o.proposal_id === null && o.mode === c.context.business.mode);
      for (const p of c.context.business.money.money!.balances) {
        person(p.person_id);
        ids.add(p.person_id);
      }
      if (o.status === "proposed") {
        const ref = proposals.get(id);
        check(
          ref &&
            ref.trip_id === o.trip_id &&
            ref.mode === o.mode &&
            ref.author_person_id === o.actor_person_id &&
            ref.command_sha256 === o.request_sha256,
        );
        const a = parseSettlementGovernanceAck(o.acknowledgement, c);
        check(a.proposal_id === id);
      } else
        check(
          o.status === "cancelled" &&
            o.acknowledgement === null &&
            !proposals.has(id),
        );
    } else {
      const ref = proposals.get(c.proposal_id);
      check(
        ref &&
          o.proposal_id === c.proposal_id &&
          o.mode === ref.mode &&
          o.trip_id === ref.trip_id &&
          c.command_sha256 === ref.command_sha256,
      );
      if (o.status === "committed") {
        const a = parseSettlementGovernanceAck(o.acknowledgement, c),
          e = published.get(id);
        check(
          e &&
            e.actor_person_id === o.actor_person_id &&
            e.recorded_at === o.recorded_at &&
            sameSettlementGovernance(a, e.acknowledgement),
        );
      } else
        check(
          o.status === "cancelled" &&
            o.acknowledgement === null &&
            !published.has(id),
        );
    }
    required.set(id, ids);
  }
  const linked = new Map<string, Set<string>>();
  for (const raw of people) {
    const p = fields(raw, "operation_id family_id person_id"),
      id = expenseId(p.operation_id);
    check(required.has(id) && p.family_id === snapshot.family_id);
    person(p.person_id);
    const set = linked.get(id) ?? new Set<string>();
    check(!set.has(p.person_id));
    set.add(p.person_id);
    linked.set(id, set);
  }
  check(linked.size === required.size);
  for (const [id, ids] of required) {
    const got = linked.get(id)!;
    check([...ids].every((p) => got.has(p)));
    check(got.size === ids.size);
  }
  return {
    operations: ops,
    references: refs,
    resolutions,
    effects,
    people,
    quoteIds: [...quoteIds].sort(),
  };
}
