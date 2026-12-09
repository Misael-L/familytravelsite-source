import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  parseFamilyPlanningExport,
  readFamilyPlanningExportDocument,
  PLANNING_EXPORT_TABLES,
} from "../src/lib/exports/planningExport";
import { readFamilyExportDocument } from "../src/lib/exports/familyFinancialExport";
const fixture = JSON.parse(
  readFileSync(
    process.env.FAMILY_PLANNING_EXPORT_SQL_FIXTURE ??
      resolve(import.meta.dirname, "planningExportSqlFixture.json"),
    "utf8",
  ),
);
const r = fixture.records as any;
const sample = () => structuredClone(r.export_document);
const t = (d: any) => d.tables;
const direct = (d: any) => t(d).expense_planning_effects_v1[0];
const approved = (d: any) =>
  t(d).planning_governance_effects_v1.find(
    (x: any) => x.acknowledgement.decision === "approved",
  );
const rejected = (d: any) =>
  t(d).planning_governance_effects_v1.find(
    (x: any) => x.acknowledgement.decision === "rejected",
  );
const ownDirect = (d: any) =>
  t(d).expense_planning_operations_v1.find(
    (x: any) => x.status === "committed",
  );
const ownReview = (d: any) =>
  t(d).planning_governance_operations_v1.find((x: any) => x.kind === "review");
function counts(d: any) {
  for (const name of PLANNING_EXPORT_TABLES)
    d.row_counts[name] = t(d)[name].length;
}
const other = "ef289000-0000-4000-8000-000000000001";
describe("complete preserve-only planning export", () => {
  it("binds the actual synthetic service fixture to this exact migration", () => {
    expect(fixture.format).toBe("family.planning-exports289-fixture.v1");
    expect(fixture.complete && fixture.synthetic_only).toBe(true);
    expect(
      createHash("sha256")
        .update(
          readFileSync(
            resolve(
              import.meta.dirname,
              "../../supabase/migrations/20261207221226_family_expense_planning_exports.sql",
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
  ])("validates actual worker/Storage %s without changing its data", (key) => {
    const d = structuredClone(r[key]),
      text = JSON.stringify(d),
      parsed = readFamilyPlanningExportDocument(text);
    expect(parsed.schemaVersion).toBe(11);
    expect(parsed.exactFinancial).toBe(true);
    expect(parsed.snapshot).toEqual(d);
    expect(JSON.stringify(d)).toBe(text);
    expect(
      Object.isFrozen(
        parsed.snapshot.tables.expense_planning_effects_v1[0].business.financial
          .state,
      ),
    ).toBe(true);
    expect(parsed.planningEvidence.replayAllowed).toBe(false);
    expect(parsed.planningEvidence.mode).toBe("preserve_only");
    expect(
      d.tables.expense_planning_effects_v1[0].business.financial.state
        .total_minor,
    ).toBe("9007199254740993");
  });
  it("keeps historical effects after live subject deletion", () => {
    const parsed = parseFamilyPlanningExport(r.deleted_export_document);
    expect(parsed.planningEvidence.basisRows).toBe(0);
    expect(parsed.planningEvidence.directEffects).toBe(
      r.export_document.tables.expense_planning_effects_v1.length,
    );
  });
  it("retains own cancelled originals and pending proposals without executing them", () => {
    const p = parseFamilyPlanningExport(sample());
    expect(
      p.snapshot.tables.expense_planning_operations_v1.some(
        (x: any) => x.status === "cancelled",
      ),
    ).toBe(true);
    expect(
      p.snapshot.tables.planning_governance_operations_v1.some(
        (x: any) => x.status === "proposed",
      ),
    ).toBe(true);
    expect((p as any).replay).toBeUndefined();
    expect((p as any).restore).toBeUndefined();
  });
  it("retains approved scope-free business but no rejected or withdrawn private proposal body", () => {
    const p = parseFamilyPlanningExport(sample());
    expect(approved(p.snapshot).business).not.toHaveProperty("scope");
    expect(rejected(p.snapshot).business).toBeNull();
    expect(
      t(p.snapshot).planning_governance_operations_v1.some(
        (x: any) => x.id === r.foreign_private_proposal_id,
      ),
    ).toBe(false);
  });
  it("leaves the historical reader and stored format10 intact", () => {
    const before = JSON.stringify(r.old_export);
    expect(readFamilyExportDocument(before).schemaVersion).toBe(10);
    expect(() => readFamilyExportDocument(JSON.stringify(sample()))).toThrow();
    expect(() => parseFamilyPlanningExport(r.old_export)).toThrow();
    expect(JSON.stringify(r.old_export)).toBe(before);
  });
  it.each([
    [
      "wrong generation",
      (d: any) => {
        d.schema_version = 10;
      },
    ],
    [
      "wrong financial format",
      (d: any) => {
        d.financial_format = "family.financial-export.v9";
      },
    ],
    [
      "replay policy",
      (d: any) => {
        d.planning_restore_policy.replay_allowed = true;
      },
    ],
    [
      "unknown policy field",
      (d: any) => {
        d.planning_restore_policy.execute = true;
      },
    ],
    [
      "missing policy",
      (d: any) => {
        delete d.planning_restore_policy;
      },
    ],
    [
      "incorrect row count",
      (d: any) => {
        d.row_counts.expense_planning_basis_v1++;
      },
    ],
    [
      "missing table",
      (d: any) => {
        delete t(d).planning_proposal_people_v1;
        delete d.row_counts.planning_proposal_people_v1;
      },
    ],
    [
      "live basis orphan",
      (d: any) => {
        t(d).expense_planning_basis_v1[0].expense_id = other;
      },
    ],
    [
      "foreign live Trip",
      (d: any) => {
        t(d).expense_planning_basis_v1[0].trip_id = other;
      },
    ],
    [
      "zero count",
      (d: any) => {
        t(d).expense_planning_basis_v1[0].person_count = 0;
      },
    ],
    [
      "fractional count",
      (d: any) => {
        t(d).expense_planning_basis_v1[0].day_count = 1.5;
      },
    ],
    [
      "zero stored clock",
      (d: any) => {
        t(d).expense_planning_basis_v1[0].planning_revision = "0";
      },
    ],
    [
      "numeric stored clock",
      (d: any) => {
        t(d).expense_planning_basis_v1[0].planning_revision = 2;
      },
    ],
    [
      "future basis field",
      (d: any) => {
        t(d).expense_planning_basis_v1[0].live_permissions = {};
      },
    ],
    [
      "missing basis author",
      (d: any) => {
        t(d).expense_planning_basis_v1[0].updated_by_person_id = other;
      },
    ],
    [
      "malformed timestamp",
      (d: any) => {
        direct(d).recorded_at = "tomorrow";
      },
    ],
    [
      "duplicate direct effect",
      (d: any) => {
        t(d).expense_planning_effects_v1.push(structuredClone(direct(d)));
        counts(d);
      },
    ],
    [
      "invented published scope",
      (d: any) => {
        direct(d).business.scope = {};
      },
    ],
    [
      "invented Direct authority",
      (d: any) => {
        direct(d).business.financial.authority = { direct: true };
      },
    ],
    [
      "rounded historical money",
      (d: any) => {
        direct(d).business.financial.state.total_minor = 9007199254740993;
      },
    ],
    [
      "wrong effect desired",
      (d: any) => {
        direct(d).acknowledgement.state_after.desired.day_count = 999;
      },
    ],
    [
      "wrong before clock",
      (d: any) => {
        direct(d).acknowledgement.state_before.planning_revision = "999";
      },
    ],
    [
      "wrong changed marker",
      (d: any) => {
        direct(d).acknowledgement.changed = !direct(d).acknowledgement.changed;
      },
    ],
    [
      "wrong effect digest",
      (d: any) => {
        direct(d).acknowledgement.context_sha256 = "invalid";
      },
    ],
    [
      "missing effect People",
      (d: any) => {
        t(d).expense_planning_operation_people_v1.splice(0, 1);
        counts(d);
      },
    ],
    [
      "duplicate effect Person",
      (d: any) => {
        t(d).expense_planning_operation_people_v1.push(
          structuredClone(t(d).expense_planning_operation_people_v1[0]),
        );
        counts(d);
      },
    ],
    [
      "foreign original Auth user",
      (d: any) => {
        ownDirect(d).actor_user_id = other;
      },
    ],
    [
      "foreign original Person",
      (d: any) => {
        ownDirect(d).actor_person_id = other;
      },
    ],
    [
      "wrong original session",
      (d: any) => {
        ownDirect(d).original_session_id = other;
      },
    ],
    [
      "wrong original Family",
      (d: any) => {
        ownDirect(d).command.scope.family_id = other;
      },
    ],
    [
      "omitted own original",
      (d: any) => {
        t(d).expense_planning_operations_v1.splice(
          t(d).expense_planning_operations_v1.indexOf(ownDirect(d)),
          1,
        );
        counts(d);
      },
    ],
    [
      "omitted own published effect",
      (d: any) => {
        const id = ownDirect(d).id;
        t(d).expense_planning_effects_v1 = t(
          d,
        ).expense_planning_effects_v1.filter((x: any) => x.id !== id);
        counts(d);
      },
    ],
    [
      "cancelled with acknowledgement",
      (d: any) => {
        t(d).expense_planning_operations_v1.find(
          (x: any) => x.status === "cancelled",
        ).acknowledgement = direct(d).acknowledgement;
      },
    ],
    [
      "approval missing parent",
      (d: any) => {
        t(d).planning_proposal_references_v1 = t(
          d,
        ).planning_proposal_references_v1.filter(
          (x: any) => x.id !== approved(d).proposal_id,
        );
        counts(d);
      },
    ],
    [
      "approval missing business",
      (d: any) => {
        approved(d).business = null;
      },
    ],
    [
      "approval mismatched parent digest",
      (d: any) => {
        approved(d).acknowledgement.result.business_sha256 = "0".repeat(64);
      },
    ],
    [
      "approval missing decision",
      (d: any) => {
        t(d).planning_proposal_resolutions_v1 = t(
          d,
        ).planning_proposal_resolutions_v1.filter(
          (x: any) => x.proposal_id !== approved(d).proposal_id,
        );
        counts(d);
      },
    ],
    [
      "grafted decision",
      (d: any) => {
        t(d).planning_proposal_resolutions_v1[0].operation_id = other;
      },
    ],
    [
      "decision disagrees with receipt",
      (d: any) => {
        t(d).planning_proposal_resolutions_v1.find(
          (x: any) => x.proposal_id === approved(d).proposal_id,
        ).decision = "rejected";
      },
    ],
    [
      "self approval",
      (d: any) => {
        approved(d).actor_person_id = t(d).planning_proposal_references_v1.find(
          (x: any) => x.id === approved(d).proposal_id,
        ).author_person_id;
      },
    ],
    [
      "rejected unpublished body",
      (d: any) => {
        rejected(d).business = structuredClone(approved(d).business);
      },
    ],
    [
      "unknown reviewer",
      (d: any) => {
        approved(d).actor_person_id = other;
      },
    ],
    [
      "missing proposal Person",
      (d: any) => {
        const p = t(d).planning_proposal_references_v1[0];
        t(d).planning_proposal_people_v1 = t(
          d,
        ).planning_proposal_people_v1.filter(
          (x: any) =>
            x.proposal_id !== p.id || x.person_id !== p.author_person_id,
        );
        counts(d);
      },
    ],
    [
      "foreign proposal Person",
      (d: any) => {
        t(d).planning_proposal_people_v1[0].family_id = other;
      },
    ],
    [
      "missing review People",
      (d: any) => {
        t(d).planning_governance_people_v1.splice(0, 1);
        counts(d);
      },
    ],
    [
      "missing own review",
      (d: any) => {
        t(d).planning_governance_operations_v1.splice(
          t(d).planning_governance_operations_v1.indexOf(ownReview(d)),
          1,
        );
        counts(d);
      },
    ],
    [
      "review original disagrees with decision",
      (d: any) => {
        ownReview(d).command.accept = !ownReview(d).command.accept;
      },
    ],
    [
      "private original extra field",
      (d: any) => {
        ownReview(d).foreign_auth = other;
      },
    ],
    [
      "wrong requester",
      (d: any) => {
        d.requester_user_id = other;
      },
    ],
  ] as const)("refuses %s", (_label, mutate) => {
    const d = sample();
    mutate(d);
    expect(() => parseFamilyPlanningExport(d)).toThrow();
  });
  it.each([
    "expense_planning_effects_v1",
    "planning_governance_effects_v1",
    "planning_proposal_references_v1",
  ])("rejects missing or forged ownership markers in %s", (name) => {
    const d = sample();
    delete t(d)[name][0].requester_owned;
    expect(() => parseFamilyPlanningExport(d)).toThrow();
    const q = sample();
    t(q)[name][0].requester_owned = "true";
    expect(() => parseFamilyPlanningExport(q)).toThrow();
  });
  it("refuses an unreviewed withdrawn body", () => {
    const d = sample();
    t(d).planning_governance_effects_v1.find(
      (x: any) => x.kind === "withdraw",
    ).business = approved(d).business;
    expect(() => parseFamilyPlanningExport(d)).toThrow();
  });
  it("does not infer private Auth ownership from a published Person alone", () => {
    const d = sample(),
      p = t(d).planning_proposal_references_v1.find(
        (x: any) =>
          !x.requester_owned &&
          !t(d).planning_proposal_resolutions_v1.some(
            (r: any) => r.proposal_id === x.id,
          ),
      );
    const old = p.author_person_id;
    p.author_person_id = d.requester_person_id;
    const links = t(d).planning_proposal_people_v1.filter(
      (x: any) => x.proposal_id === p.id,
    );
    for (const link of links)
      if (link.person_id === old) link.person_id = d.requester_person_id;
    t(d).planning_proposal_people_v1 = t(d).planning_proposal_people_v1.filter(
      (x: any, n: number, a: any[]) =>
        a.findIndex(
          (y: any) =>
            y.proposal_id === x.proposal_id && y.person_id === x.person_id,
        ) === n,
    );
    counts(d);
    expect(parseFamilyPlanningExport(d).planningEvidence.replayAllowed).toBe(
      false,
    );
  });
  it("enforces the eight MiB input bound before parsing", () => {
    expect(() =>
      readFamilyPlanningExportDocument(" ".repeat(8 * 1024 * 1024 + 1)),
    ).toThrow();
  });
});
