import {
  parseTripLifecycleAck,
  parseTripLifecycleCommand,
  parseTripLifecycleContext,
  parseTripLifecycleOutcome,
  type TripLifecycleCommand,
} from "../../lib/trips/lifecycle";
import { getSupabaseBrowserClient } from "./client";

async function rpc(
  name: string,
  args: Record<string, unknown>,
): Promise<unknown> {
  const { data, error } = await getSupabaseBrowserClient().rpc(name, args);
  if (error) throw error;
  return data;
}
/** No implicit fallback to raw UPDATE, hard DELETE, or an unreceipted writer. */
export async function getTripLifecycleContext(tripId: string) {
  const result = parseTripLifecycleContext(
    await rpc("get_family_trip_lifecycle_context_v1", { p_trip_id: tripId }),
  );
  if (result.scope.trip_id !== tripId)
    throw new Error("Trip lifecycle context does not match the selected Trip");
  return result;
}
export async function saveTripLifecycle(original: TripLifecycleCommand) {
  const p = parseTripLifecycleCommand(original);
  return parseTripLifecycleAck(
    await rpc("save_family_trip_lifecycle_v1", { p_command: p }),
    p,
  );
}
export async function getTripLifecycleOutcome(
  original: TripLifecycleCommand,
  cancel = false,
) {
  const p = parseTripLifecycleCommand(original);
  if (typeof cancel !== "boolean")
    throw new Error("Explicit Trip lifecycle recovery mode required");
  return parseTripLifecycleOutcome(
    await rpc("get_family_trip_lifecycle_outcome_v1", {
      p_command: p,
      p_cancel: cancel,
    }),
    p,
  );
}
