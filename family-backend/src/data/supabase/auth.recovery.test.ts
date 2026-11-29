import {
  AuthApiError,
  AuthRetryableFetchError,
  AuthSessionMissingError,
  AuthUnknownError,
} from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { updateRecoveredPassword } from "./auth";
import { getSupabaseBrowserClient } from "./client";
vi.mock("./client", () => ({ getSupabaseBrowserClient: vi.fn() }));
const updateUser = vi.fn();
beforeEach(() => {
  updateUser.mockReset();
  vi.mocked(getSupabaseBrowserClient).mockReturnValue({
    auth: { updateUser },
  } as never);
});
describe("password recovery outcomes", () => {
  it("preserves the password-only SDK command on confirmed success", async () => {
    updateUser.mockResolvedValue({ data: {}, error: null });
    await expect(
      updateRecoveredPassword("Synthetic-new-A9!"),
    ).resolves.toBeUndefined();
    expect(updateUser).toHaveBeenCalledExactlyOnceWith({
      password: "Synthetic-new-A9!",
    });
  });
  it.each([
    new AuthRetryableFetchError("connection interrupted", 0),
    new AuthRetryableFetchError("upstream unavailable", 503),
    new AuthUnknownError("invalid reply", Error("bad JSON")),
  ])("keeps an unconfirmed response distinct from rejection", async (error) => {
    updateUser.mockResolvedValue({ error });
    await expect(
      updateRecoveredPassword("Synthetic-new-A9!"),
    ).rejects.toMatchObject({ code: "update_unconfirmed" });
    expect(updateUser).toHaveBeenCalledOnce();
  });
  it("retains an explicit GoTrue policy rejection and its message", async () => {
    updateUser.mockResolvedValue({
      error: new AuthApiError("Use a different password", 422, "same_password"),
    });
    await expect(
      updateRecoveredPassword("Synthetic-new-A9!"),
    ).rejects.toMatchObject({
      code: "update_failed",
      message: "Use a different password",
    });
  });
  it("distinguishes the actual revoked-session SDK response", async () => {
    updateUser.mockResolvedValue({ error: new AuthSessionMissingError() });
    await expect(
      updateRecoveredPassword("Synthetic-new-A9!"),
    ).rejects.toMatchObject({ code: "session_invalid" });
  });
  it("does not dispatch a password shorter than policy minimum", async () => {
    await expect(updateRecoveredPassword("short")).rejects.toMatchObject({
      code: "too_short",
    });
    expect(updateUser).not.toHaveBeenCalled();
  });
});
