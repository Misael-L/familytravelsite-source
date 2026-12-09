import {
  expenseId,
  expenseIdentity,
  parseExpenseScope,
  type ExpenseScope,
} from "./expenseContract";
import type { ExpenseClientOwner } from "./expenseCommandClient";
import {
  parseRemovalCopyContext,
  type RemovalCopyContext,
} from "./removalCopyContext";
import {
  parseTripPlanningCopyCommand,
  parseTripPlanningCopyAck,
  type TripPlanningCopyAck,
} from "./tripPlanningCopy";
export type RemovalCopyCommand = {
  format: "family.trip-planning-copy-command.v2";
  operation_id: string;
  source_trip_id: string;
  scope: ExpenseScope;
  title: string;
  context: RemovalCopyContext;
};
export type RemovalCopyOriginal = {
  format: "family.trip-planning-copy-original.v2";
  source_url: string;
  command: RemovalCopyCommand;
};
export type RemovalCopyWriteContext = {
  format: "family.trip-planning-copy-write-context.v2";
  context: RemovalCopyContext;
  admission: { commands: true; native_controls: false };
};
export type RemovalCopyAck = Omit<TripPlanningCopyAck, "format" | "receipt"> & {
  format: "family.trip-planning-copy-ack.v2";
  receipt: Omit<TripPlanningCopyAck["receipt"], "copy_format"> & {
    copy_format: "family.trip-planning-copy.v2";
    removals: {
      history_policy: "immutable_source_lineage_without_replay";
      source_sha256: string;
    };
  };
};
export type RemovalCopyOutcome = {
  format: "family.trip-planning-copy-outcome.v3";
  operation_id: string;
  current_scope: ExpenseScope;
  status: "unknown" | "committed";
  acknowledgement: RemovalCopyAck | null;
};
export type RemovalCopyPort = {
  writeContext(trip: string): Promise<unknown>;
  save(command: RemovalCopyCommand): Promise<unknown>;
  outcome(command: RemovalCopyCommand): Promise<unknown>;
};
function check(v: unknown): asserts v {
  if (!v) throw Error("Invalid original removal-aware trip copy");
}
function fields(v: unknown, names: string): Record<string, any> {
  check(v && typeof v === "object" && !Array.isArray(v));
  check(Object.keys(v).sort().join(",") === names.split(" ").sort().join(","));
  return v as Record<string, any>;
}
function bounded(v: unknown) {
  check(new TextEncoder().encode(JSON.stringify(v)).length <= 8388608);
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
function origin(v: unknown) {
  check(typeof v === "string");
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
/** An isolated data-validation view only; never a retained original, request or
 * invented Auth scope. Opaque server digests are not recomputed in the client. */
function compatibility(c: RemovalCopyCommand) {
  const { removal_history_sha256: _hash, ...observation } =
    c.context.observation;
  const { removals: _policy, ...policy } = c.context.policy;
  return {
    ...c,
    format: "family.trip-planning-copy-command.v1",
    context: {
      ...c.context,
      format: "family.trip-planning-copy-context.v1",
      observation,
      policy,
    },
  };
}
export function parseRemovalCopyCommand(v: unknown): RemovalCopyCommand {
  const p = fields(v, "format operation_id source_trip_id scope title context");
  bounded(p);
  check(p.format === "family.trip-planning-copy-command.v2");
  parseRemovalCopyContext(p.context);
  parseTripPlanningCopyCommand(compatibility(p as RemovalCopyCommand));
  return freeze(structuredClone(p) as RemovalCopyCommand);
}
export function parseRemovalCopyOriginal(v: unknown): RemovalCopyOriginal {
  const o = fields(v, "format source_url command");
  bounded(o);
  check(
    o.format === "family.trip-planning-copy-original.v2" &&
      o.source_url === origin(o.source_url),
  );
  parseRemovalCopyCommand(o.command);
  return freeze(structuredClone(o) as RemovalCopyOriginal);
}
export function parseRemovalCopyWriteContext(
  v: unknown,
): RemovalCopyWriteContext {
  const w = fields(v, "format context admission");
  bounded(w);
  check(w.format === "family.trip-planning-copy-write-context.v2");
  parseRemovalCopyContext(w.context);
  check(
    same(fields(w.admission, "commands native_controls"), {
      commands: true,
      native_controls: false,
    }),
  );
  return freeze(structuredClone(w) as RemovalCopyWriteContext);
}
export function prepareRemovalCopyOriginal(v: {
  source_url: string;
  operation_id: string;
  title: string;
  write_context: RemovalCopyWriteContext;
}) {
  const i = fields(v, "source_url operation_id title write_context"),
    w = parseRemovalCopyWriteContext(i.write_context);
  return parseRemovalCopyOriginal({
    format: "family.trip-planning-copy-original.v2",
    source_url: origin(i.source_url),
    command: {
      format: "family.trip-planning-copy-command.v2",
      operation_id: i.operation_id,
      source_trip_id: w.context.scope.trip_id,
      scope: w.context.scope,
      title: typeof i.title === "string" ? i.title.trim() : i.title,
      context: w.context,
    },
  });
}
export function parseRemovalCopyAck(
  v: unknown,
  command: RemovalCopyCommand,
): RemovalCopyAck {
  const p = parseRemovalCopyCommand(command),
    a = fields(
      v,
      "format operation_id source_trip_id destination_trip_id source_sha256 receipt financial_origins planning_origins read_current_required",
    );
  bounded(a);
  check(a.format === "family.trip-planning-copy-ack.v2");
  const r = fields(
    a.receipt,
    "trip_id occasion financial copy_format proposal_id reminder_days audience_branch_id proposed_by_person_id planning removals",
  );
  check(r.copy_format === "family.trip-planning-copy.v2");
  check(
    same(fields(r.removals, "history_policy source_sha256"), {
      history_policy: "immutable_source_lineage_without_replay",
      source_sha256: p.context.observation.removal_history_sha256,
    }),
  );
  const { removals: _history, ...receipt } = r;
  parseTripPlanningCopyAck(
    {
      ...a,
      format: "family.trip-planning-copy-ack.v1",
      receipt: { ...receipt, copy_format: "family.trip-planning-copy.v1" },
    },
    parseTripPlanningCopyCommand(compatibility(p)),
  );
  return freeze(structuredClone(a) as RemovalCopyAck);
}
export function parseRemovalCopyOutcome(
  v: unknown,
  command: RemovalCopyCommand,
): RemovalCopyOutcome {
  const p = parseRemovalCopyCommand(command),
    o = fields(v, "format operation_id current_scope status acknowledgement");
  bounded(o);
  check(
    o.format === "family.trip-planning-copy-outcome.v3" &&
      o.operation_id === p.operation_id,
  );
  const s = parseExpenseScope(o.current_scope),
    { session_id: _a, ...old } = p.scope,
    { session_id: _b, ...now } = s;
  check(same(old, now));
  if (o.status === "unknown") check(o.acknowledgement === null);
  else {
    check(o.status === "committed");
    parseRemovalCopyAck(o.acknowledgement, p);
  }
  return freeze(structuredClone(o) as RemovalCopyOutcome);
}
export function createRemovalCopyClient(
  port: RemovalCopyPort,
  owner: ExpenseClientOwner,
) {
  const surface = owner.surface;
  check(surface === "web" || surface === "native");
  function lifetime(
    trip: string,
    original?: RemovalCopyOriginal,
    write = false,
  ) {
    owner.assertCurrent();
    const url = origin(owner.source()),
      scope = parseExpenseScope(owner.scope(trip));
    check(scope.trip_id === trip && (!write || surface === "web"));
    if (original) {
      check(url === original.source_url);
      const { session_id: _a, ...a } = scope,
        { session_id: _b, ...b } = original.command.scope;
      check(write ? same(scope, original.command.scope) : same(a, b));
    }
    const fence = () => {
      owner.assertCurrent();
      check(
        owner.surface === surface &&
          origin(owner.source()) === url &&
          same(scope, parseExpenseScope(owner.scope(trip))),
      );
    };
    fence();
    return { scope, fence };
  }
  return {
    async writeContext(trip: string) {
      const tid = expenseId(trip),
        { scope, fence } = lifetime(tid, undefined, true);
      let raw: unknown;
      try {
        raw = await port.writeContext(tid);
      } finally {
        fence();
      }
      const w = parseRemovalCopyWriteContext(raw);
      check(same(w.context.scope, scope));
      fence();
      return w;
    },
    async save(original: RemovalCopyOriginal) {
      const o = parseRemovalCopyOriginal(original),
        { fence } = lifetime(o.command.source_trip_id, o, true);
      let raw: unknown;
      try {
        raw = await port.save(structuredClone(o.command));
      } finally {
        fence();
      }
      const ack = parseRemovalCopyAck(raw, o.command);
      fence();
      return ack;
    },
    async outcome(original: RemovalCopyOriginal) {
      const o = parseRemovalCopyOriginal(original),
        { scope, fence } = lifetime(o.command.source_trip_id, o);
      let raw: unknown;
      try {
        raw = await port.outcome(structuredClone(o.command));
      } finally {
        fence();
      }
      const result = parseRemovalCopyOutcome(raw, o.command);
      check(same(scope, result.current_scope));
      fence();
      return result;
    },
  };
}
