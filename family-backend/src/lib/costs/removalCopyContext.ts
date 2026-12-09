import {
  expenseId,
  expenseIdentity,
  parseExpenseScope,
} from "./expenseContract";
import type { ExpenseClientOwner } from "./expenseCommandClient";
import {
  parseTripPlanningCopyContext,
  parseTripPlanningCopyDraft,
  prepareTripPlanningCopyDraft,
  TRIP_PLANNING_COPY_MAX_BYTES,
  type TripPlanningCopyContext,
} from "./tripPlanningCopyContext";
export type RemovalCopyContext = Omit<
  TripPlanningCopyContext,
  "format" | "observation" | "policy"
> & {
  format: "family.trip-planning-copy-context.v2";
  observation: TripPlanningCopyContext["observation"] & {
    removal_history_sha256: string;
  };
  policy: TripPlanningCopyContext["policy"] & {
    removals: "immutable_source_lineage_without_replay";
  };
};
export type RemovalCopyDraft = {
  format: "family.trip-planning-copy-draft.v2";
  source_url: string;
  operation_id: string;
  title: string;
  context: RemovalCopyContext;
};
function check(v: unknown): asserts v {
  if (!v) throw Error("Invalid removal-aware copy preparation");
}
function fields(v: unknown, names: string): Record<string, any> {
  check(v && typeof v === "object" && !Array.isArray(v));
  check(Object.keys(v).sort().join(",") === names.split(" ").sort().join(","));
  return v as Record<string, any>;
}
const same = (a: unknown, b: unknown) =>
  expenseIdentity(a) === expenseIdentity(b);
function bounded(v: unknown) {
  check(
    new TextEncoder().encode(JSON.stringify(v)).length <=
      TRIP_PLANNING_COPY_MAX_BYTES,
  );
}
function freeze<T>(v: T): T {
  if (v && typeof v === "object") {
    Object.values(v).forEach(freeze);
    Object.freeze(v);
  }
  return v;
}
/** A separate validation view only. Never changes a saved source, its scope,
 * admission, opaque server digest or original dialect. */
function compatibility(c: RemovalCopyContext) {
  const { removal_history_sha256: _removal, ...observation } = c.observation;
  const { removals: _policy, ...policy } = c.policy;
  return {
    ...c,
    format: "family.trip-planning-copy-context.v1",
    observation,
    policy,
  };
}
export function parseRemovalCopyContext(value: unknown): RemovalCopyContext {
  const c = fields(
    value,
    "format scope financial planning observation policy complete admission",
  );
  bounded(c);
  check(c.format === "family.trip-planning-copy-context.v2");
  const o = fields(
    c.observation,
    "trip_revision expense_collection_revision trip_sha256 financial_sha256 planning_sha256 planning_rows_sha256 currencies_sha256 direct_history_sha256 governance_history_sha256 removal_history_sha256 source_sha256",
  );
  check(
    typeof o.removal_history_sha256 === "string" &&
      /^[a-f0-9]{64}$/.test(o.removal_history_sha256),
  );
  const p = fields(c.policy, "money fx receipts planning history removals");
  check(p.removals === "immutable_source_lineage_without_replay");
  parseTripPlanningCopyContext(compatibility(c as RemovalCopyContext));
  return freeze(structuredClone(c) as RemovalCopyContext);
}
export function parseRemovalCopyDraft(value: unknown): RemovalCopyDraft {
  const d = fields(value, "format source_url operation_id title context");
  bounded(d);
  check(d.format === "family.trip-planning-copy-draft.v2");
  const context = parseRemovalCopyContext(d.context);
  parseTripPlanningCopyDraft({
    ...d,
    format: "family.trip-planning-copy-draft.v1",
    context: compatibility(context),
  });
  return freeze({ ...structuredClone(d), context } as RemovalCopyDraft);
}
export function prepareRemovalCopyDraft(
  input: Omit<RemovalCopyDraft, "format">,
) {
  const d = fields(input, "source_url operation_id title context"),
    context = parseRemovalCopyContext(d.context);
  const old = prepareTripPlanningCopyDraft({
    ...d,
    context: compatibility(context),
  } as Parameters<typeof prepareTripPlanningCopyDraft>[0]);
  return parseRemovalCopyDraft({
    ...old,
    format: "family.trip-planning-copy-draft.v2",
    context,
  });
}
/** A changed observation invalidates a draft. It never rewrites its original. */
export function assertRemovalCopyDraftCurrent(
  draft: RemovalCopyDraft,
  context: RemovalCopyContext,
) {
  check(
    same(
      parseRemovalCopyDraft(draft).context,
      parseRemovalCopyContext(context),
    ),
  );
}
const source = (raw: string) => {
  const u = new URL(raw);
  check(
    ["https:", "http:"].includes(u.protocol) &&
      !u.username &&
      !u.password &&
      !u.hash &&
      !u.search &&
      u.pathname === "/",
  );
  return u.origin;
};
export function createRemovalCopyContextReader(
  port: (trip: string) => Promise<unknown>,
  owner: ExpenseClientOwner,
) {
  const surface = owner.surface;
  check(surface === "web" || surface === "native");
  return async (trip: string) => {
    const tid = expenseId(trip);
    owner.assertCurrent();
    const opening = parseExpenseScope(owner.scope(tid)),
      origin = source(owner.source());
    check(opening.trip_id === tid);
    const fence = () => {
      owner.assertCurrent();
      check(
        owner.surface === surface &&
          origin === source(owner.source()) &&
          same(opening, parseExpenseScope(owner.scope(tid))),
      );
    };
    let raw: unknown;
    try {
      fence();
      raw = await port(tid);
    } finally {
      fence();
    }
    const c = parseRemovalCopyContext(raw);
    check(same(c.scope, opening));
    fence();
    return c;
  };
}
