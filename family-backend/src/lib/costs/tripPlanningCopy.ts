import {
  expenseId,
  expenseIdentity,
  parseExpenseScope,
  type ExpenseScope,
} from "./expenseContract";
import type { ExpenseClientOwner } from "./expenseCommandClient";
import {
  parseTripPlanningCopyContext,
  type TripPlanningCopyContext,
} from "./tripPlanningCopyContext";
import {
  parseExpensePlanningState,
  type ExpensePlanningState,
} from "./expensePlanning";
import {
  parseTripFxCopyOutcome,
  type ExpenseFxCopyOrigin,
  type TripFxCopyReceipt,
} from "./expenseFxCopy";
import { decimalToMinor, minorToDecimal } from "./exactMoney";
export type TripPlanningCopyWriteContext = {
  format: "family.trip-planning-copy-write-context.v1";
  context: TripPlanningCopyContext;
  admission: { commands: true; native_controls: false };
};
export type TripPlanningCopyCommand = {
  format: "family.trip-planning-copy-command.v1";
  operation_id: string;
  source_trip_id: string;
  scope: ExpenseScope;
  title: string;
  context: TripPlanningCopyContext;
};
export type TripPlanningCopyOriginal = {
  format: "family.trip-planning-copy-original.v1";
  source_url: string;
  command: TripPlanningCopyCommand;
};
export type ExpensePlanningCopyOrigin = {
  format: "family.expense-planning-copy-origin.v1";
  operation_id: string;
  source_expense_id: string;
  destination_expense_id: string;
  source_planning: ExpensePlanningState;
  source_planning_sha256: string;
  template_planning: ExpensePlanningState;
  template_planning_sha256: string;
};
export type TripPlanningCopyReceipt = Omit<TripFxCopyReceipt, "copy_format"> & {
  copy_format: "family.trip-planning-copy.v1";
  planning: {
    clock_policy: "independent_destination_clock";
    history_policy: "source_lineage_without_replay";
    source_sha256: string;
  };
};
export type TripPlanningCopyAck = {
  format: "family.trip-planning-copy-ack.v1";
  operation_id: string;
  source_trip_id: string;
  destination_trip_id: string;
  source_sha256: string;
  receipt: TripPlanningCopyReceipt;
  financial_origins: ExpenseFxCopyOrigin[];
  planning_origins: ExpensePlanningCopyOrigin[];
  read_current_required: true;
};
export type TripPlanningCopyOutcome = {
  format: "family.trip-planning-copy-outcome.v1";
  operation_id: string;
  current_scope: ExpenseScope;
  status: "unknown" | "committed";
  acknowledgement: TripPlanningCopyAck | null;
};
export type TripPlanningCopyPort = {
  /** Independently authenticated adapters. No raw-table or legacy-copy fallback. */
  writeContext(trip: string): Promise<unknown>;
  save(command: TripPlanningCopyCommand): Promise<unknown>;
  outcome(command: TripPlanningCopyCommand): Promise<unknown>;
};
function check(ok: unknown): asserts ok {
  if (!ok) throw Error("Invalid exact planning trip copy protocol");
}
function fields(value: unknown, names: string): Record<string, any> {
  check(value && typeof value === "object" && !Array.isArray(value));
  const row = value as Record<string, any>,
    keys = names.split(" ");
  check(
    Object.keys(row).length === keys.length &&
      keys.every((k) => Object.prototype.hasOwnProperty.call(row, k)),
  );
  return row;
}
function freeze<T>(value: T): T {
  if (value && typeof value === "object") {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}
function bounded(value: unknown) {
  check(new TextEncoder().encode(JSON.stringify(value)).length <= 8388608);
}
function hash(value: unknown) {
  check(typeof value === "string" && /^[a-f0-9]{64}$/.test(value));
}
const same = (a: unknown, b: unknown) =>
  expenseIdentity(a) === expenseIdentity(b);
function origin(value: unknown) {
  check(typeof value === "string" && value.length <= 2048);
  const u = new URL(value);
  check(
    ["http:", "https:"].includes(u.protocol) &&
      !u.username &&
      !u.password &&
      !u.search &&
      !u.hash &&
      u.pathname === "/",
  );
  return u.origin;
}
export function parseTripPlanningCopyWriteContext(
  value: unknown,
): TripPlanningCopyWriteContext {
  const w = fields(value, "format context admission");
  bounded(w);
  check(w.format === "family.trip-planning-copy-write-context.v1");
  parseTripPlanningCopyContext(w.context);
  check(
    same(fields(w.admission, "commands native_controls"), {
      commands: true,
      native_controls: false,
    }),
  );
  return freeze(structuredClone(w) as TripPlanningCopyWriteContext);
}
export function parseTripPlanningCopyCommand(
  value: unknown,
): TripPlanningCopyCommand {
  const p = fields(
    value,
    "format operation_id source_trip_id scope title context",
  );
  bounded(p);
  check(p.format === "family.trip-planning-copy-command.v1");
  const op = expenseId(p.operation_id),
    trip = expenseId(p.source_trip_id),
    scope = parseExpenseScope(p.scope),
    context = parseTripPlanningCopyContext(p.context);
  check(
    op !== trip &&
      !context.financial.entries.some((e) => e.state.id === op) &&
      scope.trip_id === trip &&
      same(scope, context.scope),
  );
  check(
    typeof p.title === "string" &&
      p.title.length > 0 &&
      p.title.length <= 200 &&
      p.title === p.title.trim() &&
      !/[\u0000-\u001f\u007f]/.test(p.title),
  );
  return freeze(structuredClone(p) as TripPlanningCopyCommand);
}
export function parseTripPlanningCopyOriginal(
  value: unknown,
): TripPlanningCopyOriginal {
  const o = fields(value, "format source_url command");
  bounded(o);
  check(
    o.format === "family.trip-planning-copy-original.v1" &&
      o.source_url === origin(o.source_url),
  );
  parseTripPlanningCopyCommand(o.command);
  return freeze(structuredClone(o) as TripPlanningCopyOriginal);
}
/** Requires an admitted write context; the older non-executable draft cannot be dispatched. */
export function prepareTripPlanningCopyOriginal(input: {
  source_url: string;
  operation_id: string;
  title: string;
  write_context: TripPlanningCopyWriteContext;
}) {
  const i = fields(input, "source_url operation_id title write_context"),
    w = parseTripPlanningCopyWriteContext(i.write_context);
  return parseTripPlanningCopyOriginal({
    format: "family.trip-planning-copy-original.v1",
    source_url: origin(i.source_url),
    command: {
      format: "family.trip-planning-copy-command.v1",
      operation_id: i.operation_id,
      source_trip_id: w.context.scope.trip_id,
      scope: w.context.scope,
      title: typeof i.title === "string" ? i.title.trim() : i.title,
      context: w.context,
    },
  });
}
/** Data-only validation. An owned compatibility view retains the preceding exact
 * money/FX rules; the returned new receipt is never rewritten or replayed. */
export function parseTripPlanningCopyAck(
  value: unknown,
  command: TripPlanningCopyCommand,
): TripPlanningCopyAck {
  const p = parseTripPlanningCopyCommand(command),
    a = fields(
      value,
      "format operation_id source_trip_id destination_trip_id source_sha256 receipt financial_origins planning_origins read_current_required",
    );
  bounded(a);
  check(
    a.format === "family.trip-planning-copy-ack.v1" &&
      a.operation_id === p.operation_id &&
      a.source_trip_id === p.source_trip_id &&
      expenseId(a.destination_trip_id) !== p.source_trip_id &&
      a.source_sha256 === p.context.observation.source_sha256 &&
      a.read_current_required === true,
  );
  const receipt = fields(
    a.receipt,
    "trip_id occasion financial copy_format proposal_id reminder_days audience_branch_id proposed_by_person_id planning",
  );
  check(
    receipt.copy_format === "family.trip-planning-copy.v1" &&
      receipt.trip_id === a.destination_trip_id,
  );
  check(
    same(
      fields(receipt.planning, "clock_policy history_policy source_sha256"),
      {
        clock_policy: "independent_destination_clock",
        history_policy: "source_lineage_without_replay",
        source_sha256: a.source_sha256,
      },
    ),
  );
  const { planning: _policy, ...financialReceipt } = structuredClone(receipt);
  parseTripFxCopyOutcome({
    format: "family.trip-fx-copy-outcome.v1",
    operation_id: p.operation_id,
    source_trip_id: p.source_trip_id,
    scope: p.scope,
    receipt: { ...financialReceipt, copy_format: "family.trip-fx-copy.v1" },
    origins: a.financial_origins,
    admission: { commands: false, native_controls: false },
  });
  check(
    Array.isArray(a.planning_origins) &&
      a.planning_origins.length === p.context.planning.length &&
      a.financial_origins.length === p.context.financial.entries.length,
  );
  const sourceMoney = new Map(
      p.context.financial.entries.map((e) => [e.state.id, e]),
    ),
    sourcePlanning = new Map(p.context.planning.map((e) => [e.expense_id, e])),
    financialBySource = new Map<string, ExpenseFxCopyOrigin>();
  const bookings = new Map<string, string>();
  for (const raw of a.financial_origins as ExpenseFxCopyOrigin[]) {
    const source = sourceMoney.get(raw.source_expense_id);
    check(source && !financialBySource.has(raw.source_expense_id));
    financialBySource.set(raw.source_expense_id, raw);
    const before = source.state,
      after = raw.template_money;
    check(
      raw.source_expense_revision === before.expense_revision &&
        same(raw.source_fx, source.fx),
    );
    for (const key of [
      "name",
      "category",
      "currency_code",
      "expense_date",
      "note",
      "sort_order",
    ] as const)
      check(same(before[key], after[key]));
    check(
      decimalToMinor(
        minorToDecimal(before.total_minor, before.currency_minor_unit),
        after.currency_minor_unit,
      ).toString() === after.total_minor,
    );
    if (before.reservation_id === null) check(after.reservation_id === null);
    else {
      check(
        after.reservation_id !== null &&
          before.reservation_id !== after.reservation_id,
      );
      if (bookings.has(before.reservation_id))
        check(bookings.get(before.reservation_id) === after.reservation_id);
      else {
        check(![...bookings.values()].includes(after.reservation_id));
        bookings.set(before.reservation_id, after.reservation_id);
      }
    }
  }
  let previous = "";
  for (const raw of a.planning_origins) {
    const o = fields(
        raw,
        "format operation_id source_expense_id destination_expense_id source_planning source_planning_sha256 template_planning template_planning_sha256",
      ),
      source = sourcePlanning.get(expenseId(o.source_expense_id)),
      f = financialBySource.get(o.source_expense_id);
    check(
      o.format === "family.expense-planning-copy-origin.v1" &&
        o.operation_id === p.operation_id &&
        o.source_expense_id > previous &&
        source &&
        f &&
        o.destination_expense_id === f.destination_expense_id,
    );
    previous = o.source_expense_id;
    const before = parseExpensePlanningState(o.source_planning),
      after = parseExpensePlanningState(o.template_planning);
    hash(o.source_planning_sha256);
    hash(o.template_planning_sha256);
    check(
      same(before, source) &&
        after.expense_id === o.destination_expense_id &&
        same(after.desired, before.desired),
    );
    check(
      after.planning_revision ===
        (before.desired.person_count === null &&
        before.desired.day_count === null
          ? "0"
          : "1"),
    );
  }
  return freeze(structuredClone(a) as TripPlanningCopyAck);
}
export function parseTripPlanningCopyOutcome(
  value: unknown,
  command: TripPlanningCopyCommand,
): TripPlanningCopyOutcome {
  const p = parseTripPlanningCopyCommand(command),
    o = fields(
      value,
      "format operation_id current_scope status acknowledgement",
    );
  bounded(o);
  const current = parseExpenseScope(o.current_scope),
    { session_id: _old, ...oldScope } = p.scope,
    { session_id: _new, ...currentScope } = current;
  check(
    o.format === "family.trip-planning-copy-outcome.v1" &&
      o.operation_id === p.operation_id &&
      same(oldScope, currentScope) &&
      ["unknown", "committed"].includes(o.status),
  );
  if (o.status === "unknown") check(o.acknowledgement === null);
  else parseTripPlanningCopyAck(o.acknowledgement, p);
  return freeze(structuredClone(o) as TripPlanningCopyOutcome);
}
export function createTripPlanningCopyClient(
  port: TripPlanningCopyPort,
  owner: ExpenseClientOwner,
) {
  const surface = owner.surface;
  check(surface === "web" || surface === "native");
  function lifetime(
    trip: string,
    source?: string,
    original?: ExpenseScope,
    write = false,
  ) {
    owner.assertCurrent();
    const url = origin(owner.source()),
      scope = parseExpenseScope(owner.scope(trip));
    check(scope.trip_id === trip);
    if (source !== undefined) check(url === source);
    if (write) check(surface === "web");
    if (original) {
      const { session_id: _a, ...a } = scope,
        { session_id: _b, ...b } = original;
      check(write ? same(scope, original) : same(a, b));
    }
    const fence = () => {
      owner.assertCurrent();
      check(
        owner.surface === surface &&
          origin(owner.source()) === url &&
          same(parseExpenseScope(owner.scope(trip)), scope),
      );
    };
    fence();
    return { scope, fence };
  }
  return {
    async writeContext(trip: string) {
      const id = expenseId(trip),
        { scope, fence } = lifetime(id, undefined, undefined, true);
      let raw: unknown;
      try {
        raw = await port.writeContext(id);
      } finally {
        fence();
      }
      const w = parseTripPlanningCopyWriteContext(raw);
      check(same(w.context.scope, scope));
      fence();
      return w;
    },
    async save(original: TripPlanningCopyOriginal) {
      const o = parseTripPlanningCopyOriginal(original),
        { fence } = lifetime(
          o.command.source_trip_id,
          o.source_url,
          o.command.scope,
          true,
        );
      let raw: unknown;
      try {
        raw = await port.save(structuredClone(o.command));
      } finally {
        fence();
      }
      const ack = parseTripPlanningCopyAck(raw, o.command);
      fence();
      return ack;
    },
    async outcome(original: TripPlanningCopyOriginal) {
      const o = parseTripPlanningCopyOriginal(original),
        { scope, fence } = lifetime(
          o.command.source_trip_id,
          o.source_url,
          o.command.scope,
        );
      let raw: unknown;
      try {
        raw = await port.outcome(structuredClone(o.command));
      } finally {
        fence();
      }
      const outcome = parseTripPlanningCopyOutcome(raw, o.command);
      check(same(outcome.current_scope, scope));
      fence();
      return outcome;
    },
  };
}
