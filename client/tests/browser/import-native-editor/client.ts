/** Local browser fixture only. No real SDK credential or hosted endpoint is used. */
export function getSupabaseBrowserClient() {
  return {
    rpc: async (name: string, args: Record<string, unknown>) => {
      const rpc = (
        window as unknown as { importFixtureRpc?: (name: string, args: Record<string, unknown>) => Promise<unknown> }
      ).importFixtureRpc;
      if (!rpc) throw new Error('The owned import browser fixture is not ready.');
      return rpc(name, args);
    },
  };
}
