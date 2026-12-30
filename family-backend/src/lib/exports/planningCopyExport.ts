import {
  exportTripIndex,
  type ExportGraphReferences,
} from "./exportReferences";
import {
  planningCopyLegacyReceipt as legacyReceipt,
  parsePublishedPlanningCopyBusiness as business,
  parsePublishedPlanningCopyAck as publishedAck,
} from "./planningCopyBusiness";
import { parseFamilyPlanningExport } from "./planningExport";
import {
  expenseId,
  expenseIdentity,
  parseExactExpenseState,
} from "../costs/expenseContract";
import {
  parseTripPlanningCopyCommand,
  parseTripPlanningCopyAck,
} from "../costs/tripPlanningCopy";
type Row = Record<string, any>;
// Closed table inventory of the format12 builder; an unknown projection needs a new format.
const FORMAT12_TABLES =
  "access_requests booking_conversion_copy_provenance booking_conversion_provenance booking_timing_originals booking_unit_proposals branch_people budget_items day_notes expense_bundle_file_holds_v1 expense_command_intents_v1 expense_command_resolutions_v1 expense_copy_operations_v1 expense_copy_origins_v1 expense_fx_copy_origins_v1 expense_fx_delete_effects_v1 expense_fx_facts_v1 expense_fx_proposal_outcomes_v1 expense_fx_provider_quotes_v1 expense_planning_basis_v1 expense_planning_copy_origins_v1 expense_planning_effects_v1 expense_planning_operation_people_v1 expense_planning_operations_v1 expense_proposal_references_v1 families family_audit_events family_blocked_dates family_branches family_calendar_entries family_calendar_settings family_feature_overrides family_holiday_calendars family_map_settings family_member_map_preferences family_member_preferences family_members family_notification_defaults family_permission_policies family_person_relationships family_person_soft_relationships family_place_categories family_preference_defaults family_pto_years game_categories game_questions game_sessions itineraries itinerary_trips list_items lists media_assets notification_preferences notifications packing_bag_members packing_bags packing_categories packing_category_assignees packing_category_assignments packing_item_contributors packing_item_recipients packing_items packing_template_items packing_templates payment_batch_effects_v1 payment_batch_items_v1 payment_batch_people_v1 payment_batches_v1 payment_effects_v1 payment_governance_effects_v1 payment_governance_operations_v1 payment_governance_people_v1 payment_operation_people_v1 payment_operations_v1 payment_proposal_references_v1 payment_proposal_resolutions_v1 people person_catalog_saves person_vacay_overlay_branches person_vacay_overlay_people planning_copy_direct_history_v1 planning_copy_effects_v1 planning_copy_governance_history_v1 planning_copy_operations_v1 planning_copy_people_v1 planning_copy_resolution_history_v1 planning_copy_results_v1 planning_governance_effects_v1 planning_governance_operations_v1 planning_governance_people_v1 planning_proposal_people_v1 planning_proposal_references_v1 planning_proposal_resolutions_v1 proposal_comments proposal_votes proposals receipt_proposal_file_holds_v1 schedule_items settlement_governance_effects_v1 settlement_governance_operations_v1 settlement_governance_people_v1 settlement_proposal_references_v1 settlement_proposal_resolutions_v1 stay_change_proposals stay_companion_proposals todo_category_assignees todo_items transport_conversion_provenance transport_copy_provenance trip_change_draft_ops trip_change_drafts trip_change_request_ops trip_change_requests trip_countries trip_days trip_expense_item_participants trip_expense_items trip_expense_payers trip_expense_receipts trip_expense_settlements trip_expense_shares trip_expense_versions_v1 trip_expenses trip_file_links trip_payment_versions_v1 trip_places trip_reservation_calendar_dates trip_reservation_endpoints trip_reservation_leg_events trip_reservation_legs trip_reservation_schedules trip_reservation_timing_events trip_reservation_timings trip_reservation_travelers trip_reservation_venues trip_reservations trip_stay_booking_links trip_stay_day_spans trip_stay_history trip_stays trip_track_waypoints trip_tracks trip_travelers trips user_country_marks user_place_marks".split(
    " ",
  );
export const PLANNING_COPY_EXPORT_TABLES = [
  "planning_copy_operations_v1",
  "planning_copy_results_v1",
  "expense_planning_copy_origins_v1",
  "planning_copy_effects_v1",
  "planning_copy_direct_history_v1",
  "planning_copy_governance_history_v1",
  "planning_copy_resolution_history_v1",
  "planning_copy_people_v1",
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
function graph(d: Row, references?: ExportGraphReferences) {
  const t = object(d.tables),
    uid = expenseId(d.requester_user_id),
    pid = expenseId(d.requester_person_id),
    fid = expenseId(d.family_id);
  for (const n of PLANNING_COPY_EXPORT_TABLES)
    check(rows(t[n]).length === d.row_counts[n]);
  const effects = index(rows(t.planning_copy_effects_v1)),
    originals = index(rows(t.planning_copy_operations_v1)),
    results = index(rows(t.planning_copy_results_v1), "operation_id"),
    origins = rows(t.expense_planning_copy_origins_v1);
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
    expectedPeople.set(e.id, persons);
    if (e.requester_owned) {
      const o = originals.get(e.id),
        r = results.get(e.operation_id);
      check(o && r && !ownOperations.has(e.operation_id));
      ownOperations.add(e.operation_id);
      fields(
        o,
        "id actor_user_id operation_id family_id actor_person_id source_trip_id original_session_id command request_sha256 recorded_at",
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
      const c = parseTripPlanningCopyCommand(o.command);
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
          format: "family.trip-planning-copy-business.v1",
          source_trip_id: c.source_trip_id,
          financial: fin,
          planning: rest.planning,
          observation: rest.observation,
          policy: rest.policy,
          complete: true,
        }),
      );
      parseTripPlanningCopyAck(a, c);
      fields(
        r,
        "actor_user_id operation_id destination_trip_id acknowledgement",
      );
      check(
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
    if (c.result.copy_format === "family.trip-planning-copy.v1")
      check(ownOperations.has(c.operation_id));
  check(
    originals.size === ownOperations.size &&
      results.size === ownOperations.size &&
      origins.every((o) => ownOperations.has(o.operation_id)),
  );
  const actualPeople = new Map<string, Set<string>>(
    [...effects.keys()].map((id) => [id, new Set<string>()]),
  );
  for (const p of rows(t.planning_copy_people_v1)) {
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
    ["planning_copy_direct_history_v1", "direct", direct],
    ["planning_copy_governance_history_v1", "governance", gov],
    ["planning_copy_resolution_history_v1", "resolutions", resolutions],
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
      if (kind === "resolutions") {
        const parent = gov.get(id);
        check(parent && parent.trip_id === e.source_trip_id);
      } else check(s.trip_id === e.source_trip_id);
      counts.set(l.copy_id, (counts.get(l.copy_id) ?? 0) + 1);
    }
    for (const e of effects.values()) {
      const c = fields(
        e.visible_lineage_counts,
        "direct governance resolutions",
      );
      check(
        Number.isSafeInteger(c[kind]) &&
          c[kind] >= 0 &&
          c[kind] === (counts.get(e.id) ?? 0),
      );
    }
  }
  return {
    format: "family.planning-copy-export-evidence.v1" as const,
    mode: "preserve_only" as const,
    replayAllowed: false as const,
    copies: effects.size,
    requesterOriginals: originals.size,
  };
}
/** Own a validation-only view for predecessor financial rules; retain the full
 * original format12 document. This reader has no restore or command transport. */
export function parseFamilyPlanningCopyExport(
  value: unknown,
  references?: ExportGraphReferences,
) {
  const d = object(value);
  check(new TextEncoder().encode(JSON.stringify(d)).length <= 8388608);
  check(
    d.schema_version === 12 &&
      d.financial_format === "family.financial-export.v11",
  );
  const p = fields(
    d.copy_restore_policy,
    "format mode command_history private_lineage replay_allowed",
  );
  check(
    same(p, {
      format: "family.planning-copy-export-policy.v1",
      mode: "preserve_only",
      command_history: "requester_owned_with_published_copy_effects",
      private_lineage: "sealed_and_visibility_filtered",
      replay_allowed: false,
    }),
  );
  const owned = structuredClone(d),
    compatibility = structuredClone(d);
  compatibility.schema_version = 11;
  compatibility.financial_format = "family.financial-export.v10";
  delete compatibility.copy_restore_policy;
  for (const n of PLANNING_COPY_EXPORT_TABLES) {
    delete compatibility.tables[n];
    delete compatibility.row_counts[n];
  }
  for (const row of rows(compatibility.tables.expense_copy_operations_v1))
    if (row.result.copy_format === "family.trip-planning-copy.v1")
      row.result = legacyReceipt(row.result);
  check(same(Object.keys(d.tables).sort(), FORMAT12_TABLES));
  const previous = parseFamilyPlanningExport(compatibility, references);
  check(
    Object.keys(d.tables).sort().join(",") ===
      Object.keys(d.row_counts).sort().join(","),
  );
  const copyEvidence = graph(owned, references);
  return freeze({
    ...previous,
    schemaVersion: 12 as const,
    copyEvidence,
    snapshot: owned,
  });
}
export function readFamilyPlanningCopyExportDocument(text: string) {
  check(
    typeof text === "string" &&
      new TextEncoder().encode(text).length <= 8388608,
  );
  return parseFamilyPlanningCopyExport(JSON.parse(text));
}
