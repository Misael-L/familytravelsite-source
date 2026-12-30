/** Observed lifecycle originals. An acknowledgement describes history, not current Trip state. */
export type TripLifecycleAction = "archive" | "unarchive" | "trash" | "restore";
export type TripLifecycleScope = {
  version: 1;
  layer: "published";
  trip_id: string;
  family_id: string;
  user_id: string;
  person_id: string;
  session_id: string;
};
export type TripLifecycleState = {
  revision: number;
  archived_at: string | null;
  deleted_at: string | null;
};
export type TripLifecycleContext = {
  format: "family.trip-lifecycle-context.v1";
  scope: TripLifecycleScope;
  trip: TripLifecycleState;
  admission: { commands: true; native_controls: false };
};
export type TripLifecycleCommand = {
  format: "family.trip-lifecycle-command.v1";
  operation_id: string;
  scope: TripLifecycleScope;
  action: TripLifecycleAction;
  expected_revision: number;
};
export type TripLifecycleAck = {
  format: "family.trip-lifecycle-ack.v1";
  operation_id: string;
  trip_id: string;
  action: TripLifecycleAction;
  status: "committed" | "cancelled";
  changed: boolean | null;
  revision_before: number;
  revision_after: number | null;
  archived_at: string | null;
  deleted_at: string | null;
  read_current_required: true;
};
export type TripLifecycleOutcome = {
  format: "family.trip-lifecycle-outcome.v1";
  operation_id: string;
  current_scope: TripLifecycleScope;
  status: "committed" | "cancelled" | "unknown";
  acknowledgement: TripLifecycleAck | null;
};
function requireValue(value: unknown): asserts value {
  if (!value) throw new Error("Invalid Trip lifecycle original or response");
}
function record(value: unknown, fields: string): Record<string, unknown> {
  requireValue(value && typeof value === "object" && !Array.isArray(value));
  const row = value as Record<string, unknown>,
    keys = fields.split(" ");
  requireValue(
    Object.keys(row).length === keys.length &&
      keys.every((k) => Object.prototype.hasOwnProperty.call(row, k)),
  );
  return row;
}
function uuid(value: unknown): string {
  requireValue(
    typeof value === "string" &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(
        value,
      ),
  );
  return value;
}
function revision(value: unknown): number {
  requireValue(
    typeof value === "number" && Number.isSafeInteger(value) && value > 0,
  );
  return value;
}
function timestamp(value: unknown): string | null {
  if (value === null) return null;
  requireValue(
    typeof value === "string" &&
      /^\d{4}-\d{2}-\d{2}T/.test(value) &&
      Number.isFinite(Date.parse(value)),
  );
  return value;
}
function action(value: unknown): TripLifecycleAction {
  requireValue(
    value === "archive" ||
      value === "unarchive" ||
      value === "trash" ||
      value === "restore",
  );
  return value;
}
export function parseTripLifecycleScope(value: unknown): TripLifecycleScope {
  const r = record(
    value,
    "version layer trip_id family_id user_id person_id session_id",
  );
  requireValue(r.version === 1 && r.layer === "published");
  return {
    version: 1,
    layer: "published",
    trip_id: uuid(r.trip_id),
    family_id: uuid(r.family_id),
    user_id: uuid(r.user_id),
    person_id: uuid(r.person_id),
    session_id: uuid(r.session_id),
  };
}
export function parseTripLifecycleCommand(
  value: unknown,
): TripLifecycleCommand {
  const r = record(value, "format operation_id scope action expected_revision");
  requireValue(r.format === "family.trip-lifecycle-command.v1");
  return {
    format: r.format,
    operation_id: uuid(r.operation_id),
    scope: parseTripLifecycleScope(r.scope),
    action: action(r.action),
    expected_revision: revision(r.expected_revision),
  };
}
export function parseTripLifecycleContext(
  value: unknown,
): TripLifecycleContext {
  const r = record(value, "format scope trip admission"),
    t = record(r.trip, "revision archived_at deleted_at");
  const admission = record(r.admission, "commands native_controls");
  requireValue(
    r.format === "family.trip-lifecycle-context.v1" &&
      admission.commands === true &&
      admission.native_controls === false,
  );
  requireValue(revision(t.revision) < Number.MAX_SAFE_INTEGER);
  return {
    format: r.format,
    scope: parseTripLifecycleScope(r.scope),
    trip: {
      revision: revision(t.revision),
      archived_at: timestamp(t.archived_at),
      deleted_at: timestamp(t.deleted_at),
    },
    admission: { commands: true, native_controls: false },
  };
}
export function prepareTripLifecycleCommand(
  value: unknown,
  desired: TripLifecycleAction,
  operationId: string,
): TripLifecycleCommand {
  const c = parseTripLifecycleContext(value);
  requireValue(
    !(["archive", "unarchive"].includes(desired) && c.trip.deleted_at !== null),
  );
  return parseTripLifecycleCommand({
    format: "family.trip-lifecycle-command.v1",
    operation_id: operationId,
    scope: c.scope,
    action: desired,
    expected_revision: c.trip.revision,
  });
}
export function parseTripLifecycleAck(
  value: unknown,
  original: TripLifecycleCommand,
): TripLifecycleAck {
  const p = parseTripLifecycleCommand(original);
  const r = record(
    value,
    "format operation_id trip_id action status changed revision_before revision_after archived_at deleted_at read_current_required",
  );
  requireValue(
    r.format === "family.trip-lifecycle-ack.v1" &&
      r.operation_id === p.operation_id &&
      r.trip_id === p.scope.trip_id &&
      r.action === p.action &&
      r.revision_before === p.expected_revision &&
      r.read_current_required === true,
  );
  const archived = timestamp(r.archived_at),
    deleted = timestamp(r.deleted_at);
  if (r.status === "cancelled") {
    requireValue(
      r.changed === null &&
        r.revision_after === null &&
        archived === null &&
        deleted === null,
    );
  } else {
    requireValue(
      r.status === "committed" &&
        typeof r.changed === "boolean" &&
        revision(r.revision_after) ===
          p.expected_revision + (r.changed ? 1 : 0),
    );
    requireValue(
      p.action === "archive"
        ? archived !== null && deleted === null
        : p.action === "unarchive"
          ? archived === null && deleted === null
          : p.action === "trash"
            ? deleted !== null
            : deleted === null,
    );
  }
  return {
    format: r.format,
    operation_id: p.operation_id,
    trip_id: p.scope.trip_id,
    action: p.action,
    status: r.status as TripLifecycleAck["status"],
    changed: r.changed as boolean | null,
    revision_before: p.expected_revision,
    revision_after: r.revision_after as number | null,
    archived_at: archived,
    deleted_at: deleted,
    read_current_required: true,
  };
}
export function parseTripLifecycleOutcome(
  value: unknown,
  original: TripLifecycleCommand,
): TripLifecycleOutcome {
  const p = parseTripLifecycleCommand(original),
    r = record(
      value,
      "format operation_id current_scope status acknowledgement",
    );
  requireValue(
    r.format === "family.trip-lifecycle-outcome.v1" &&
      r.operation_id === p.operation_id,
  );
  const current = parseTripLifecycleScope(r.current_scope);
  for (const key of [
    "version",
    "layer",
    "trip_id",
    "family_id",
    "user_id",
    "person_id",
  ] as const)
    requireValue(current[key] === p.scope[key]);
  const ack =
    r.acknowledgement === null
      ? null
      : parseTripLifecycleAck(r.acknowledgement, p);
  requireValue(
    r.status === "unknown"
      ? ack === null
      : (r.status === "committed" || r.status === "cancelled") &&
          ack?.status === r.status,
  );
  return {
    format: r.format,
    operation_id: p.operation_id,
    current_scope: current,
    status: r.status as TripLifecycleOutcome["status"],
    acknowledgement: ack,
  };
}
