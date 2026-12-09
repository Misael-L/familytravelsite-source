import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import {
  parseFamilyRemovalCopyExport as parse,
  readFamilyRemovalCopyExportDocument as read,
} from "../src/lib/exports/removalCopyExport";
const fixture = JSON.parse(
  readFileSync(
    process.env.FAMILY_REMOVAL_COPY_EXPORT_SQL_FIXTURE ??
      resolve(import.meta.dirname, "removalCopyExportSqlFixture.json"),
    "utf8",
  ),
);
it.each(Object.keys(fixture.records))(
  "preserves actual %s without mutation or replay",
  (name) => {
    const doc = structuredClone(fixture.records[name]),
      before = JSON.stringify(doc),
      result = parse(doc);
    expect(result.schemaVersion).toBe(15);
    expect(JSON.stringify(result.snapshot)).toBe(before);
    expect(JSON.stringify(doc)).toBe(before);
    expect(result.removalCopyEvidence.replayAllowed).toBe(false);
    expect(Object.isFrozen(result.snapshot.tables)).toBe(true);
    expect(read(before).snapshot).toEqual(doc);
  },
);

import { REMOVAL_COPY_EXPORT_TABLES as tables } from "../src/lib/exports/removalCopyExport";
import { parseFamilyExpenseRemovalExport as prior } from "../src/lib/exports/expenseRemovalExport";
const other = "fe300000-0000-4000-8000-000000000001",
  sample = () => structuredClone(fixture.records.owner);
const effect = (d: any) => d.tables.removal_copy_effects_v2[0],
  original = (d: any) => d.tables.removal_copy_operations_v2[0];
const recount = (d: any) => {
  for (const k of Object.keys(d.tables)) d.row_counts[k] = d.tables[k].length;
};
it("keeps export14 strict and handles no new copy history", () => {
  expect(() => prior(sample())).toThrow();
  const d = structuredClone(sample());
  for (const k of tables) d.tables[k] = [];
  d.tables.expense_copy_operations_v1 = [];
  d.tables.expense_copy_origins_v1 = [];
  d.tables.expense_fx_copy_origins_v1 = [];
  recount(d);
  expect(parse(d).removalCopyEvidence.copies).toBe(0);
});
it("preserves wide money and original v2 command/receipt formats", () => {
  const r = parse(sample());
  expect(r.snapshot.tables.removal_copy_operations_v2[0].command.format).toBe(
    "family.trip-planning-copy-command.v2",
  );
  expect(
    r.snapshot.tables.removal_copy_effects_v2[0].acknowledgement
      .financial_origins[0].template_money.total_minor,
  ).toBe("9007199254740993");
});
it.each(tables)("refuses absent, duplicate and count-mismatched %s", (key) => {
  let d = sample();
  delete d.tables[key];
  delete d.row_counts[key];
  expect(() => parse(d)).toThrow();
  d = sample();
  d.row_counts[key]++;
  expect(() => parse(d)).toThrow();
  if (d.tables[key].length) {
    d = sample();
    d.tables[key].push(structuredClone(d.tables[key][0]));
    recount(d);
    expect(() => parse(d)).toThrow();
  }
});
const mutations: [string, (d: any) => void][] = [
  ["wrong format", (d) => (d.schema_version = 14)],
  [
    "financial version",
    (d) => (d.financial_format = "family.financial-export.v13"),
  ],
  ["root extra", (d) => (d.restore = true)],
  [
    "unknown table",
    (d) => {
      d.tables.unknown = [];
      d.row_counts.unknown = 0;
    },
  ],
  ["replay", (d) => (d.removal_copy_restore_policy.replay_allowed = true)],
  [
    "policy omission",
    (d) => delete d.removal_copy_restore_policy.private_lineage,
  ],
  ["foreign original user", (d) => (original(d).actor_user_id = other)],
  ["foreign original Person", (d) => (original(d).actor_person_id = other)],
  ["foreign original Family", (d) => (original(d).family_id = other)],
  ["original session", (d) => (original(d).original_session_id = other)],
  [
    "v1 original",
    (d) =>
      (original(d).command.format = "family.trip-planning-copy-command.v1"),
  ],
  ["transaction number", (d) => (original(d).transaction_id = 1)],
  [
    "transaction overflow",
    (d) => (original(d).transaction_id = "18446744073709551616"),
  ],
  [
    "original hash binding",
    (d) => (original(d).request_sha256 = "a".repeat(64)),
  ],
  ["missing result", (d) => (d.tables.removal_copy_results_v2 = [])],
  [
    "result Family",
    (d) => (d.tables.removal_copy_results_v2[0].family_id = other),
  ],
  [
    "result destination",
    (d) => (d.tables.removal_copy_results_v2[0].destination_trip_id = other),
  ],
  [
    "result ack",
    (d) =>
      (d.tables.removal_copy_results_v2[0].acknowledgement.source_sha256 =
        "a".repeat(64)),
  ],
  ["unowned effect", (d) => (effect(d).requester_owned = false)],
  ["effect source", (d) => (effect(d).source_trip_id = other)],
  ["effect destination", (d) => (effect(d).destination_trip_id = other)],
  ["effect actor", (d) => (effect(d).actor_person_id = other)],
  ["effect unknown", (d) => (effect(d).actor_user_id = other)],
  [
    "public Auth scope",
    (d) =>
      (effect(d).source_business.financial.scope = original(d).command.scope),
  ],
  [
    "public source format",
    (d) =>
      (effect(d).source_business.format =
        "family.trip-planning-copy-business.v1"),
  ],
  [
    "public removal policy",
    (d) => (effect(d).source_business.policy.removals = "replay"),
  ],
  [
    "removal receipt policy",
    (d) =>
      (effect(d).acknowledgement.receipt.removals.history_policy = "replay"),
  ],
  [
    "removal receipt digest",
    (d) =>
      (effect(d).acknowledgement.receipt.removals.source_sha256 = "a".repeat(
        64,
      )),
  ],
  [
    "unbound removal digest",
    (d) =>
      (effect(d).source_business.observation.removal_history_sha256 =
        "a".repeat(64)),
  ],
  [
    "ack v1",
    (d) =>
      (effect(d).acknowledgement.format = "family.trip-planning-copy-ack.v1"),
  ],
  [
    "receipt v1",
    (d) =>
      (effect(d).acknowledgement.receipt.copy_format =
        "family.trip-planning-copy.v1"),
  ],
  [
    "missing planning origin",
    (d) => (d.tables.expense_removal_copy_planning_origins_v2 = []),
  ],
  [
    "origin clock",
    (d) =>
      (d.tables.expense_removal_copy_planning_origins_v2[0].template_planning.planning_revision =
        "2"),
  ],
  [
    "origin desired",
    (d) =>
      (d.tables.expense_removal_copy_planning_origins_v2[0].template_planning.desired.person_count = 99),
  ],
  [
    "origin source",
    (d) =>
      (d.tables.expense_removal_copy_planning_origins_v2[0].source_expense_id =
        other),
  ],
  [
    "shared receipt mismatch",
    (d) =>
      (d.tables.expense_copy_operations_v1[0].result.removals.source_sha256 =
        "a".repeat(64)),
  ],
  ["shared receipt omitted", (d) => (d.tables.expense_copy_operations_v1 = [])],
  ["people closure", (d) => (d.tables.removal_copy_people_v2 = [])],
  [
    "people foreign Family",
    (d) => (d.tables.removal_copy_people_v2[0].family_id = other),
  ],
  [
    "frozen original omitted",
    (d) => (d.tables.removal_copy_original_history_v2 = []),
  ],
  [
    "frozen outcome omitted",
    (d) => (d.tables.removal_copy_outcome_history_v2 = []),
  ],
  [
    "frozen effect omitted",
    (d) => (d.tables.removal_copy_effect_history_v2 = []),
  ],
  [
    "frozen People omitted",
    (d) => (d.tables.removal_copy_people_history_v2 = []),
  ],
  [
    "frozen source foreign",
    (d) => (d.tables.removal_copy_original_history_v2[0].source_id = other),
  ],
  [
    "frozen copy foreign",
    (d) => (d.tables.removal_copy_original_history_v2[0].copy_id = other),
  ],
  [
    "frozen count changed",
    (d) =>
      (effect(d).visible_lineage_counts.removal_copy_original_history_v2 = 999),
  ],
];
it.each(mutations)(
  "refuses %s without repairing or dispatching",
  (_, change) => {
    const d = sample();
    change(d);
    recount(d);
    expect(() => parse(d)).toThrow();
  },
);
it("refuses resolution without its frozen review endpoint", () => {
  const d = structuredClone(fixture.records.peer_own_copy),
    l = d.tables.removal_copy_resolution_history_v2[0];
  expect(l).toBeDefined();
  d.tables.removal_copy_original_history_v2 =
    d.tables.removal_copy_original_history_v2.filter(
      (x: any) => x.source_id === l.source_id,
    );
  recount(d);
  expect(() => parse(d)).toThrow();
});
it("refuses invalid JSON and oversized bytes before decoding an export", () => {
  expect(() => read("{")).toThrow();
  expect(() => read(" ".repeat(8388609))).toThrow();
});
