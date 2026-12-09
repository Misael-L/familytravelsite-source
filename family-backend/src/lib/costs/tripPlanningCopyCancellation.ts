import {
  expenseId,
  expenseIdentity,
  parseExpenseScope,
} from "./expenseContract";
import type { ExpenseClientOwner } from "./expenseCommandClient";
import {
  parseTripPlanningCopyOriginal,
  parseTripPlanningCopyOutcome,
  type TripPlanningCopyOriginal,
  type TripPlanningCopyCommand,
  type TripPlanningCopyAck,
} from "./tripPlanningCopy";
export type TripPlanningCopyCancellation = {
  format: "family.trip-planning-copy-cancelled.v1";
  operation_id: string;
  source_trip_id: string;
  original_session_id: string;
  command_sha256: string;
  cancelled_at: string;
  read_current_required: true;
};
export type TripPlanningCopyRecoveryOutcome = {
  format: "family.trip-planning-copy-outcome.v2";
  operation_id: string;
  current_scope: ReturnType<typeof parseExpenseScope>;
  status: "unknown" | "committed" | "cancelled";
  acknowledgement: TripPlanningCopyAck | null;
  cancellation: TripPlanningCopyCancellation | null;
};
function check(ok: unknown): asserts ok {
  if (!ok) throw Error("Invalid planning copy cancellation or recovery");
}
function fields(value: unknown, names: string): Record<string, any> {
  check(value && typeof value === "object" && !Array.isArray(value));
  const row = value as Record<string, any>;
  check(
    Object.keys(row).sort().join(",") === names.split(" ").sort().join(","),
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
const same = (a: unknown, b: unknown) =>
  expenseIdentity(a) === expenseIdentity(b);
/** A server-recorded request digest is opaque evidence, not a replay credential or
 * an authenticity attestation for a separately supplied export file. */
export function parseTripPlanningCopyCancellation(
  value: unknown,
): TripPlanningCopyCancellation {
  const c = fields(
    value,
    "format operation_id source_trip_id original_session_id command_sha256 cancelled_at read_current_required",
  );
  check(
    c.format === "family.trip-planning-copy-cancelled.v1" &&
      c.read_current_required === true,
  );
  const op = expenseId(c.operation_id),
    trip = expenseId(c.source_trip_id);
  expenseId(c.original_session_id);
  check(op !== trip);
  check(
    typeof c.command_sha256 === "string" &&
      /^[a-f0-9]{64}$/.test(c.command_sha256),
  );
  const t = c.cancelled_at;
  check(
    typeof t === "string" &&
      /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}Z$/.test(t) &&
      +t.slice(0, 4) > 0 &&
      Number.isFinite(Date.parse(t)) &&
      new Date(t).toISOString().slice(0, 19) === t.slice(0, 19),
  );
  return freeze(structuredClone(c) as TripPlanningCopyCancellation);
}
export function parseTripPlanningCopyRecoveryOutcome(
  value: unknown,
  original: TripPlanningCopyOriginal,
): TripPlanningCopyRecoveryOutcome {
  const o = parseTripPlanningCopyOriginal(original),
    r = fields(
      value,
      "format operation_id current_scope status acknowledgement cancellation",
    );
  check(
    new TextEncoder().encode(JSON.stringify(r)).length <= 8388608 &&
      r.format === "family.trip-planning-copy-outcome.v2",
  );
  const current = parseExpenseScope(r.current_scope),
    { session_id: _old, ...before } = o.command.scope,
    { session_id: _current, ...after } = current;
  check(r.operation_id === o.command.operation_id && same(before, after));
  if (r.status === "cancelled") {
    check(r.acknowledgement === null);
    const c = parseTripPlanningCopyCancellation(r.cancellation);
    check(
      c.operation_id === r.operation_id &&
        c.source_trip_id === o.command.source_trip_id &&
        c.original_session_id === o.command.scope.session_id,
    );
  } else {
    check(r.cancellation === null);
    parseTripPlanningCopyOutcome(
      {
        format: "family.trip-planning-copy-outcome.v1",
        operation_id: r.operation_id,
        current_scope: current,
        status: r.status,
        acknowledgement: r.acknowledgement,
      },
      o.command,
    );
  }
  return freeze(structuredClone(r) as TripPlanningCopyRecoveryOutcome);
}
export function createTripPlanningCopyCancellationClient(
  port: {
    outcome(
      command: TripPlanningCopyCommand,
      cancel: boolean,
    ): Promise<unknown>;
  },
  owner: ExpenseClientOwner,
) {
  const surface = owner.surface;
  check(surface === "web" || surface === "native");
  async function run(original: TripPlanningCopyOriginal, cancel: boolean) {
    const o = parseTripPlanningCopyOriginal(original);
    owner.assertCurrent();
    const source = owner.source(),
      url = new URL(source);
    check(
      source === url.origin &&
        !url.username &&
        !url.password &&
        ["http:", "https:"].includes(url.protocol) &&
        source === o.source_url,
    );
    const scope = parseExpenseScope(owner.scope(o.command.source_trip_id)),
      { session_id: _a, ...current } = scope,
      { session_id: _b, ...old } = o.command.scope;
    check(
      owner.surface === surface &&
        same(current, old) &&
        (!cancel || surface === "web"),
    );
    const fence = () => {
      owner.assertCurrent();
      check(
        owner.surface === surface &&
          owner.source() === source &&
          same(scope, parseExpenseScope(owner.scope(o.command.source_trip_id))),
      );
    };
    let raw: unknown;
    try {
      fence();
      raw = await port.outcome(structuredClone(o.command), cancel);
    } finally {
      fence();
    }
    const result = parseTripPlanningCopyRecoveryOutcome(raw, o);
    check(
      same(result.current_scope, scope) &&
        (!cancel || result.status !== "unknown"),
    );
    fence();
    return result;
  }
  return {
    inspect: (original: TripPlanningCopyOriginal) => run(original, false),
    cancel: (original: TripPlanningCopyOriginal) => run(original, true),
  };
}
