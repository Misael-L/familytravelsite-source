import {
  exportTripIndex,
  type ExportGraphReferences,
} from "./exportReferences";
import { expenseId, expenseIdentity } from "../costs/expenseContract";
import {
  parseExpensePlanningDeleteBusinessContext,
  parseExpensePlanningDeleteCommand,
  parseExpensePlanningDeleteReview,
  type ExpensePlanningDeleteBusinessContext,
} from "../costs/expensePlanningDeleteCommand";
import { parseFamilyPlanningCopyCancellationExport } from "./planningCopyCancellationExport";
export const EXPENSE_REMOVAL_EXPORT_MAX_BYTES = 8388608;
export const EXPENSE_REMOVAL_EXPORT_TABLES = [
  "expense_delete_originals_v2",
  "expense_delete_outcomes_v2",
  "expense_delete_business_v2",
  "expense_delete_effects_v2",
  "expense_delete_resolutions_v2",
  "expense_delete_people_v2",
] as const;
type Row = Record<string, any>;
function check(v: unknown): asserts v {
  if (!v) throw Error("Invalid preserve-only removal export");
}
function object(v: unknown): Row {
  check(v && typeof v === "object" && !Array.isArray(v));
  return v as Row;
}
function fields(v: unknown, names: string): Row {
  const r = object(v);
  check(Object.keys(r).sort().join(",") === names.split(" ").sort().join(","));
  return r;
}
function rows(v: unknown): Row[] {
  check(Array.isArray(v));
  return v.map(object);
}
const same = (a: unknown, b: unknown) =>
  expenseIdentity(a) === expenseIdentity(b);
function hash(v: unknown) {
  check(typeof v === "string" && /^[a-f0-9]{64}$/.test(v));
}
function revision(v: unknown, max = 9223372036854775807n) {
  check(
    typeof v === "string" &&
      /^(0|[1-9][0-9]{0,19})$/.test(v) &&
      BigInt(v) <= max,
  );
  return BigInt(v);
}
function stamp(v: unknown) {
  check(
    typeof v === "string" &&
      /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}Z$/.test(v) &&
      +v.slice(0, 4) > 0 &&
      Number.isFinite(Date.parse(v)) &&
      new Date(v).toISOString().slice(0, 19) === v.slice(0, 19),
  );
}
function index(input: Row[], key = "id") {
  const result = new Map<string, Row>();
  for (const r of input) {
    const id = expenseId(r[key]);
    check(!result.has(id));
    result.set(id, r);
  }
  return result;
}
function freeze<T>(v: T): T {
  if (v && typeof v === "object") {
    Object.values(v).forEach(freeze);
    Object.freeze(v);
  }
  return v;
}
function expectedPeople(
  c: ExpensePlanningDeleteBusinessContext,
  actor: string,
) {
  const state = c.money.state!;
  return new Set(
    [
      actor,
      state.created_by_person_id,
      c.planning_provenance?.updated_by_person_id,
      ...state.shares.map((x) => x.person_id),
      ...state.payers.map((x) => x.person_id),
      ...state.items.flatMap((x) => x.person_ids),
    ]
      .filter((p): p is string => p != null)
      .map(expenseId),
  );
}
const decisions = {
  approve: "approved",
  reject: "rejected",
  withdraw: "withdrawn",
} as const;
/** Published business validation never constructs an author's Auth scope or
 * permission flags. SQL JSONB hashes remain opaque digests, not recomputed proofs. */
function acknowledgement(raw: unknown, b: Row, published: Map<string, Row>) {
  const review = b.kind === "review",
    a = fields(
      raw,
      review
        ? "format operation_id expense_id trip_id proposal_id decision command_sha256 proposal_sha256 context_sha256 removed trip_revision_after collection_revision_after read_current_required"
        : "format operation_id expense_id trip_id status proposal_id command_sha256 context_sha256 removed trip_revision_after collection_revision_after read_current_required",
    );
  expenseId(a.operation_id);
  hash(a.context_sha256);
  check(
    a.expense_id === b.expense_id &&
      a.trip_id === b.trip_id &&
      a.command_sha256 === b.command_sha256 &&
      a.read_current_required === true &&
      Number.isSafeInteger(a.trip_revision_after) &&
      a.trip_revision_after >= 0,
  );
  const c = b.context as ExpensePlanningDeleteBusinessContext,
    collection = revision(a.collection_revision_after),
    before = revision(c.observation.expense_collection_revision);
  const removes = review ? b.decision === "approve" : b.status === "committed";
  check(a.removed === removes);
  if (review) {
    const parent = published.get(b.proposal_id);
    check(
      parent?.kind === "removal" &&
        parent.status === "proposed" &&
        parent.trip_id === b.trip_id &&
        parent.expense_id === b.expense_id &&
        same(parent.context, c) &&
        a.format === "family.expense-fx-delete-review-ack.v2" &&
        a.proposal_id === b.proposal_id &&
        a.proposal_sha256 === parent.command_sha256 &&
        a.context_sha256 === parent.acknowledgement.context_sha256 &&
        a.decision === decisions[b.decision as keyof typeof decisions],
    );
    if (b.decision === "withdraw")
      check(b.actor_person_id === parent.actor_person_id);
  } else
    check(
      a.format === "family.expense-fx-delete-ack.v2" &&
        a.status === b.status &&
        a.proposal_id === (b.status === "proposed" ? b.id : null),
    );
  check(
    removes
      ? a.trip_revision_after === c.money.observation.trip_revision + 1 &&
          collection > before
      : review
        ? a.trip_revision_after >= c.money.observation.trip_revision &&
          collection >= before
        : a.trip_revision_after === c.money.observation.trip_revision &&
          collection === before,
  );
  return a;
}
/** A data reader only: immutable detached bytes/values, no restore or dispatch. */
export function parseFamilyExpenseRemovalExport(
  value: unknown,
  references?: ExportGraphReferences,
) {
  const d = fields(
    value,
    "tables family_id row_counts exported_at file_inventory schema_version financial_format requester_user_id copy_restore_policy requester_person_id payment_restore_policy removal_restore_policy planning_restore_policy financial_provenance_scope copy_cancellation_restore_policy",
  );
  check(
    new TextEncoder().encode(JSON.stringify(d)).length <=
      EXPENSE_REMOVAL_EXPORT_MAX_BYTES &&
      d.schema_version === 14 &&
      d.financial_format === "family.financial-export.v13",
  );
  const policy = fields(
    d.removal_restore_policy,
    "format mode command_history business_history replay_allowed",
  );
  check(
    same(policy, {
      format: "family.expense-removal-export-policy.v2",
      mode: "preserve_only",
      command_history: "requester_owned",
      business_history: "published_removals_and_reviews",
      replay_allowed: false,
    }),
  );
  const owned = structuredClone(d),
    t = object(owned.tables),
    counts = object(owned.row_counts),
    compatibility: Row = {
      ...d,
      schema_version: 13,
      financial_format: "family.financial-export.v12",
      tables: { ...object(d.tables) },
      row_counts: { ...object(d.row_counts) },
    };
  delete compatibility.removal_restore_policy;
  for (const key of EXPENSE_REMOVAL_EXPORT_TABLES) {
    check(
      Array.isArray(t[key]) &&
        Number.isSafeInteger(counts[key]) &&
        counts[key] === t[key].length,
    );
    delete compatibility.tables[key];
    delete compatibility.row_counts[key];
  }
  check(
    Object.keys(t).sort().join(",") === Object.keys(counts).sort().join(","),
  );
  const previous = parseFamilyPlanningCopyCancellationExport(
      compatibility,
      references,
    ),
    family = expenseId(d.family_id),
    user = expenseId(d.requester_user_id),
    person = expenseId(d.requester_person_id),
    people = index(rows(t.people)),
    trips = exportTripIndex(owned, references),
    originals = index(rows(t.expense_delete_originals_v2)),
    outcomes = index(rows(t.expense_delete_outcomes_v2), "original_id"),
    published = index(rows(t.expense_delete_business_v2)),
    effects = index(rows(t.expense_delete_effects_v2), "original_id"),
    resolutions = index(rows(t.expense_delete_resolutions_v2), "proposal_id");
  const scoped = (trip: unknown) => {
    check(trips.get(expenseId(trip))?.family_id === family);
  };
  const personExists = (p: unknown) => {
    check(people.get(expenseId(p))?.family_id === family);
  };
  personExists(person);
  for (const b of published.values()) {
    fields(
      b,
      "id family_id trip_id expense_id kind proposal_id actor_person_id command_sha256 recorded_at status publication decision note context acknowledgement",
    );
    check(b.family_id === family);
    scoped(b.trip_id);
    expenseId(b.expense_id);
    personExists(b.actor_person_id);
    hash(b.command_sha256);
    stamp(b.recorded_at);
    const c = parseExpensePlanningDeleteBusinessContext(b.context, b.trip_id);
    check(c.money.expense_id === b.expense_id);
    if (b.kind === "removal")
      check(
        b.proposal_id === null &&
          b.decision === null &&
          b.note === null &&
          ((b.publication === "direct" && b.status === "committed") ||
            (b.publication === "propose" && b.status === "proposed")),
      );
    else {
      check(
        b.kind === "review" &&
          b.status === "committed" &&
          b.publication === null &&
          Object.prototype.hasOwnProperty.call(decisions, b.decision) &&
          (b.note === null ||
            (typeof b.note === "string" &&
              new TextEncoder().encode(b.note).length <= 2000)),
      );
      check(expenseId(b.proposal_id) !== b.id);
    }
    for (const p of expectedPeople(c, b.actor_person_id)) personExists(p);
  }
  for (const b of published.values())
    acknowledgement(b.acknowledgement, b, published);
  check(originals.size === outcomes.size);
  const operations = new Set<string>();
  let cancelled = 0,
    opaqueCancelledReviewParents = 0;
  for (const i of originals.values()) {
    fields(
      i,
      "id kind command trip_id family_id expense_id proposal_id recorded_at operation_id actor_user_id request_sha256 transaction_id actor_person_id original_session_id",
    );
    check(
      i.family_id === family &&
        i.actor_user_id === user &&
        i.actor_person_id === person,
    );
    scoped(i.trip_id);
    expenseId(i.expense_id);
    expenseId(i.original_session_id);
    expenseId(i.operation_id);
    hash(i.request_sha256);
    stamp(i.recorded_at);
    check(
      revision(i.transaction_id, 18446744073709551615n) > 0n &&
        !operations.has(i.operation_id),
    );
    operations.add(i.operation_id);
    check(i.kind === "removal" || i.kind === "review");
    const cmd =
      i.kind === "removal"
        ? parseExpensePlanningDeleteCommand(i.command)
        : parseExpensePlanningDeleteReview(i.command);
    check(
      cmd.operation_id === i.operation_id &&
        cmd.scope.family_id === family &&
        cmd.scope.trip_id === i.trip_id &&
        cmd.scope.user_id === user &&
        cmd.scope.person_id === person &&
        cmd.scope.session_id === i.original_session_id,
    );
    if (cmd.format === "family.expense-fx-delete.v2")
      check(i.proposal_id === null && cmd.expense_id === i.expense_id);
    else check(i.proposal_id === cmd.proposal_id);
    const o = fields(
      outcomes.get(i.id),
      "original_id status recorded_at acknowledgement",
    );
    stamp(o.recorded_at);
    if (o.status === "cancelled") {
      cancelled++;
      check(
        o.acknowledgement === null &&
          !published.has(i.id) &&
          !effects.has(i.id),
      );
      if (i.kind === "review") {
        const parent =
          published.get(i.proposal_id) ?? originals.get(i.proposal_id);
        if (parent)
          check(
            parent.kind === "removal" &&
              parent.trip_id === i.trip_id &&
              parent.expense_id === i.expense_id,
          );
        else opaqueCancelledReviewParents++;
      }
    } else {
      const b = published.get(i.id);
      check(
        b &&
          o.status === b.status &&
          b.kind === i.kind &&
          b.trip_id === i.trip_id &&
          b.expense_id === i.expense_id &&
          b.actor_person_id === person &&
          b.command_sha256 === i.request_sha256 &&
          same(o.acknowledgement, b.acknowledgement) &&
          b.acknowledgement.operation_id === i.operation_id &&
          b.recorded_at === i.recorded_at,
      );
      if (cmd.format === "family.expense-fx-delete.v2") {
        const { money, admission: _admission, ...rest } = cmd.context;
        const {
          scope: _scope,
          authority: _authority,
          admission: _moneyAdmission,
          ...businessMoney
        } = money;
        check(
          b.publication === cmd.publication &&
            same(b.context, { ...rest, money: businessMoney }),
        );
      } else
        check(
          b.proposal_id === cmd.proposal_id &&
            b.decision === cmd.decision &&
            b.note === cmd.note &&
            published.get(cmd.proposal_id)?.command_sha256 ===
              cmd.command_sha256,
        );
    }
  }
  for (const key of outcomes.keys()) check(originals.has(key));
  const reviewed = new Set<string>();
  for (const r of resolutions.values()) {
    fields(r, "proposal_id family_id review_id decision");
    const b = published.get(expenseId(r.review_id)),
      p = published.get(r.proposal_id);
    check(
      r.family_id === family &&
        p?.kind === "removal" &&
        p.status === "proposed" &&
        b?.kind === "review" &&
        b.proposal_id === r.proposal_id &&
        r.decision === decisions[b.decision as keyof typeof decisions] &&
        !reviewed.has(r.review_id),
    );
    reviewed.add(r.review_id);
  }
  for (const b of published.values())
    check(b.kind === "review" ? reviewed.has(b.id) : !reviewed.has(b.id));
  for (const e of effects.values()) {
    fields(
      e,
      "original_id context_sha256 fx_sha256 planning_row_sha256 recorded_at",
    );
    const b = published.get(e.original_id);
    stamp(e.recorded_at);
    hash(e.context_sha256);
    hash(e.fx_sha256);
    hash(e.planning_row_sha256);
    check(
      b?.acknowledgement.removed === true &&
        e.context_sha256 === b.acknowledgement.context_sha256 &&
        e.fx_sha256 === b.context.observation.fx_sha256 &&
        e.planning_row_sha256 === b.context.observation.planning_row_sha256,
    );
  }
  for (const b of published.values())
    check(effects.has(b.id) === b.acknowledgement.removed);
  const bindings = new Map<string, Set<string>>();
  for (const h of rows(t.expense_delete_people_v2)) {
    fields(h, "original_id family_id person_id");
    const id = expenseId(h.original_id);
    personExists(h.person_id);
    check(h.family_id === family && (originals.has(id) || published.has(id)));
    const set = bindings.get(id) ?? new Set<string>();
    check(!set.has(h.person_id));
    set.add(h.person_id);
    bindings.set(id, set);
  }
  for (const id of new Set([...originals.keys(), ...published.keys()])) {
    const b = published.get(id),
      expected = b
        ? expectedPeople(b.context, b.actor_person_id)
        : new Set([person]),
      actual = bindings.get(id) ?? new Set();
    check(
      actual.size === expected.size &&
        [...expected].every((p) => actual.has(p)),
    );
  }
  return freeze({
    ...previous,
    schemaVersion: 14 as const,
    snapshot: owned,
    removalEvidence: {
      format: "family.expense-removal-export-evidence.v2" as const,
      mode: "preserve_only" as const,
      replayAllowed: false as const,
      originals: originals.size,
      cancellations: cancelled,
      publishedRecords: published.size,
      effects: effects.size,
      decisions: resolutions.size,
      opaqueCancelledReviewParents,
    },
  });
}
export function readFamilyExpenseRemovalExportDocument(text: string) {
  check(
    typeof text === "string" &&
      new TextEncoder().encode(text).length <= EXPENSE_REMOVAL_EXPORT_MAX_BYTES,
  );
  return parseFamilyExpenseRemovalExport(JSON.parse(text));
}
export type FamilyExpenseRemovalExport = ReturnType<
  typeof parseFamilyExpenseRemovalExport
>;
