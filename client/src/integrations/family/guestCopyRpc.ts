import { captureFamilyOperation } from '@family/backend/supabase/operationContext';
import { stayAuthIdentity, type StayAuthIdentity } from '@family/backend/supabase/stayRpc';
import { guestCopyQualified } from './guestCopyQualification';
import { guestCopyRpcRequest } from './guestCopyRpcContract';
import { getSupabaseBrowserClient } from './legacy/data/supabase/client';
import { getSupabaseUrl } from './legacy/data/supabase/env';
import { sameOriginalStayRow as same } from './originalStayIntentQueue';
function fail(): never {
  throw new Error('The original guest Copy source or sign-in changed.');
}
export function createGuestCopyRpc(expectedIdentity: StayAuthIdentity) {
  const expected = structuredClone(expectedIdentity),
    source = getSupabaseUrl(),
    sdk = getSupabaseBrowserClient();
  return async (name: string, raw: unknown): Promise<unknown> => {
    const p = guestCopyRpcRequest(name, raw),
      owner = captureFamilyOperation();
    const current = () => {
      owner.assertCurrent();
      if (!guestCopyQualified() || getSupabaseUrl() !== source || getSupabaseBrowserClient() !== sdk) fail();
    };
    current();
    const opening = await owner.perform(() => stayAuthIdentity());
    current();
    if (
      !same(opening, expected) ||
      (p.command &&
        (p.command.scope.user_id !== opening.user_id ||
          (p.mode !== 2 && p.command.scope.session_id !== opening.session_id)))
    )
      fail();
    const fence = async () => {
      current();
      const now = await owner.perform(() => stayAuthIdentity());
      current();
      if (!same(now, opening)) fail();
    };
    await fence();
    let result;
    try {
      result = await owner.perform(() => sdk.rpc(name, p.args));
    } finally {
      await fence();
    }
    if (result.error) throw result.error;
    return result.data;
  };
}
