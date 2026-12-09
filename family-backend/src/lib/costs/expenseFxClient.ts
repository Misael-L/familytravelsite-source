import {
  expenseId,
  expenseIdentity,
  parseExactExpenseDesired,
  parseExpenseScope,
  type ExpenseScope,
} from "./expenseContract";
import type { ExpenseClientOwner } from "./expenseCommandClient";
import {
  createExpenseFxContextReader,
  parseExpenseFxSelection,
  parseExpenseFxContext,
  type ExpenseFxContext,
} from "./expenseFxObservation";
import {
  parseExpenseFxOriginal,
  prepareExpenseFxOriginal,
  parseExpenseFxAck,
  parseExpenseFxOutcome,
  type ExpenseFxCommand,
  type ExpenseFxOriginal,
} from "./expenseFxCommand";
import {
  parseExpenseFxDeleteContext,
  parseExpenseFxDeleteOriginal,
  prepareExpenseFxDeleteOriginal,
  parseExpenseFxDeleteAck,
  parseExpenseFxDeleteOutcome,
  type ExpenseFxDeleteContext,
  type ExpenseFxDeleteCommand,
  type ExpenseFxDeleteOriginal,
} from "./expenseFxDelete";
export type ExpenseFxContextQuery = Parameters<
  ReturnType<typeof createExpenseFxContextReader>
>[0];
export type ExpenseFxApiAccess<T> = {
  format: "family.expense-fx-api-access.v1";
  payload: T;
  admission: { commands: boolean; native_controls: false };
};
export type ExpenseFxCommandPort = {
  context(q: ExpenseFxContextQuery): Promise<unknown>;
  save(p: ExpenseFxCommand): Promise<unknown>;
  outcome(p: ExpenseFxCommand, cancel: boolean): Promise<unknown>;
};
export type ExpenseFxDeletePort = {
  context(trip: string, expense: string): Promise<unknown>;
  save(p: ExpenseFxDeleteCommand): Promise<unknown>;
  outcome(p: ExpenseFxDeleteCommand, cancel: boolean): Promise<unknown>;
};
function check(v: unknown): asserts v {
  if (!v) throw Error("FX API context or original owner changed");
}
function object(v: unknown, keys: string) {
  check(v && typeof v === "object" && !Array.isArray(v));
  const r = v as Record<string, unknown>;
  check(Object.keys(r).sort().join(",") === keys.split(" ").sort().join(","));
  return r;
}
function freeze<T>(v: T): T {
  if (v && typeof v === "object") {
    Object.values(v).forEach(freeze);
    Object.freeze(v);
  }
  return v;
}
const same = (a: unknown, b: unknown) =>
  expenseIdentity(a) === expenseIdentity(b);
const scopeSame = (a: ExpenseScope, b: ExpenseScope, successor = false) =>
  same(successor ? { ...a, session_id: b.session_id } : a, b);
function origin(v: unknown) {
  check(typeof v === "string" && v.length <= 2048);
  const u = new URL(v);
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
/** API availability never rewrites the closed flags retained in business originals. */
export function parseExpenseFxApiAccess<T>(
  raw: unknown,
  parse: (v: unknown) => T,
): ExpenseFxApiAccess<T> {
  const r = object(raw, "format payload admission"),
    a = object(r.admission, "commands native_controls");
  check(
    r.format === "family.expense-fx-api-access.v1" &&
      typeof a.commands === "boolean" &&
      a.native_controls === false,
  );
  return freeze({
    format: r.format,
    payload: parse(r.payload),
    admission: { commands: a.commands, native_controls: false },
  });
}
export function parseExpenseFxContextQuery(
  raw: unknown,
): ExpenseFxContextQuery {
  const q = object(raw, "trip_id expense_id desired selection file_ids");
  expenseId(q.trip_id);
  expenseId(q.expense_id);
  const selection = parseExpenseFxSelection(q.selection);
  check(Array.isArray(q.file_ids) && q.file_ids.length <= 128);
  let previous = "";
  for (const id of q.file_ids) {
    expenseId(id);
    check(id > previous && id !== q.expense_id);
    previous = id;
  }
  if (selection.mode === "replace") {
    const d = parseExactExpenseDesired(q.desired, selection.source.minor_unit);
    check(d.currency_code === selection.source.currency_code);
  } else {
    let valid = false;
    for (let unit = 0; unit <= 4; unit++) {
      try {
        parseExactExpenseDesired(q.desired, unit);
        valid = true;
        break;
      } catch {
        /* The captured source unit is checked on the response. */
      }
    }
    check(valid);
  }
  return freeze(structuredClone(q) as ExpenseFxContextQuery);
}
export function expenseFxClientGuards(owner: ExpenseClientOwner) {
  const surface = owner.surface;
  check(["web", "native"].includes(surface));
  return {
    capture(
      trip: string,
      original?: { source_url: string; command: { scope: ExpenseScope } },
      successor = false,
    ) {
      owner.assertCurrent();
      expenseId(trip);
      const scope = parseExpenseScope(owner.scope(trip)),
        source = origin(owner.source());
      check(
        owner.surface === surface &&
          scope.trip_id === trip &&
          (!original ||
            (origin(original.source_url) === source &&
              scopeSame(original.command.scope, scope, successor))),
      );
      return () => {
        owner.assertCurrent();
        check(
          owner.surface === surface &&
            origin(owner.source()) === source &&
            scopeSame(scope, parseExpenseScope(owner.scope(trip))),
        );
      };
    },
    admit(a: { commands: boolean; native_controls: false }) {
      check(a.commands && surface === "web");
    },
    source: () => origin(owner.source()),
    scope: (trip: string) => parseExpenseScope(owner.scope(trip)),
  };
}
export async function expenseFxGuarded<T>(
  work: () => Promise<T>,
  fence: () => void,
) {
  try {
    return await work();
  } finally {
    fence();
  }
}
/** Host must durably retain the exact original before invoking save. No automatic replay or legacy fallback. */
export function createExpenseFxCommandClient(
  port: ExpenseFxCommandPort,
  owner: ExpenseClientOwner,
) {
  const g = expenseFxClientGuards(owner);
  return {
    async context(q: ExpenseFxContextQuery) {
      let access: ExpenseFxApiAccess<ExpenseFxContext> | undefined;
      await createExpenseFxContextReader(async (input) => {
        access = parseExpenseFxApiAccess(
          await port.context(input),
          parseExpenseFxContext,
        );
        return access.payload;
      }, owner)(q);
      check(access);
      return access;
    },
    prepare(
      raw: ExpenseFxApiAccess<ExpenseFxContext>,
      args: { operation_id: string; publication: "direct" | "propose" },
    ): ExpenseFxOriginal {
      object(args, "operation_id publication");
      const a = parseExpenseFxApiAccess(raw, parseExpenseFxContext),
        fence = g.capture(a.payload.money.scope.trip_id);
      check(
        scopeSame(
          a.payload.money.scope,
          g.scope(a.payload.money.scope.trip_id),
        ),
      );
      const p = prepareExpenseFxOriginal({
        format: "family.expense-fx-draft.v1",
        source_url: g.source(),
        ...args,
        context: a.payload,
      });
      fence();
      return p;
    },
    async save(
      raw: ExpenseFxOriginal,
      observed: ExpenseFxApiAccess<ExpenseFxContext>,
    ) {
      const o = parseExpenseFxOriginal(raw),
        a = parseExpenseFxApiAccess(observed, parseExpenseFxContext),
        p = o.command,
        fence = g.capture(p.scope.trip_id, o);
      check(same(a.payload, p.context));
      g.admit(a.admission);
      const result = parseExpenseFxAck(
        await expenseFxGuarded(() => port.save(p), fence),
        p,
      );
      fence();
      check(
        result.status ===
          (p.publication === "direct" ? "committed" : "proposed"),
      );
      return result;
    },
    async outcome(raw: ExpenseFxOriginal, cancel = false) {
      check(typeof cancel === "boolean");
      const o = parseExpenseFxOriginal(raw),
        p = o.command,
        fence = g.capture(p.scope.trip_id, o, true);
      const result = parseExpenseFxOutcome(
        await expenseFxGuarded(() => port.outcome(p, cancel), fence),
        p,
      );
      fence();
      check(
        scopeSame(
          parseExpenseScope(result.current_scope),
          g.scope(p.scope.trip_id),
        ),
      );
      return result;
    },
  };
}
export function createExpenseFxDeleteClient(
  port: ExpenseFxDeletePort,
  owner: ExpenseClientOwner,
) {
  const g = expenseFxClientGuards(owner);
  return {
    async context(trip: string, expense: string) {
      expenseId(expense);
      const fence = g.capture(trip);
      const a = parseExpenseFxApiAccess(
        await expenseFxGuarded(() => port.context(trip, expense), fence),
        parseExpenseFxDeleteContext,
      );
      fence();
      check(
        a.payload.money.expense_id === expense &&
          scopeSame(a.payload.money.scope, g.scope(trip)),
      );
      return a;
    },
    prepare(
      raw: ExpenseFxApiAccess<ExpenseFxDeleteContext>,
      args: { operation_id: string; publication: "direct" | "propose" },
    ): ExpenseFxDeleteOriginal {
      object(args, "operation_id publication");
      const a = parseExpenseFxApiAccess(raw, parseExpenseFxDeleteContext),
        fence = g.capture(a.payload.money.scope.trip_id);
      check(
        scopeSame(
          a.payload.money.scope,
          g.scope(a.payload.money.scope.trip_id),
        ),
      );
      const p = prepareExpenseFxDeleteOriginal({
        source_url: g.source(),
        ...args,
        context: a.payload,
      });
      fence();
      return p;
    },
    async save(
      raw: ExpenseFxDeleteOriginal,
      observed: ExpenseFxApiAccess<ExpenseFxDeleteContext>,
    ) {
      const o = parseExpenseFxDeleteOriginal(raw),
        a = parseExpenseFxApiAccess(observed, parseExpenseFxDeleteContext),
        p = o.command,
        fence = g.capture(p.scope.trip_id, o);
      check(same(a.payload, p.context));
      g.admit(a.admission);
      const result = parseExpenseFxDeleteAck(
        await expenseFxGuarded(() => port.save(p), fence),
        p,
      );
      fence();
      check(
        result.status ===
          (p.publication === "direct" ? "committed" : "proposed"),
      );
      return result;
    },
    async outcome(raw: ExpenseFxDeleteOriginal, cancel = false) {
      check(typeof cancel === "boolean");
      const o = parseExpenseFxDeleteOriginal(raw),
        p = o.command,
        fence = g.capture(p.scope.trip_id, o, true);
      const result = parseExpenseFxDeleteOutcome(
        await expenseFxGuarded(() => port.outcome(p, cancel), fence),
        p,
      );
      fence();
      check(
        scopeSame(
          parseExpenseScope(result.current_scope),
          g.scope(p.scope.trip_id),
        ),
      );
      return result;
    },
  };
}
