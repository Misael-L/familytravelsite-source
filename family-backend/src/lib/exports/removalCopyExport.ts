import {
  exportTripIndex,
  type ExportGraphReferences,
} from "./exportReferences";
import {
  expenseId,
  expenseIdentity,
  parseExactExpenseState,
} from "../costs/expenseContract";
import {
  parseRemovalCopyCommand,
  parseRemovalCopyAck,
} from "../costs/removalCopy";
import { parseFamilyExpenseRemovalExport } from "./expenseRemovalExport";
import {
  parsePublishedPlanningCopyBusiness,
  parsePublishedPlanningCopyAck,
  planningCopyLegacyReceipt,
} from "./planningCopyBusiness";
type Row = Record<string, any>;
export const REMOVAL_COPY_EXPORT_MAX_BYTES = 8388608;
export const REMOVAL_COPY_LINEAGE_TABLES = [
  "removal_copy_planning_direct_history_v2",
  "removal_copy_planning_governance_history_v2",
  "removal_copy_planning_resolution_history_v2",
  "removal_copy_original_history_v2",
  "removal_copy_outcome_history_v2",
  "removal_copy_effect_history_v2",
  "removal_copy_resolution_history_v2",
  "removal_copy_people_history_v2",
  "removal_copy_additional_people_history_v2",
] as const;
export const REMOVAL_COPY_EXPORT_TABLES = [
  "removal_copy_operations_v2",
  "removal_copy_results_v2",
  "expense_removal_copy_planning_origins_v2",
  "removal_copy_effects_v2",
  "removal_copy_planning_direct_history_v2",
  "removal_copy_planning_governance_history_v2",
  "removal_copy_planning_resolution_history_v2",
  "removal_copy_people_v2",
  "removal_copy_original_history_v2",
  "removal_copy_outcome_history_v2",
  "removal_copy_effect_history_v2",
  "removal_copy_resolution_history_v2",
  "removal_copy_people_history_v2",
  "removal_copy_additional_people_history_v2",
] as const;
function check(ok: unknown): asserts ok {
  if (!ok) throw Error("Invalid preserve-only planning copy export");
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
  check(typeof v === "string" && /^[0-9a-f]{64}$/.test(v));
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
function index(r: Row[], key = "id") {
  const m = new Map<string, Row>();
  for (const v of r) {
    const id = expenseId(v[key]);
    check(!m.has(id));
    m.set(id, v);
  }
  return m;
}
function freeze<T>(v: T): T {
  if (v && typeof v === "object") {
    Object.values(v).forEach(freeze);
    Object.freeze(v);
  }
  return v;
}
/** These are validation-only data views. The v2 snapshot and original remain
 * unchanged; no author Auth scope is manufactured and no command is dispatched. */
function business(value: unknown, trip: string) {
  const b = fields(
    value,
    "format source_trip_id financial planning observation policy complete",
  );
  check(b.format === "family.trip-planning-copy-business.v2");
  const { removal_history_sha256, ...observation } = object(b.observation);
  hash(removal_history_sha256);
  const { removals, ...policy } = object(b.policy);
  check(removals === "immutable_source_lineage_without_replay");
  return {
    ...parsePublishedPlanningCopyBusiness(
      {
        ...b,
        format: "family.trip-planning-copy-business.v1",
        observation,
        policy,
      },
      trip,
    ),
    removalHistorySha256: removal_history_sha256,
  };
}
function publishedAck(value: unknown, e: Row, b: ReturnType<typeof business>) {
  const a = object(value);
  check(a.format === "family.trip-planning-copy-ack.v2");
  const r = fields(
    a.receipt,
    "trip_id occasion financial copy_format proposal_id reminder_days audience_branch_id proposed_by_person_id planning removals",
  );
  check(r.copy_format === "family.trip-planning-copy.v2");
  check(
    same(fields(r.removals, "history_policy source_sha256"), {
      history_policy: "immutable_source_lineage_without_replay",
      source_sha256: b.removalHistorySha256,
    }),
  );
  const { removals: _removals, ...receipt } = r;
  parsePublishedPlanningCopyAck(
    {
      ...a,
      format: "family.trip-planning-copy-ack.v1",
      receipt: { ...receipt, copy_format: "family.trip-planning-copy.v1" },
    },
    e,
    b,
  );
  return a;
}
function graph(d: Row, references?: ExportGraphReferences) {
  const t = object(d.tables),
    uid = expenseId(d.requester_user_id),
    pid = expenseId(d.requester_person_id),
    fid = expenseId(d.family_id);
  for (const n of REMOVAL_COPY_EXPORT_TABLES)
    check(rows(t[n]).length === d.row_counts[n]);
  const effects = index(rows(t.removal_copy_effects_v2)),
    originals = index(rows(t.removal_copy_operations_v2)),
    results = index(rows(t.removal_copy_results_v2), "operation_id"),
    origins = rows(t.expense_removal_copy_planning_origins_v2);
  const people = index(rows(t.people)),
    trips = exportTripIndex(d, references);
  function person(id: unknown) {
    const p = people.get(expenseId(id));
    check(p && p.family_id === fid);
    return expenseId(id);
  }
  function trip(id: unknown) {
    const p = trips.get(expenseId(id));
    check(p && p.family_id === fid);
    return expenseId(id);
  }
  const expectedPeople = new Map<string, Set<string>>(),
    ownOperations = new Set<string>();
  for (const e of effects.values()) {
    fields(
      e,
      "id operation_id actor_person_id source_trip_id destination_trip_id requester_owned command_sha256 recorded_at source_business acknowledgement visible_lineage_counts",
    );
    expenseId(e.operation_id);
    const actor = person(e.actor_person_id);
    trip(e.source_trip_id);
    trip(e.destination_trip_id);
    check(typeof e.requester_owned === "boolean");
    hash(e.command_sha256);
    stamp(e.recorded_at);
    const b = business(e.source_business, e.source_trip_id),
      a = publishedAck(e.acknowledgement, e, b),
      persons = new Set<string>([actor]);
    for (const row of b.source.values()) {
      const s = parseExactExpenseState(row.state);
      if (s.created_by_person_id !== null)
        persons.add(person(s.created_by_person_id));
      for (const r of [...s.shares, ...s.payers])
        persons.add(person(r.person_id));
      for (const i of s.items)
        for (const id of i.person_ids) persons.add(person(id));
    }
    // V3 identity evidence supplies the frozen source roster/ownership set.
    for (const id of references?.copyPeople[e.id] ?? [])
      persons.add(person(id));
    expectedPeople.set(e.id, persons);
    if (e.requester_owned) {
      const o = originals.get(e.id),
        r = results.get(e.operation_id);
      check(o && r && !ownOperations.has(e.operation_id));
      ownOperations.add(e.operation_id);
      fields(
        o,
        "id actor_user_id operation_id family_id actor_person_id source_trip_id original_session_id command request_sha256 recorded_at transaction_id",
      );
      check(
        o.actor_user_id === uid &&
          o.actor_person_id === pid &&
          o.actor_person_id === actor &&
          o.family_id === fid &&
          o.source_trip_id === e.source_trip_id &&
          o.operation_id === e.operation_id &&
          o.request_sha256 === e.command_sha256 &&
          o.recorded_at === e.recorded_at,
      );
      check(
        typeof o.transaction_id === "string" &&
          /^[1-9][0-9]{0,19}$/.test(o.transaction_id) &&
          BigInt(o.transaction_id) <= 18446744073709551615n,
      );
      const c = parseRemovalCopyCommand(o.command);
      check(
        c.scope.user_id === uid &&
          c.scope.person_id === pid &&
          c.scope.family_id === fid &&
          c.scope.session_id === o.original_session_id &&
          c.operation_id === e.operation_id &&
          c.source_trip_id === e.source_trip_id,
      );
      const { scope: _s, admission: _a, financial, ...rest } = c.context;
      const { scope: _fs, admission: _fa, ...fin } = financial;
      check(
        same(e.source_business, {
          format: "family.trip-planning-copy-business.v2",
          source_trip_id: c.source_trip_id,
          financial: fin,
          planning: rest.planning,
          observation: rest.observation,
          policy: rest.policy,
          complete: true,
        }),
      );
      parseRemovalCopyAck(a, c);
      fields(
        r,
        "family_id actor_user_id operation_id destination_trip_id acknowledgement",
      );
      check(
        r.family_id === fid &&
          r.actor_user_id === uid &&
          r.destination_trip_id === e.destination_trip_id &&
          same(r.acknowledgement, a),
      );
      const receipt = rows(t.expense_copy_operations_v1).find(
        (x) => x.operation_id === e.operation_id,
      );
      check(
        receipt &&
          same(receipt.result, a.receipt) &&
          receipt.source_trip_id === e.source_trip_id &&
          receipt.actor_person_id === actor,
      );
      const moneyRows = rows(t.expense_copy_origins_v1).filter(
        (x) => x.operation_id === e.operation_id,
      );
      const fxRows = rows(t.expense_fx_copy_origins_v1).filter(
        (x) => x.operation_id === e.operation_id,
      );
      check(
        moneyRows.length === a.financial_origins.length &&
          fxRows.length === a.financial_origins.length,
      );
      for (const origin of a.financial_origins) {
        const m = moneyRows.find(
            (x) => x.source_expense_id === origin.source_expense_id,
          ),
          f = fxRows.find(
            (x) => x.source_expense_id === origin.source_expense_id,
          );
        check(
          m &&
            f &&
            m.destination_expense_id === origin.destination_expense_id &&
            m.source_expense_revision === origin.source_expense_revision &&
            m.source_state_sha256 === origin.source_money_sha256 &&
            same(m.template_snapshot, origin.template_money),
        );
        for (const k of [
          "source_fx",
          "source_fx_sha256",
          "template_fx",
          "template_fx_sha256",
        ])
          check(same(f[k], origin[k]));
      }
      const actual = origins.filter((x) => x.operation_id === e.operation_id);
      check(actual.length === a.planning_origins.length);
      const sourceIds = new Set<string>();
      for (const x of actual) {
        fields(
          x,
          "actor_user_id operation_id source_expense_id source_planning source_planning_sha256 template_planning template_planning_sha256",
        );
        check(x.actor_user_id === uid && !sourceIds.has(x.source_expense_id));
        sourceIds.add(x.source_expense_id);
        const p = a.planning_origins.find(
          (p: Row) => p.source_expense_id === x.source_expense_id,
        );
        check(p);
        for (const k of [
          "source_planning",
          "source_planning_sha256",
          "template_planning",
          "template_planning_sha256",
        ])
          check(same(x[k], p[k]));
      }
    } else check(!originals.has(e.id));
  }
  for (const c of rows(t.expense_copy_operations_v1))
    if (c.result.copy_format === "family.trip-planning-copy.v2")
      check(ownOperations.has(c.operation_id));
  check(
    originals.size === ownOperations.size &&
      results.size === ownOperations.size &&
      origins.every((o) => ownOperations.has(o.operation_id)),
  );
  const actualPeople = new Map<string, Set<string>>(
    [...effects.keys()].map((id) => [id, new Set<string>()]),
  );
  for (const p of rows(t.removal_copy_people_v2)) {
    fields(p, "copy_id family_id person_id");
    const set = actualPeople.get(expenseId(p.copy_id));
    const id = person(p.person_id);
    check(set && p.family_id === fid && !set.has(id));
    set.add(id);
  }
  for (const [id, set] of expectedPeople)
    check(same([...set].sort(), [...actualPeople.get(id)!].sort()));
  const direct = index([
    ...rows(t.expense_planning_effects_v1),
    ...rows(t.expense_planning_operations_v1).filter(
      (x) => x.status !== "committed",
    ),
  ]);
  const gov = index([
    ...rows(t.planning_governance_effects_v1),
    ...rows(t.planning_proposal_references_v1),
    ...rows(t.planning_governance_operations_v1).filter(
      (x) => x.status === "cancelled",
    ),
  ]);
  const resolutions = index(
    rows(t.planning_proposal_resolutions_v1),
    "proposal_id",
  );
  for (const [name, kind, source] of [
    [
      "removal_copy_planning_direct_history_v2",
      "removal_copy_planning_direct_history_v2",
      direct,
    ],
    [
      "removal_copy_planning_governance_history_v2",
      "removal_copy_planning_governance_history_v2",
      gov,
    ],
    [
      "removal_copy_planning_resolution_history_v2",
      "removal_copy_planning_resolution_history_v2",
      resolutions,
    ],
  ] as const) {
    const seen = new Set<string>(),
      counts = new Map<string, number>();
    for (const l of rows(t[name])) {
      fields(l, "copy_id source_id");
      const e = effects.get(expenseId(l.copy_id)),
        id = expenseId(l.source_id),
        key = l.copy_id + ":" + id,
        s = source.get(id);
      check(e && s && !seen.has(key));
      seen.add(key);
      if (kind === "removal_copy_planning_resolution_history_v2") {
        const parent = gov.get(id);
        check(parent && parent.trip_id === e.source_trip_id);
      } else check(s.trip_id === e.source_trip_id);
      counts.set(l.copy_id, (counts.get(l.copy_id) ?? 0) + 1);
    }
    for (const e of effects.values()) {
      const c = fields(
        e.visible_lineage_counts,
        REMOVAL_COPY_LINEAGE_TABLES.join(" "),
      );
      check(
        Number.isSafeInteger(c[kind]) &&
          c[kind] >= 0 &&
          c[kind] === (counts.get(e.id) ?? 0),
      );
    }
  }
  const captured = new Map<string, Set<string>>();
  const removalSources = index([
    ...rows(t.expense_delete_business_v2),
    ...rows(t.expense_delete_originals_v2).filter(
      (x) => !rows(t.expense_delete_business_v2).some((y) => y.id === x.id),
    ),
  ]);
  const removalEffects = index(
    rows(t.expense_delete_effects_v2),
    "original_id",
  );
  const removalResolutions = index(
    rows(t.expense_delete_resolutions_v2),
    "proposal_id",
  );
  for (const [name, source] of [
    ["removal_copy_original_history_v2", removalSources],
    ["removal_copy_outcome_history_v2", removalSources],
    ["removal_copy_effect_history_v2", removalEffects],
    ["removal_copy_resolution_history_v2", removalResolutions],
  ] as const) {
    const seen = new Set<string>();
    for (const l of rows(t[name])) {
      fields(l, "copy_id source_id");
      const e = effects.get(expenseId(l.copy_id)),
        id = expenseId(l.source_id),
        s = source.get(id),
        key = l.copy_id + ":" + id;
      check(e && s && !seen.has(key));
      seen.add(key);
      const original = removalSources.get(id);
      check(original?.trip_id === e.source_trip_id);
    }
    captured.set(name, seen);
    for (const e of effects.values())
      check(
        e.visible_lineage_counts[name] ===
          [...seen].filter((x) => x.startsWith(e.id + ":")).length,
      );
  }
  check(
    same(
      [...captured.get("removal_copy_original_history_v2")!].sort(),
      [...captured.get("removal_copy_outcome_history_v2")!].sort(),
    ),
  );
  const frozenOriginals = captured.get("removal_copy_original_history_v2")!;
  for (const key of frozenOriginals) {
    const id = key.slice(37);
    check(
      captured.get("removal_copy_effect_history_v2")!.has(key) ===
        removalEffects.has(id),
    );
  }
  for (const key of captured.get("removal_copy_effect_history_v2")!)
    check(frozenOriginals.has(key));
  for (const l of rows(t.removal_copy_resolution_history_v2)) {
    const r = removalResolutions.get(l.source_id)!;
    check(
      frozenOriginals.has(l.copy_id + ":" + r.proposal_id) &&
        frozenOriginals.has(l.copy_id + ":" + r.review_id),
    );
  }
  const sourcePeople = new Set(
    rows(t.expense_delete_people_v2).map(
      (x) => x.original_id + ":" + x.person_id,
    ),
  );
  const frozenPeople = new Set<string>();
  for (const name of [
    "removal_copy_people_history_v2",
    "removal_copy_additional_people_history_v2",
  ] as const) {
    const seen = new Set<string>();
    for (const l of rows(t[name])) {
      fields(l, "copy_id source_id person_id");
      person(l.person_id);
      const key =
        expenseId(l.copy_id) + ":" + expenseId(l.source_id) + ":" + l.person_id;
      check(
        !seen.has(key) &&
          frozenOriginals.has(l.copy_id + ":" + l.source_id) &&
          sourcePeople.has(l.source_id + ":" + l.person_id),
      );
      seen.add(key);
      frozenPeople.add(key);
    }
    for (const e of effects.values())
      check(
        e.visible_lineage_counts[name] ===
          [...seen].filter((x) => x.startsWith(e.id + ":")).length,
      );
  }
  for (const key of frozenOriginals)
    for (const p of rows(t.expense_delete_people_v2).filter(
      (p) => p.original_id === key.slice(37),
    ))
      check(frozenPeople.has(key + ":" + p.person_id));
  // Resolution endpoints must be captured; later source resolutions are not inferred.
  const govLinks = new Set(
    rows(t.removal_copy_planning_governance_history_v2).map(
      (x) => x.copy_id + ":" + x.source_id,
    ),
  );
  for (const l of rows(t.removal_copy_planning_resolution_history_v2)) {
    const r = resolutions.get(l.source_id)!;
    check(
      govLinks.has(l.copy_id + ":" + r.proposal_id) &&
        govLinks.has(l.copy_id + ":" + r.operation_id),
    );
  }
  for (const i of originals.values())
    check(
      !rows(t.planning_copy_operations_v1).some(
        (x) => x.id === i.id || x.operation_id === i.operation_id,
      ) &&
        !rows(t.planning_copy_cancellations_v1).some(
          (x) => x.operation_id === i.operation_id,
        ),
    );
  return {
    format: "family.removal-copy-export-evidence.v2" as const,
    mode: "preserve_only" as const,
    replayAllowed: false as const,
    copies: effects.size,
    requesterOriginals: originals.size,
  };
}
/** Preserve-only immutable reader. Opaque PostgreSQL JSONB digests are bound
 * and retained, not claimed to be recomputed cryptographic proofs. */
export function parseFamilyRemovalCopyExport(
  value: unknown,
  references?: ExportGraphReferences,
) {
  const d = fields(
    value,
    "tables family_id row_counts exported_at file_inventory schema_version financial_format requester_user_id copy_restore_policy requester_person_id payment_restore_policy removal_restore_policy planning_restore_policy financial_provenance_scope copy_cancellation_restore_policy removal_copy_restore_policy",
  );
  check(
    new TextEncoder().encode(JSON.stringify(d)).length <=
      REMOVAL_COPY_EXPORT_MAX_BYTES &&
      d.schema_version === 15 &&
      d.financial_format === "family.financial-export.v14",
  );
  check(
    same(
      fields(
        d.removal_copy_restore_policy,
        "format mode command_history business_history private_lineage replay_allowed",
      ),
      {
        format: "family.removal-copy-export-policy.v2",
        mode: "preserve_only",
        command_history: "requester_owned",
        business_history: "published_copy_effects",
        private_lineage: "frozen_and_visibility_filtered",
        replay_allowed: false,
      },
    ),
  );
  const owned = structuredClone(d),
    compat = structuredClone(d);
  compat.schema_version = 14;
  compat.financial_format = "family.financial-export.v13";
  delete compat.removal_copy_restore_policy;
  for (const n of REMOVAL_COPY_EXPORT_TABLES) {
    check(
      rows(d.tables[n]).length === d.row_counts[n] &&
        Number.isSafeInteger(d.row_counts[n]),
    );
    delete compat.tables[n];
    delete compat.row_counts[n];
  }
  check(same(Object.keys(d.tables).sort(), Object.keys(d.row_counts).sort()));
  // The shared money-origin tables are validated with a detached financial
  // receipt view. Their original v2 receipt is checked in the new graph below.
  for (const r of rows(compat.tables.expense_copy_operations_v1))
    if (r.result.copy_format === "family.trip-planning-copy.v2") {
      const { removals: _history, ...receipt } = object(r.result);
      r.result = planningCopyLegacyReceipt({
        ...receipt,
        copy_format: "family.trip-planning-copy.v1",
      });
    }
  const previous = parseFamilyExpenseRemovalExport(compat, references),
    removalCopyEvidence = graph(owned, references);
  return freeze({
    ...previous,
    schemaVersion: 15 as const,
    snapshot: owned,
    removalCopyEvidence,
  });
}
export function readFamilyRemovalCopyExportDocument(text: string) {
  check(
    typeof text === "string" &&
      new TextEncoder().encode(text).length <= REMOVAL_COPY_EXPORT_MAX_BYTES,
  );
  return parseFamilyRemovalCopyExport(JSON.parse(text));
}
export type FamilyRemovalCopyExport = ReturnType<
  typeof parseFamilyRemovalCopyExport
>;
