export const state = {
  source: 'http://127.0.0.1:58071',
  user: '',
  session: 'fe297000-0000-4000-8000-000000000022',
  active: true,
  deny: false,
  job: null as any,
  manifest: null as any,
  calls: [] as string[],
};
const sdk = {
  functions: {
    async invoke() {
      state.calls.push('sign');
      return { data: state.manifest, error: null };
    },
  },
  async rpc(name: string) {
    state.calls.push(name);
    const j = state.job;
    return {
      data: {
        job_id: j.id,
        family_id: state.manifest.family,
        schema_version: 14,
        byte_size: j.byteSize,
        sha256: j.sha256,
        filename: state.manifest.filename,
        expires_at: j.expiresAt,
      },
      error: state.deny ? Error('Synthetic revoked permission') : null,
    };
  },
};
export const getSupabaseBrowserClient = () => sdk;
export const getSupabaseUrl = () => state.source;
export const stayAuthIdentity = async () => ({ user_id: state.user, session_id: state.session });
