import {
  exportTripIndex,
  type ExportGraphReferences,
} from "./exportReferences";
import {
  FAMILY_FINANCIAL_EXPORT_MAX_BYTES,
  parseFamilyFinancialExport,
} from "./familyFinancialExport";
import { expenseId, expenseIdentity } from "../costs/expenseContract";
import {
  parseExpensePlanningCommand,
  parseExpensePlanningAck,
} from "../costs/expensePlanningCommand";
import {
  parsePlanningBusiness,
  parsePlanningGovernanceCommand,
  type PlanningBusiness,
} from "../costs/expensePlanningGovernance";
import { parseExpensePlanningState } from "../costs/expensePlanning";

type Row = Record<string, any>;
export const PLANNING_EXPORT_TABLES = [
  "expense_planning_basis_v1",
  "expense_planning_operations_v1",
  "expense_planning_effects_v1",
  "expense_planning_operation_people_v1",
  "planning_governance_operations_v1",
  "planning_proposal_references_v1",
  "planning_proposal_people_v1",
  "planning_proposal_resolutions_v1",
  "planning_governance_effects_v1",
  "planning_governance_people_v1",
] as const;
function check(ok: unknown): asserts ok {
  if (!ok) throw Error("Invalid preserve-only Family planning export");
}
function object(v: unknown): Row {
  check(v && typeof v === "object" && !Array.isArray(v));
  return v as Row;
}
function fields(v: unknown, names: string): Row {
  const row = object(v),
    keys = names.split(" ");
  check(
    Object.keys(row).length === keys.length &&
      keys.every((k) => Object.prototype.hasOwnProperty.call(row, k)),
  );
  return row;
}
function rows(v: unknown): Row[] {
  check(Array.isArray(v));
  return v.map(object);
}
function index(v: Row[], key = "id") {
  const result = new Map<string, Row>();
  for (const row of v) {
    const id = expenseId(row[key]);
    check(!result.has(id));
    result.set(id, row);
  }
  return result;
}
function hash(v: unknown) {
  check(typeof v === "string" && /^[0-9a-f]{64}$/.test(v));
}
function stamp(v: unknown, microseconds = true) {
  check(
    typeof v === "string" &&
      (microseconds
        ? /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}Z$/
        : /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|\+00:00)$/
      ).test(v),
  );
  check(Number.isFinite(Date.parse(v)));
}
function same(a: unknown, b: unknown) {
  return expenseIdentity(a) === expenseIdentity(b);
}
function frozen<T>(v: T): T {
  if (v && typeof v === "object") {
    Object.values(v).forEach(frozen);
    Object.freeze(v);
  }
  return v;
}
function people(b: PlanningBusiness, actor: string) {
  const s = b.financial.state;
  return new Set(
    [
      actor,
      s.created_by_person_id,
      ...s.shares.map((x) => x.person_id),
      ...s.payers.map((x) => x.person_id),
      ...s.items.flatMap((x) => x.person_ids),
    ]
      .filter((x): x is string => x !== null)
      .map(expenseId),
  );
}
function union(a: Set<string>, ...b: string[]) {
  return new Set([...a, ...b]);
}
function exactSet(a: Set<string>, b: Set<string>) {
  check(a.size === b.size && [...a].every((x) => b.has(x)));
}
function businessFromDirect(
  p: ReturnType<typeof parseExpensePlanningCommand>,
): PlanningBusiness {
  const c = p.context;
  return parsePlanningBusiness({
    format: "family.expense-planning-business.v1",
    trip_id: p.scope.trip_id,
    expense_id: p.expense_id,
    financial: {
      state: c.money.state,
      targets: c.money.targets,
      observation: c.money.observation,
    },
    planning: c.planning,
    desired: c.desired,
    observation: c.observation,
  });
}
/** Scope-free effect validation. Export data is never converted into a live command. */
function effect(
  value: unknown,
  b: PlanningBusiness,
  operation: string,
  governance: boolean,
) {
  const a = fields(
    value,
    "format operation_id expense_id trip_id changed state_before state_after trip_revision_after " +
      (governance ? "business_sha256" : "context_sha256") +
      " read_current_required",
  );
  const before = parseExpensePlanningState(a.state_before),
    after = parseExpensePlanningState(a.state_after);
  const changed = !same(b.planning.desired, b.desired);
  check(
    a.format ===
      (governance
        ? "family.expense-planning-governance-effect.v1"
        : "family.expense-planning-ack.v1") &&
      a.operation_id === operation &&
      a.expense_id === b.expense_id &&
      a.trip_id === b.trip_id &&
      a.changed === changed &&
      a.read_current_required === true,
  );
  check(
    same(before, b.planning) &&
      after.expense_id === b.expense_id &&
      same(after.desired, b.desired) &&
      BigInt(after.planning_revision) ===
        BigInt(before.planning_revision) + (changed ? 1n : 0n),
  );
  hash(a[governance ? "business_sha256" : "context_sha256"]);
  const old = b.financial.observation.trip_revision;
  check(
    Number.isSafeInteger(a.trip_revision_after) &&
      [0, 1].includes(a.trip_revision_after - old) &&
      (changed || a.trip_revision_after === old),
  );
  return a;
}
function governanceAck(
  value: unknown,
  row: Row,
  proposal: Row,
  business: PlanningBusiness | null,
) {
  const a = fields(
    value,
    "format operation_id trip_id kind proposal_id expense_id decision result read_current_required",
  );
  check(
    a.format === "family.expense-planning-governance-ack.v1" &&
      a.operation_id === row.operation_id &&
      a.trip_id === row.trip_id &&
      a.kind === row.kind &&
      a.proposal_id === proposal.id &&
      a.expense_id === proposal.expense_id &&
      a.read_current_required === true,
  );
  if (row.kind === "propose")
    check(a.decision === "proposed" && a.result === null);
  else if (row.kind === "withdraw")
    check(a.decision === "withdrawn" && a.result === null && business === null);
  else {
    check(
      row.kind === "review" && ["approved", "rejected"].includes(a.decision),
    );
    if (a.decision === "approved") {
      check(business !== null);
      const e = effect(a.result, business, row.operation_id, true);
      check(e.business_sha256 === proposal.business_sha256);
    } else check(a.result === null && business === null);
  }
  return a;
}
function graph(doc: Row, references?: ExportGraphReferences) {
  const t = object(doc.tables),
    fid = expenseId(doc.family_id),
    requester = expenseId(doc.requester_user_id),
    requesterPerson = expenseId(doc.requester_person_id);
  const tables = Object.fromEntries(
    PLANNING_EXPORT_TABLES.map((name) => {
      const value = rows(t[name]);
      check(doc.row_counts[name] === value.length);
      return [name, value];
    }),
  ) as Record<(typeof PLANNING_EXPORT_TABLES)[number], Row[]>;
  const trips = exportTripIndex(doc, references),
    persons = index(rows(t.people)),
    expenses = index(rows(t.trip_expenses));
  const person = (v: unknown) => {
    const id = expenseId(v);
    check(persons.has(id) && persons.get(id)!.family_id === fid);
    return id;
  };
  const trip = (v: unknown) => {
    const id = expenseId(v);
    check(trips.has(id) && trips.get(id)!.family_id === fid);
    return id;
  };
  person(requesterPerson);
  for (const row of index(
    tables.expense_planning_basis_v1,
    "expense_id",
  ).values()) {
    fields(
      row,
      "expense_id trip_id person_count day_count planning_revision updated_by_person_id updated_at",
    );
    const eid = expenseId(row.expense_id);
    trip(row.trip_id);
    check(expenses.has(eid) && expenses.get(eid)!.trip_id === row.trip_id);
    const state = parseExpensePlanningState({
      format: "family.expense-planning-state.v1",
      expense_id: eid,
      planning_revision: row.planning_revision,
      desired: {
        format: "family.expense-planning-desired.v1",
        person_count: row.person_count,
        day_count: row.day_count,
      },
    });
    check(state.planning_revision !== "0");
    if (row.updated_by_person_id !== null) person(row.updated_by_person_id);
    stamp(row.updated_at);
  }
  const refs = index(tables.planning_proposal_references_v1),
    parentPeople = new Map<string, Set<string>>();
  for (const p of refs.values()) {
    fields(
      p,
      "id trip_id expense_id author_person_id requester_owned command_sha256 business_sha256",
    );
    check(typeof p.requester_owned === "boolean");
    trip(p.trip_id);
    expenseId(p.expense_id);
    person(p.author_person_id);
    hash(p.command_sha256);
    hash(p.business_sha256);
    parentPeople.set(p.id, new Set());
  }
  for (const row of tables.planning_proposal_people_v1) {
    fields(row, "proposal_id family_id person_id");
    const set = parentPeople.get(expenseId(row.proposal_id));
    const id = person(row.person_id);
    check(set && row.family_id === fid && !set.has(id));
    set.add(id);
  }
  for (const p of refs.values())
    check(parentPeople.get(p.id)!.has(p.author_person_id));
  const resolutions = index(
      tables.planning_proposal_resolutions_v1,
      "proposal_id",
    ),
    resolutionOps = new Set<string>();
  for (const row of resolutions.values()) {
    fields(row, "proposal_id family_id operation_id decision recorded_at");
    check(
      refs.has(row.proposal_id) &&
        row.family_id === fid &&
        ["approved", "rejected", "withdrawn"].includes(row.decision),
    );
    const id = expenseId(row.operation_id);
    check(!resolutionOps.has(id));
    resolutionOps.add(id);
    stamp(row.recorded_at, false);
  }
  const expectedDirect = new Map<string, Set<string>>(),
    expectedGov = new Map<string, Set<string>>();
  const directEffects = index(tables.expense_planning_effects_v1),
    govEffects = index(tables.planning_governance_effects_v1);
  const names = new Map<string, string>();
  function namespace(actor: string, op: string, id: string) {
    const key = actor + ":" + op;
    check(!names.has(key) || names.get(key) === id);
    names.set(key, id);
  }
  for (const row of directEffects.values()) {
    fields(
      row,
      "id trip_id expense_id actor_person_id operation_id requester_owned business acknowledgement recorded_at",
    );
    trip(row.trip_id);
    check(typeof row.requester_owned === "boolean");
    const actor = person(row.actor_person_id),
      op = expenseId(row.operation_id);
    const b = parsePlanningBusiness(row.business, row.trip_id);
    check(
      b.expense_id === row.expense_id && row.id !== op && row.expense_id !== op,
    );
    effect(row.acknowledgement, b, op, false);
    stamp(row.recorded_at);
    expectedDirect.set(row.id, people(b, actor));
    namespace(actor, op, "direct:" + row.id);
  }
  for (const row of govEffects.values()) {
    fields(
      row,
      "id proposal_id trip_id expense_id kind actor_person_id operation_id requester_owned acknowledgement decision_note business recorded_at",
    );
    trip(row.trip_id);
    check(typeof row.requester_owned === "boolean");
    const actor = person(row.actor_person_id),
      op = expenseId(row.operation_id),
      p = refs.get(expenseId(row.proposal_id)),
      resolution = resolutions.get(row.proposal_id);
    check(
      p &&
        resolution &&
        p.trip_id === row.trip_id &&
        p.expense_id === row.expense_id &&
        resolution.operation_id === row.id &&
        row.id !== op &&
        row.expense_id !== op,
    );
    check(row.kind === "review" || row.kind === "withdraw");
    if (row.kind === "withdraw")
      check(actor === p.author_person_id && row.decision_note === null);
    else
      check(
        actor !== p.author_person_id &&
          (row.decision_note === null ||
            (typeof row.decision_note === "string" &&
              row.decision_note.length <= 4000)),
      );
    const b =
      row.business === null
        ? null
        : parsePlanningBusiness(row.business, row.trip_id);
    if (b) {
      check(b.expense_id === row.expense_id);
      exactSet(people(b, p.author_person_id), parentPeople.get(p.id)!);
    }
    const ack = governanceAck(row.acknowledgement, row, p, b);
    check(ack.decision === resolution.decision);
    stamp(row.recorded_at);
    expectedGov.set(row.id, union(parentPeople.get(p.id)!, actor));
    namespace(actor, op, "governance:" + row.id);
  }
  check(
    resolutionOps.size === govEffects.size &&
      [...resolutionOps].every((id) => govEffects.has(id)),
  );
  const operations = index(tables.expense_planning_operations_v1),
    govOperations = index(tables.planning_governance_operations_v1);
  const common =
    "id trip_id family_id actor_user_id actor_person_id operation_id original_session_id expense_id command request_sha256 status acknowledgement recorded_at";
  function original(row: Row, governance: boolean) {
    fields(row, common + (governance ? " kind proposal_id" : ""));
    check(
      row.family_id === fid &&
        row.actor_user_id === requester &&
        row.actor_person_id === requesterPerson &&
        row.id !== row.operation_id,
    );
    trip(row.trip_id);
    expenseId(row.expense_id);
    expenseId(row.original_session_id);
    hash(row.request_sha256);
    stamp(row.recorded_at);
    const c = governance
      ? parsePlanningGovernanceCommand(row.command)
      : parseExpensePlanningCommand(row.command);
    const s = c.scope;
    check(
      s.family_id === fid &&
        s.trip_id === row.trip_id &&
        s.user_id === requester &&
        s.person_id === requesterPerson &&
        s.session_id === row.original_session_id &&
        c.operation_id === row.operation_id,
    );
    namespace(
      requesterPerson,
      row.operation_id,
      (governance ? "governance:" : "direct:") + row.id,
    );
    return c;
  }
  for (const row of operations.values()) {
    const c = original(row, false) as ReturnType<
      typeof parseExpensePlanningCommand
    >;
    check(
      c.expense_id === row.expense_id &&
        ["committed", "cancelled"].includes(row.status),
    );
    if (row.status === "cancelled") {
      check(row.acknowledgement === null && !directEffects.has(row.id));
      expectedDirect.set(row.id, new Set([requesterPerson]));
    } else {
      parseExpensePlanningAck(row.acknowledgement, c);
      const e = directEffects.get(row.id);
      check(
        e &&
          e.actor_person_id === requesterPerson &&
          e.requester_owned === true &&
          e.operation_id === row.operation_id &&
          e.recorded_at === row.recorded_at &&
          same(e.acknowledgement, row.acknowledgement) &&
          same(e.business, businessFromDirect(c)),
      );
    }
  }
  for (const row of govOperations.values()) {
    const c = original(row, true) as ReturnType<
      typeof parsePlanningGovernanceCommand
    >;
    check(row.kind === c.kind);
    if (c.kind === "propose") {
      check(
        row.proposal_id === null &&
          c.context.business.expense_id === row.expense_id &&
          ["proposed", "cancelled"].includes(row.status),
      );
      if (row.status === "proposed") {
        const p = refs.get(row.id);
        check(
          p &&
            p.author_person_id === requesterPerson &&
            p.requester_owned === true &&
            p.trip_id === row.trip_id &&
            p.expense_id === row.expense_id &&
            p.command_sha256 === row.request_sha256,
        );
        governanceAck(row.acknowledgement, row, p, null);
        const pp = people(c.context.business, requesterPerson);
        exactSet(pp, parentPeople.get(p.id)!);
        expectedGov.set(row.id, pp);
      } else {
        check(!refs.has(row.id) && row.acknowledgement === null);
        expectedGov.set(row.id, new Set([requesterPerson]));
      }
    } else {
      const p = refs.get(c.proposal_id);
      check(
        p &&
          row.proposal_id === p.id &&
          row.trip_id === p.trip_id &&
          row.expense_id === p.expense_id &&
          c.command_sha256 === p.command_sha256 &&
          ["committed", "cancelled"].includes(row.status),
      );
      if (row.status === "cancelled") {
        check(row.acknowledgement === null && !govEffects.has(row.id));
        expectedGov.set(row.id, new Set([requesterPerson]));
      } else {
        const e = govEffects.get(row.id);
        check(
          e &&
            e.kind === c.kind &&
            e.actor_person_id === requesterPerson &&
            e.requester_owned === true &&
            e.operation_id === row.operation_id &&
            e.recorded_at === row.recorded_at &&
            same(e.acknowledgement, row.acknowledgement),
        );
        if (c.kind === "review")
          check(
            e.acknowledgement.decision ===
              (c.accept ? "approved" : "rejected") &&
              e.decision_note === c.note,
          );
      }
    }
  }
  // A published effect by this requester must carry its own complete original.
  for (const e of directEffects.values())
    if (e.requester_owned)
      check(e.actor_person_id === requesterPerson && operations.has(e.id));
  for (const e of govEffects.values())
    if (e.requester_owned)
      check(e.actor_person_id === requesterPerson && govOperations.has(e.id));
  for (const p of refs.values())
    if (p.requester_owned)
      check(p.author_person_id === requesterPerson && govOperations.has(p.id));
  for (const [key, expected] of [
    ["expense_planning_operation_people_v1", expectedDirect],
    ["planning_governance_people_v1", expectedGov],
  ] as const) {
    const actual = new Map(
      [...expected.keys()].map((id) => [id, new Set<string>()]),
    );
    for (const row of tables[key]) {
      fields(row, "operation_id family_id person_id");
      const set = actual.get(expenseId(row.operation_id)),
        id = person(row.person_id);
      check(set && row.family_id === fid && !set.has(id));
      set.add(id);
    }
    for (const [id, set] of expected) exactSet(set, actual.get(id)!);
  }
  return {
    format: "family.planning-export-evidence.v1" as const,
    mode: "preserve_only" as const,
    replayAllowed: false as const,
    basisRows: tables.expense_planning_basis_v1.length,
    directOriginals: operations.size,
    directEffects: directEffects.size,
    governanceOriginals: govOperations.size,
    proposals: refs.size,
    decisions: resolutions.size,
  };
}
/** Validates an owned compatibility view; retains the complete version11 document.
 * No old reader is taught to accept unknown formats and no restore writer exists. */
export function parseFamilyPlanningExport(
  value: unknown,
  references?: ExportGraphReferences,
) {
  const doc = object(value);
  check(
    new TextEncoder().encode(JSON.stringify(doc)).length <=
      FAMILY_FINANCIAL_EXPORT_MAX_BYTES,
  );
  check(
    doc.schema_version === 11 &&
      doc.financial_format === "family.financial-export.v10",
  );
  const policy = fields(
    doc.planning_restore_policy,
    "format mode command_history replay_allowed",
  );
  check(
    policy.format === "family.planning-export-policy.v1" &&
      policy.mode === "preserve_only" &&
      policy.command_history ===
        "requester_owned_with_published_effects_and_redacted_proposal_references" &&
      policy.replay_allowed === false,
  );
  const owned = structuredClone(doc),
    compatibility = structuredClone(doc);
  compatibility.schema_version = 10;
  compatibility.financial_format = "family.financial-export.v9";
  delete compatibility.planning_restore_policy;
  for (const name of PLANNING_EXPORT_TABLES) {
    delete compatibility.tables[name];
    delete compatibility.row_counts[name];
  }
  const financial = parseFamilyFinancialExport(compatibility, references);
  check(
    Object.keys(doc.tables).sort().join(",") ===
      Object.keys(doc.row_counts).sort().join(","),
  );
  const planningEvidence = graph(owned, references);
  return frozen({
    ...financial,
    schemaVersion: 11 as const,
    planningEvidence,
    snapshot: owned,
  });
}
export function readFamilyPlanningExportDocument(text: string) {
  check(
    typeof text === "string" &&
      new TextEncoder().encode(text).length <=
        FAMILY_FINANCIAL_EXPORT_MAX_BYTES,
  );
  return parseFamilyPlanningExport(JSON.parse(text));
}
