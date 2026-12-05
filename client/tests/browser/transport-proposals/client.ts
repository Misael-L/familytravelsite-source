/** Synthetic browser-only SDK boundary; no real credential or hosted service. */
export function getSupabaseBrowserClient() {
  return {
    auth: {
      getSession: async () => ({
        data: {
          session: (
            window as unknown as { transportProposalFixture: { session: () => unknown } }
          ).transportProposalFixture.session(),
        },
        error: null,
      }),
    },
    rpc: async (name: string, args: Record<string, unknown>) => ({
      data: await (
        window as unknown as { transportProposalRpc: (n: string, a: Record<string, unknown>) => Promise<unknown> }
      ).transportProposalRpc(name, args),
      error: null,
    }),
  };
}
