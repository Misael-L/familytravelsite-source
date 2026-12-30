import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  getTripLifecycleContext,
  getTripLifecycleOutcome,
  saveTripLifecycle,
} from "./tripLifecycle";
import { prepareTripLifecycleCommand } from "../../lib/trips/lifecycle";
const boundary = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("./client", () => ({ getSupabaseBrowserClient: () => boundary }));
const id = (n: number) =>
  `30000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const context = {
  format: "family.trip-lifecycle-context.v1",
  scope: {
    version: 1,
    layer: "published",
    trip_id: id(1),
    family_id: id(2),
    user_id: id(3),
    person_id: id(4),
    session_id: id(5),
  },
  trip: { revision: 7, archived_at: null, deleted_at: null },
  admission: { commands: true, native_controls: false },
};
const command = () => prepareTripLifecycleCommand(context, "trash", id(6));
const ack = {
  format: "family.trip-lifecycle-ack.v1",
  operation_id: id(6),
  trip_id: id(1),
  action: "trash",
  status: "committed",
  changed: true,
  revision_before: 7,
  revision_after: 8,
  archived_at: null,
  deleted_at: "2026-12-09T14:00:00Z",
  read_current_required: true,
};
beforeEach(() => boundary.rpc.mockReset());
describe("Supabase Trip lifecycle port", () => {
  it("requires an exact context for the selected Trip", async () => {
    boundary.rpc.mockResolvedValue({ data: context, error: null });
    expect(await getTripLifecycleContext(id(1))).toEqual(context);
    expect(boundary.rpc).toHaveBeenCalledWith(
      "get_family_trip_lifecycle_context_v1",
      { p_trip_id: id(1) },
    );
    await expect(getTripLifecycleContext(id(8))).rejects.toThrow(
      "selected Trip",
    );
  });
  it("sends the retained original with the same operation and revision", async () => {
    boundary.rpc.mockResolvedValue({ data: ack, error: null });
    const p = command(),
      snapshot = JSON.stringify(p);
    expect(await saveTripLifecycle(p)).toEqual(ack);
    expect(boundary.rpc).toHaveBeenCalledWith("save_family_trip_lifecycle_v1", {
      p_command: p,
    });
    expect(JSON.stringify(p)).toBe(snapshot);
  });
  it("rejects malformed originals before sending an authenticated request", async () => {
    await expect(
      saveTripLifecycle({ ...command(), expected_revision: 0 }),
    ).rejects.toThrow();
    expect(boundary.rpc).not.toHaveBeenCalled();
  });
  it.each(["PT409", "42501"])(
    "preserves %s without a fallback write",
    async (code) => {
      const error = { code, message: "Changed or not authorized" };
      boundary.rpc.mockResolvedValue({ data: null, error });
      await expect(saveTripLifecycle(command())).rejects.toEqual(error);
      expect(boundary.rpc).toHaveBeenCalledTimes(1);
    },
  );
  it("requires a matching acknowledgement after a successful HTTP response", async () => {
    boundary.rpc.mockResolvedValue({
      data: { ...ack, operation_id: id(9) },
      error: null,
    });
    await expect(saveTripLifecycle(command())).rejects.toThrow();
    expect(boundary.rpc).toHaveBeenCalledTimes(1);
  });
  it("queries uncertain outcomes with cancellation disabled by default", async () => {
    const outcome = {
      format: "family.trip-lifecycle-outcome.v1",
      operation_id: id(6),
      current_scope: context.scope,
      status: "unknown",
      acknowledgement: null,
    };
    boundary.rpc.mockResolvedValue({ data: outcome, error: null });
    expect(await getTripLifecycleOutcome(command())).toEqual(outcome);
    expect(boundary.rpc).toHaveBeenCalledWith(
      "get_family_trip_lifecycle_outcome_v1",
      { p_command: command(), p_cancel: false },
    );
  });
  it("refuses an ambiguous runtime recovery mode without requesting", async () => {
    await expect(
      getTripLifecycleOutcome(command(), null as unknown as boolean),
    ).rejects.toThrow();
    expect(boundary.rpc).not.toHaveBeenCalled();
  });
});
