import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { parseFamilyExpenseRemovalExport as parse } from "../src/lib/exports/expenseRemovalExport";
const fixture = JSON.parse(
  readFileSync(
    process.env.FAMILY_REMOVAL_EXPORT_SQL_FIXTURE ??
      resolve(import.meta.dirname, "expenseRemovalExportSqlFixture.json"),
    "utf8",
  ),
);
it.each(["owner_export", "peer_export"])("preserves actual %s", (key) => {
  const d = structuredClone(fixture.records[key]),
    before = JSON.stringify(d),
    result = parse(d);
  expect(result.schemaVersion).toBe(14);
  expect(JSON.stringify(result.snapshot)).toBe(before);
  expect(JSON.stringify(d)).toBe(before);
  expect(result.removalEvidence.replayAllowed).toBe(false);
  expect(Object.isFrozen(result.snapshot.tables)).toBe(true);
});

import {
  readFamilyExpenseRemovalExportDocument as read,
  EXPENSE_REMOVAL_EXPORT_TABLES as tables,
} from "../src/lib/exports/expenseRemovalExport";
import { parseFamilyPlanningCopyCancellationExport as prior } from "../src/lib/exports/planningCopyCancellationExport";
const other = "fe297000-0000-4000-8000-000000000001",
  sample = () => structuredClone(fixture.records.owner_export);
const originals = (d: any) => d.tables.expense_delete_originals_v2;
const cancelled = (d: any) =>
  originals(d).find((i: any) =>
    d.tables.expense_delete_outcomes_v2.some(
      (o: any) => o.original_id === i.id && o.status === "cancelled",
    ),
  );
const business = (d: any) => d.tables.expense_delete_business_v2;
const review = (d: any) => business(d).find((b: any) => b.kind === "review");
const direct = (d: any) =>
  business(d).find(
    (b: any) => b.kind === "removal" && b.status === "committed",
  );
const own = (d: any) =>
  originals(d).find((i: any) =>
    d.tables.expense_delete_outcomes_v2.some(
      (o: any) => o.original_id === i.id && o.status !== "cancelled",
    ),
  );
const recount = (d: any) => {
  for (const k of Object.keys(d.tables)) d.row_counts[k] = d.tables[k].length;
};
it("preserves deleted subjects and historical wide money without inventing a live expense", () => {
  const d = sample(),
    b = direct(d);
  expect(d.tables.trip_expenses.some((e: any) => e.id === b.expense_id)).toBe(
    false,
  );
  const p = parse(d);
  expect(
    p.snapshot.tables.expense_delete_business_v2.find((r: any) => r.id === b.id)
      .context.money.state.total_minor,
  ).toBe("9007199254740993");
});
it("keeps completed format13 as format13 and accepts an empty new history inventory", () => {
  expect(prior(fixture.records.completed_legacy_export).schemaVersion).toBe(13);
  expect(() => parse(fixture.records.completed_legacy_export)).toThrow();
  expect(() => prior(sample())).toThrow();
  const d = structuredClone(fixture.records.completed_legacy_export);
  d.schema_version = 14;
  d.financial_format = "family.financial-export.v13";
  d.removal_restore_policy = sample().removal_restore_policy;
  for (const k of tables) {
    d.tables[k] = [];
    d.row_counts[k] = 0;
  }
  expect(parse(d).removalEvidence.originals).toBe(0);
});
it("preserves a cancelled review with an opaque private parent without manufacturing parent Auth", () => {
  const d = sample(),
    base = cancelled(d),
    id = other,
    operation = "fe297000-0000-4000-8000-000000000002",
    parent = "fe297000-0000-4000-8000-000000000003";
  const row = {
    ...structuredClone(base),
    id,
    operation_id: operation,
    kind: "review",
    proposal_id: parent,
    command: {
      format: "family.expense-fx-delete-review.v2",
      operation_id: operation,
      scope: structuredClone(base.command.scope),
      proposal_id: parent,
      command_sha256: "a".repeat(64),
      decision: "approve",
      note: null,
    },
  };
  d.tables.expense_delete_originals_v2.push(row);
  d.tables.expense_delete_outcomes_v2.push({
    original_id: id,
    status: "cancelled",
    acknowledgement: null,
    recorded_at: base.recorded_at,
  });
  d.tables.expense_delete_people_v2.push({
    original_id: id,
    family_id: d.family_id,
    person_id: d.requester_person_id,
  });
  recount(d);
  expect(parse(d).removalEvidence.opaqueCancelledReviewParents).toBe(1);
});
it("bounds the UTF8 text reader, rejects broken JSON and returns detached immutable data", () => {
  const d = sample(),
    r = read(JSON.stringify(d));
  expect(r.schemaVersion).toBe(14);
  expect(() => read("{")).toThrow();
  expect(() => read(" ".repeat(8388609))).toThrow();
  d.tables.expense_delete_originals_v2[0].command.scope.user_id = other;
  expect(
    r.snapshot.tables.expense_delete_originals_v2[0].command.scope.user_id,
  ).not.toBe(other);
  expect(
    Object.isFrozen(
      r.snapshot.tables.expense_delete_originals_v2[0].command.scope,
    ),
  ).toBe(true);
});
const mutations: Array<[string, (d: any) => void]> = [
  ["wrong generation", (d) => (d.schema_version = 13)],
  [
    "wrong financial format",
    (d) => (d.financial_format = "family.financial-export.v12"),
  ],
  ["extra root field", (d) => (d.scope = {})],
  ["missing policy", (d) => delete d.removal_restore_policy],
  ["replay policy", (d) => (d.removal_restore_policy.replay_allowed = true)],
  [
    "unreviewed visibility",
    (d) => (d.removal_restore_policy.command_history = "all"),
  ],
  ["unknown policy key", (d) => (d.removal_restore_policy.extra = false)],
  [
    "missing new table",
    (d) => {
      delete d.tables.expense_delete_effects_v2;
      delete d.row_counts.expense_delete_effects_v2;
    },
  ],
  [
    "unknown table",
    (d) => {
      d.tables.extra = [];
      d.row_counts.extra = 0;
    },
  ],
  ["wrong counts", (d) => d.row_counts.expense_delete_originals_v2++],
  [
    "duplicate original",
    (d) => {
      originals(d).push(structuredClone(originals(d)[0]));
      recount(d);
    },
  ],
  ["foreign private account", (d) => (originals(d)[0].actor_user_id = other)],
  ["foreign private Person", (d) => (originals(d)[0].actor_person_id = other)],
  ["foreign Family", (d) => (originals(d)[0].family_id = other)],
  ["foreign Trip", (d) => (originals(d)[0].trip_id = other)],
  [
    "wrong original session",
    (d) => (originals(d)[0].original_session_id = other),
  ],
  ["wrong original operation", (d) => (originals(d)[0].operation_id = other)],
  ["unknown original kind", (d) => (originals(d)[0].kind = "future")],
  ["extra original key", (d) => (originals(d)[0].dispatch = true)],
  [
    "wrong command account",
    (d) => (originals(d)[0].command.scope.user_id = other),
  ],
  [
    "unknown owned command field",
    (d) => (originals(d)[0].command.writer = "v1"),
  ],
  [
    "missing outcome",
    (d) => {
      d.tables.expense_delete_outcomes_v2.pop();
      recount(d);
    },
  ],
  [
    "duplicate outcome",
    (d) => {
      d.tables.expense_delete_outcomes_v2.push(
        structuredClone(d.tables.expense_delete_outcomes_v2[0]),
      );
      recount(d);
    },
  ],
  [
    "orphaned outcome",
    (d) => (d.tables.expense_delete_outcomes_v2[0].original_id = other),
  ],
  [
    "unknown outcome state",
    (d) => (d.tables.expense_delete_outcomes_v2[0].status = "unknown"),
  ],
  [
    "cancelled acknowledgement",
    (d) =>
      (d.tables.expense_delete_outcomes_v2.find(
        (o: any) => o.status === "cancelled",
      ).acknowledgement = {}),
  ],
  [
    "own request digest differs",
    (d) => (own(d).request_sha256 = "f".repeat(64)),
  ],
  [
    "duplicate business",
    (d) => {
      business(d).push(structuredClone(business(d)[0]));
      recount(d);
    },
  ],
  ["foreign business Family", (d) => (business(d)[0].family_id = other)],
  [
    "private Auth in published context",
    (d) => (business(d)[0].context.money.scope = originals(d)[0].command.scope),
  ],
  [
    "authority in published context",
    (d) =>
      (business(d)[0].context.money.authority = {
        direct: true,
        propose: true,
      }),
  ],
  [
    "admission in published context",
    (d) =>
      (business(d)[0].context.admission = {
        commands: true,
        native_controls: true,
      }),
  ],
  [
    "published user identity",
    (d) => (business(d)[0].actor_user_id = d.requester_user_id),
  ],
  ["unknown publication", (d) => (direct(d).publication = "future")],
  ["published cancelled state", (d) => (business(d)[0].status = "cancelled")],
  ["unknown decision", (d) => (review(d).decision = "future")],
  ["foreign review parent", (d) => (review(d).proposal_id = other)],
  [
    "review context drift",
    (d) => review(d).context.planning.desired.person_count++,
  ],
  [
    "wrong acknowledgement subject",
    (d) => (direct(d).acknowledgement.expense_id = other),
  ],
  [
    "wrong acknowledgement Trip",
    (d) => (direct(d).acknowledgement.trip_id = other),
  ],
  [
    "wrong acknowledgement command digest",
    (d) => (direct(d).acknowledgement.command_sha256 = "f".repeat(64)),
  ],
  [
    "wrong acknowledgement removed flag",
    (d) => (direct(d).acknowledgement.removed = false),
  ],
  [
    "wrong direct revision",
    (d) => direct(d).acknowledgement.trip_revision_after++,
  ],
  [
    "wrong direct collection",
    (d) => (direct(d).acknowledgement.collection_revision_after = "0"),
  ],
  [
    "missing refresh requirement",
    (d) => (direct(d).acknowledgement.read_current_required = false),
  ],
  [
    "wrong parent digest",
    (d) => (review(d).acknowledgement.proposal_sha256 = "f".repeat(64)),
  ],
  [
    "wrong review context digest",
    (d) => (review(d).acknowledgement.context_sha256 = "f".repeat(64)),
  ],
  [
    "missing deletion effect",
    (d) => {
      d.tables.expense_delete_effects_v2.pop();
      recount(d);
    },
  ],
  [
    "duplicate deletion effect",
    (d) => {
      d.tables.expense_delete_effects_v2.push(
        structuredClone(d.tables.expense_delete_effects_v2[0]),
      );
      recount(d);
    },
  ],
  [
    "orphaned deletion effect",
    (d) => (d.tables.expense_delete_effects_v2[0].original_id = other),
  ],
  [
    "effect context differs",
    (d) =>
      (d.tables.expense_delete_effects_v2[0].context_sha256 = "f".repeat(64)),
  ],
  [
    "effect FX differs",
    (d) => (d.tables.expense_delete_effects_v2[0].fx_sha256 = "f".repeat(64)),
  ],
  [
    "effect planning differs",
    (d) =>
      (d.tables.expense_delete_effects_v2[0].planning_row_sha256 = "f".repeat(
        64,
      )),
  ],
  [
    "missing resolution",
    (d) => {
      d.tables.expense_delete_resolutions_v2.pop();
      recount(d);
    },
  ],
  [
    "duplicate resolution",
    (d) => {
      d.tables.expense_delete_resolutions_v2.push(
        structuredClone(d.tables.expense_delete_resolutions_v2[0]),
      );
      recount(d);
    },
  ],
  [
    "orphaned resolution reviewer",
    (d) => (d.tables.expense_delete_resolutions_v2[0].review_id = other),
  ],
  [
    "resolution decision differs",
    (d) => (d.tables.expense_delete_resolutions_v2[0].decision = "future"),
  ],
  [
    "foreign resolution Family",
    (d) => (d.tables.expense_delete_resolutions_v2[0].family_id = other),
  ],
  [
    "missing historical Person binding",
    (d) => {
      d.tables.expense_delete_people_v2.pop();
      recount(d);
    },
  ],
  [
    "duplicate People binding",
    (d) => {
      d.tables.expense_delete_people_v2.push(
        structuredClone(d.tables.expense_delete_people_v2[0]),
      );
      recount(d);
    },
  ],
  [
    "foreign bound Person",
    (d) => (d.tables.expense_delete_people_v2[0].person_id = other),
  ],
  [
    "foreign bound Family",
    (d) => (d.tables.expense_delete_people_v2[0].family_id = other),
  ],
  [
    "orphaned bound original",
    (d) => (d.tables.expense_delete_people_v2[0].original_id = other),
  ],
  ["oversized document", (d) => (d.extra = "x".repeat(8388608))],
];
it.each(mutations)("refuses %s", (label, change) => {
  const d = sample();
  change(d);
  expect(() => parse(d)).toThrow();
});
it.each(["0", "-1", "01", "1.5", "18446744073709551616"])(
  "refuses malformed transaction id %s",
  (id) => {
    const d = sample();
    originals(d)[0].transaction_id = id;
    expect(() => parse(d)).toThrow();
  },
);
it.each([
  "2026-02-31T00:00:00.000000Z",
  "0000-01-01T00:00:00.000000Z",
  "2026-01-01T00:00:00Z",
])("refuses noncanonical timestamp %s", (time) => {
  const d = sample();
  originals(d)[0].recorded_at = time;
  expect(() => parse(d)).toThrow();
});
