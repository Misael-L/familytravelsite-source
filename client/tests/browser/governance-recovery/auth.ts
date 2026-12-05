/** Controlled local-browser identity only. No real Auth service or credential is used. */
export async function stayAuthIdentity(): Promise<{ user_id: string; session_id: string }> {
  const test = window as unknown as { governanceBrowser: { auth: () => { user_id: string; session_id: string } } };
  return test.governanceBrowser.auth();
}
export async function stayRpc(): Promise<never> {
  throw new Error('Unexpected SDK RPC in local governance fixture');
}
