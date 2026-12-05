import wire from '../../helpers/fixtures/fileLocationCommandWire.json';
export const stayAuthIdentity = async () => ({
  user_id: wire.context.scope.user_id,
  session_id: wire.context.scope.session_id,
});
export const getSupabaseBrowserClient = () => ({
  rpc: async (name: string, args: unknown) =>
    (
      window as unknown as { fileCommandBrowser: { rpc: (name: string, args: unknown) => Promise<unknown> } }
    ).fileCommandBrowser.rpc(name, args),
});
