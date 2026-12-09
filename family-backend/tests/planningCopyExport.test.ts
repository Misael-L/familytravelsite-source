import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  parseFamilyPlanningCopyExport as parse,
  readFamilyPlanningCopyExportDocument as read,
  PLANNING_COPY_EXPORT_TABLES as names,
} from "../src/lib/exports/planningCopyExport";
import { parseFamilyPlanningExport } from "../src/lib/exports/planningExport";
import { parseFamilyFinancialExport } from "../src/lib/exports/familyFinancialExport";
const fixture = JSON.parse(
  readFileSync(
    process.env.FAMILY_PLANNING_COPY_EXPORT_SQL_FIXTURE ??
      resolve(import.meta.dirname, "planningCopyExportSqlFixture.json"),
    "utf8",
  ),
);
const r = fixture.records;
const sample = () => structuredClone(r.export_document);
const tables = (d: any) => d.tables;
const effect = (d: any) =>
  tables(d).planning_copy_effects_v1.find(
    (e: any) => e.acknowledgement.financial_origins.length > 0,
  );
const original = (d: any) =>
  tables(d).planning_copy_operations_v1.find((o: any) => o.id === effect(d).id);
const source = (d: any) => effect(d).source_business;
const ack = (d: any) => effect(d).acknowledgement;
const other = "ef292000-0000-4000-8000-000000000001";
function counts(d: any) {
  for (const n of Object.keys(d.tables)) d.row_counts[n] = d.tables[n].length;
}
describe("preserve-only planning copy export", () => {
  it("uses the exact actual-service fixture and migration bytes", () => {
    expect(fixture.format).toBe("family.planning-copy-exports292-fixture.v1");
    expect(fixture.complete && fixture.synthetic_only).toBe(true);
    expect(
      createHash("sha256")
        .update(
          readFileSync(
            resolve(
              import.meta.dirname,
              "../../supabase/migrations/20261207233454_family_planning_copy_exports.sql",
            ),
          ),
        )
        .digest("hex"),
    ).toBe(fixture.source_migration_sha256);
  });
  it.each([
    "export_document",
    "peer_export_document",
    "deleted_export_document",
  ])("preserves complete %s without rewriting its bytes", (key) => {
    const d = structuredClone(r[key]),
      before = JSON.stringify(d),
      x = parse(d);
    expect(x.schemaVersion).toBe(12);
    expect(x.copyEvidence.copies).toBe(3);
    expect(x.copyEvidence.replayAllowed).toBe(false);
    expect(JSON.stringify(x.snapshot)).toBe(before);
    expect(JSON.stringify(d)).toBe(before);
    expect(Object.isFrozen(x.snapshot.tables)).toBe(true);
  });
  it("leaves the older completed format11 document readable", () => {
    expect(parseFamilyPlanningExport(r.old_export).schemaVersion).toBe(11);
    expect(() => parse(r.old_export)).toThrow();
  });
  it("keeps older readers closed to format12", () => {
    expect(() => parseFamilyPlanningExport(sample())).toThrow();
    expect(() => parseFamilyFinancialExport(sample())).toThrow();
  });
  it("decodes bounded text through the same reader", () => {
    expect(read(JSON.stringify(sample())).schemaVersion).toBe(12);
    expect(() => read("{")).toThrow();
    expect(() => read(" ".repeat(8388609))).toThrow();
  });
  const mutations: Array<[string, (d: any) => void]> = [
    ["unknown generation", (d) => (d.schema_version = 13)],
    [
      "unknown financial format",
      (d) => (d.financial_format = "family.financial-export.v12"),
    ],
    ["replay policy", (d) => (d.copy_restore_policy.replay_allowed = true)],
    ["restore policy", (d) => (d.copy_restore_policy.mode = "restore")],
    [
      "unredacted policy",
      (d) => (d.copy_restore_policy.private_lineage = "all"),
    ],
    ["extra policy field", (d) => (d.copy_restore_policy.token = "x")],
    ["missing policy", (d) => delete d.copy_restore_policy],
    [
      "unknown table",
      (d) => {
        d.tables.unknown = [];
        d.row_counts.unknown = 0;
      },
    ],
    ["row-count mismatch", (d) => d.row_counts.planning_copy_effects_v1++],
    ["missing effects", (d) => (d.tables.planning_copy_effects_v1 = [])],
    [
      "duplicate effect",
      (d) =>
        tables(d).planning_copy_effects_v1.push(structuredClone(effect(d))),
    ],
    ["unknown effect fields", (d) => (effect(d).actor_user_id = other)],
    [
      "foreign Auth scope",
      (d) => (source(d).scope = original(d).command.scope),
    ],
    [
      "foreign financial Auth scope",
      (d) => (source(d).financial.scope = original(d).command.scope),
    ],
    [
      "foreign admission flags",
      (d) => (source(d).admission = { commands: true }),
    ],
    ["incomplete source", (d) => (source(d).complete = false)],
    ["wrong source trip", (d) => (source(d).source_trip_id = other)],
    ["negative source clock", (d) => (source(d).financial.trip_revision = -1)],
    ["wrong source revision", (d) => source(d).observation.trip_revision++],
    [
      "bad source digest",
      (d) => (source(d).observation.source_sha256 = "g".repeat(64)),
    ],
    ["source money policy", (d) => (source(d).policy.money = "copy_payments")],
    ["source row count", (d) => source(d).financial.counts.shares++],
    ["missing source expense", (d) => (source(d).financial.entries = [])],
    [
      "duplicate source expense",
      (d) =>
        source(d).financial.entries.push(
          structuredClone(source(d).financial.entries[0]),
        ),
    ],
    [
      "source wrong trip",
      (d) => (source(d).financial.entries[0].state.trip_id = other),
    ],
    [
      "source invalid date",
      (d) =>
        (source(d).financial.entries[0].created_at =
          "2026-02-31T00:00:00.000000Z"),
    ],
    [
      "source FX mismatch",
      (d) => (source(d).financial.entries[0].fx.expense_id = other),
    ],
    [
      "source unsafe amount",
      (d) =>
        (source(d).financial.entries[0].state.total_minor = 9007199254740992),
    ],
    ["missing planning source", (d) => (source(d).planning = [])],
    [
      "duplicate planning source",
      (d) => source(d).planning.push(structuredClone(source(d).planning[0])),
    ],
    ["ack wrong operation", (d) => (ack(d).operation_id = other)],
    ["ack wrong destination", (d) => (ack(d).destination_trip_id = other)],
    ["ack unknown fields", (d) => (ack(d).scope = original(d).command.scope)],
    ["ack source binding", (d) => (ack(d).source_sha256 = "0".repeat(64))],
    ["missing financial origins", (d) => (ack(d).financial_origins = [])],
    [
      "duplicate financial origin",
      (d) =>
        ack(d).financial_origins.push(
          structuredClone(ack(d).financial_origins[0]),
        ),
    ],
    ["missing planning origins", (d) => (ack(d).planning_origins = [])],
    [
      "duplicate planning origin",
      (d) =>
        ack(d).planning_origins.push(
          structuredClone(ack(d).planning_origins[0]),
        ),
    ],
    [
      "unsafe copied count clock",
      (d) =>
        (ack(d).planning_origins[0].template_planning.planning_revision = "99"),
    ],
    [
      "wrong copied count source",
      (d) => (ack(d).planning_origins[0].source_expense_id = other),
    ],
    [
      "wrong copied count destination",
      (d) => (ack(d).planning_origins[0].destination_expense_id = other),
    ],
    [
      "invalid planning origin digest",
      (d) =>
        (ack(d).planning_origins[0].source_planning_sha256 = "z".repeat(64)),
    ],
    [
      "wrong template creator",
      (d) =>
        (ack(d).financial_origins[0].template_money.created_by_person_id =
          other),
    ],
    [
      "allocated template",
      (d) => (ack(d).financial_origins[0].template_money.split_mode = "equal"),
    ],
    ["original missing", (d) => (tables(d).planning_copy_operations_v1 = [])],
    [
      "original duplicate",
      (d) =>
        tables(d).planning_copy_operations_v1.push(
          structuredClone(original(d)),
        ),
    ],
    ["original other account", (d) => (original(d).actor_user_id = other)],
    ["original other person", (d) => (original(d).actor_person_id = other)],
    [
      "original wrong session",
      (d) => (original(d).original_session_id = other),
    ],
    ["original changed command", (d) => (original(d).command.title = "")],
    [
      "original digest mismatch",
      (d) => (original(d).request_sha256 = "0".repeat(64)),
    ],
    [
      "requester-owned marker false",
      (d) => (effect(d).requester_owned = false),
    ],
    ["requester-owned nonboolean", (d) => (effect(d).requester_owned = "true")],
    ["results missing", (d) => (tables(d).planning_copy_results_v1 = [])],
    [
      "result duplicate",
      (d) =>
        tables(d).planning_copy_results_v1.push(
          structuredClone(tables(d).planning_copy_results_v1[0]),
        ),
    ],
    [
      "result wrong actor",
      (d) => (tables(d).planning_copy_results_v1[0].actor_user_id = other),
    ],
    [
      "missing planning provenance",
      (d) => (tables(d).expense_planning_copy_origins_v1 = []),
    ],
    [
      "wrong planning provenance",
      (d) =>
        (tables(
          d,
        ).expense_planning_copy_origins_v1[0].template_planning_sha256 =
          "0".repeat(64)),
    ],
    ["people closure missing", (d) => (tables(d).planning_copy_people_v1 = [])],
    [
      "people closure duplicate",
      (d) =>
        tables(d).planning_copy_people_v1.push(
          structuredClone(tables(d).planning_copy_people_v1[0]),
        ),
    ],
    [
      "people wrong Family",
      (d) => (tables(d).planning_copy_people_v1[0].family_id = other),
    ],
    [
      "people unknown copy",
      (d) => (tables(d).planning_copy_people_v1[0].copy_id = other),
    ],
    [
      "people extra person",
      (d) => (tables(d).planning_copy_people_v1[0].person_id = other),
    ],
    [
      "lineage missing",
      (d) => {
        tables(d).planning_copy_direct_history_v1 = [];
      },
    ],
    [
      "lineage duplicate",
      (d) =>
        tables(d).planning_copy_direct_history_v1.push(
          structuredClone(tables(d).planning_copy_direct_history_v1[0]),
        ),
    ],
    [
      "lineage missing source",
      (d) => (tables(d).planning_copy_direct_history_v1[0].source_id = other),
    ],
    [
      "lineage wrong copy",
      (d) => (tables(d).planning_copy_direct_history_v1[0].copy_id = other),
    ],
    [
      "lineage count mismatch",
      (d) =>
        tables(d).planning_copy_effects_v1.forEach(
          (e: any) => e.visible_lineage_counts.direct++,
        ),
    ],
    [
      "legacy new receipt missing",
      (d) => {
        const op = effect(d).operation_id;
        tables(d).expense_copy_operations_v1 = tables(
          d,
        ).expense_copy_operations_v1.filter((x: any) => x.operation_id !== op);
      },
    ],
    ["oversize", (d) => (d.padding = "x".repeat(8388608))],
  ];
  it.each(mutations)("refuses %s", (name, mutate) => {
    const d = sample();
    mutate(d);
    if (name !== "row-count mismatch") counts(d);
    expect(() => parse(d)).toThrow();
  });
  it.each(names)("requires the %s projection", (n) => {
    const d = sample();
    delete d.tables[n];
    delete d.row_counts[n];
    expect(() => parse(d)).toThrow();
  });
  it("refuses forged ownership of a foreign copy without the original", () => {
    const d = structuredClone(r.peer_export_document);
    d.tables.planning_copy_effects_v1[0].requester_owned = true;
    expect(() => parse(d)).toThrow();
  });
});
