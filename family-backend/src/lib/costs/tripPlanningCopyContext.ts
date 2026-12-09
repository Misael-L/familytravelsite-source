import {
  expenseId,
  expenseIdentity,
  parseExpenseScope,
  type ExpenseScope,
} from "./expenseContract";
import {
  parseExpensePlanningState,
  type ExpensePlanningState,
} from "./expensePlanning";
import {
  parseExpenseFxSnapshot,
  type ExpenseFxSnapshot,
} from "./expenseFxSnapshot";
import type { ExpenseClientOwner } from "./expenseCommandClient";

export type TripPlanningCopyContext = {
  format: "family.trip-planning-copy-context.v1";
  scope: ExpenseScope;
  financial: ExpenseFxSnapshot;
  planning: ExpensePlanningState[];
  observation: {
    trip_revision: number;
    expense_collection_revision: string;
    trip_sha256: string;
    financial_sha256: string;
    planning_sha256: string;
    planning_rows_sha256: string;
    currencies_sha256: string;
    direct_history_sha256: string;
    governance_history_sha256: string;
    source_sha256: string;
  };
  policy: {
    money: "fresh_unallocated";
    fx: "historical_origin_only";
    receipts: "excluded";
    planning: "independent_destination_clock";
    history: "source_lineage_without_replay";
  };
  complete: true;
  admission: { commands: false; native_controls: false };
};
/** Local preparation only; never a copy request, journal original or queue item. */
export type TripPlanningCopyDraft = {
  format: "family.trip-planning-copy-draft.v1";
  source_url: string;
  operation_id: string;
  title: string;
  context: TripPlanningCopyContext;
};
export const TRIP_PLANNING_COPY_MAX_BYTES = 8388608;
function check(ok: unknown): asserts ok {
  if (!ok) throw Error("Invalid observed planning copy source");
}
function fields(value: unknown, names: string): Record<string, any> {
  check(value && typeof value === "object" && !Array.isArray(value));
  const r = value as Record<string, any>,
    keys = names.split(" ");
  check(
    Object.keys(r).length === keys.length &&
      keys.every((k) => Object.prototype.hasOwnProperty.call(r, k)),
  );
  return r;
}
function freeze<T>(value: T): T {
  if (value && typeof value === "object") {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}
const same = (a: unknown, b: unknown) =>
  expenseIdentity(a) === expenseIdentity(b);
function bounded(value: unknown) {
  check(
    new TextEncoder().encode(JSON.stringify(value)).length <=
      TRIP_PLANNING_COPY_MAX_BYTES,
  );
}
function origin(value: unknown) {
  check(typeof value === "string" && value.length <= 2048);
  const u = new URL(value);
  check(
    ["https:", "http:"].includes(u.protocol) &&
      !u.username &&
      !u.password &&
      !u.search &&
      !u.hash &&
      u.pathname === "/",
  );
  return u.origin;
}
export function parseTripPlanningCopyContext(
  value: unknown,
): TripPlanningCopyContext {
  const c = fields(
    value,
    "format scope financial planning observation policy complete admission",
  );
  bounded(c);
  check(
    c.format === "family.trip-planning-copy-context.v1" && c.complete === true,
  );
  const scope = parseExpenseScope(c.scope),
    financial = parseExpenseFxSnapshot(c.financial);
  check(same(scope, financial.scope) && Array.isArray(c.planning));
  const ids = new Set(financial.entries.map((e) => e.state.id)),
    seen = new Set<string>();
  check(c.planning.length === ids.size);
  for (const value of c.planning) {
    const row = parseExpensePlanningState(value);
    check(ids.has(row.expense_id) && !seen.has(row.expense_id));
    seen.add(row.expense_id);
  }
  const o = fields(
    c.observation,
    "trip_revision expense_collection_revision trip_sha256 financial_sha256 planning_sha256 planning_rows_sha256 currencies_sha256 direct_history_sha256 governance_history_sha256 source_sha256",
  );
  check(
    o.trip_revision === financial.trip_revision &&
      o.expense_collection_revision === financial.collection_revision,
  );
  for (const key of Object.keys(o).filter((k) => k.endsWith("_sha256")))
    check(typeof o[key] === "string" && /^[a-f0-9]{64}$/.test(o[key]));
  check(
    same(fields(c.policy, "money fx receipts planning history"), {
      money: "fresh_unallocated",
      fx: "historical_origin_only",
      receipts: "excluded",
      planning: "independent_destination_clock",
      history: "source_lineage_without_replay",
    }),
  );
  check(
    same(fields(c.admission, "commands native_controls"), {
      commands: false,
      native_controls: false,
    }),
  );
  return freeze(structuredClone(c) as TripPlanningCopyContext);
}
export function parseTripPlanningCopyDraft(
  value: unknown,
): TripPlanningCopyDraft {
  const d = fields(value, "format source_url operation_id title context");
  bounded(d);
  check(d.format === "family.trip-planning-copy-draft.v1");
  origin(d.source_url);
  const op = expenseId(d.operation_id),
    c = parseTripPlanningCopyContext(d.context);
  check(
    op !== c.scope.trip_id &&
      !c.financial.entries.some((e) => e.state.id === op),
  );
  check(
    typeof d.title === "string" &&
      d.title.length > 0 &&
      d.title.length <= 200 &&
      d.title.trim() === d.title &&
      !/[\u0000-\u001f\u007f]/.test(d.title),
  );
  return freeze(structuredClone(d) as TripPlanningCopyDraft);
}
export function prepareTripPlanningCopyDraft(input: {
  source_url: string;
  operation_id: string;
  title: string;
  context: TripPlanningCopyContext;
}) {
  const d = fields(input, "source_url operation_id title context");
  return parseTripPlanningCopyDraft({
    format: "family.trip-planning-copy-draft.v1",
    source_url: origin(d.source_url),
    operation_id: d.operation_id,
    title: typeof d.title === "string" ? d.title.trim() : d.title,
    context: d.context,
  });
}
/** A fresh read may invalidate preparation; it never rebases or admits it. */
export function assertTripPlanningCopyDraftCurrent(
  draft: TripPlanningCopyDraft,
  current: TripPlanningCopyContext,
) {
  check(
    same(
      parseTripPlanningCopyDraft(draft).context,
      parseTripPlanningCopyContext(current),
    ),
  );
}
/** Independently authenticated read port. Fences also run after rejected I/O. */
export function createTripPlanningCopyContextReader(
  port: (trip: string) => Promise<unknown>,
  owner: ExpenseClientOwner,
) {
  const surface = owner.surface;
  check(surface === "web" || surface === "native");
  return async (trip: string) => {
    const tid = expenseId(trip);
    owner.assertCurrent();
    const source = origin(owner.source()),
      scope = parseExpenseScope(owner.scope(tid));
    check(scope.trip_id === tid);
    const fence = () => {
      owner.assertCurrent();
      check(
        owner.surface === surface &&
          source === origin(owner.source()) &&
          same(scope, parseExpenseScope(owner.scope(tid))),
      );
    };
    let raw: unknown;
    try {
      fence();
      raw = await port(tid);
    } finally {
      fence();
    }
    const context = parseTripPlanningCopyContext(raw);
    check(same(context.scope, scope));
    fence();
    return context;
  };
}
