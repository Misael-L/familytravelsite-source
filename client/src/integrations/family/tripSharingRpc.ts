import { captureFamilyOperation } from '@family/backend/supabase/operationContext';
import { stayAuthIdentity, type StayAuthIdentity } from '@family/backend/supabase/stayRpc';
import { isEffectivelyOffline } from '../../sync/networkMode';
import { getSupabaseBrowserClient } from './legacy/data/supabase/client';
import { getSupabaseUrl } from './legacy/data/supabase/env';
import { sameOriginalStayRow as same } from './originalStayIntentQueue';
import { type TripSharingCommand, tripSharingKind } from './tripSharingCommandContract';
import { tripSharingCommandsQualified } from './tripSharingQualification';
import { tripSharingRpcNames, tripSharingRpcRequest } from './tripSharingRpcContract';
export function createTripSharingRpc(expectedIdentity: StayAuthIdentity) {
  const expected = structuredClone(expectedIdentity),
    source = getSupabaseUrl(),
    client = getSupabaseBrowserClient();
  return async (name: string, raw: unknown): Promise<unknown> => {
    const p = tripSharingRpcRequest(name, raw),
      owner = captureFamilyOperation();
    const current = () => {
      owner.assertCurrent();
      if (
        !tripSharingCommandsQualified() ||
        isEffectivelyOffline() ||
        getSupabaseUrl() !== source ||
        getSupabaseBrowserClient() !== client
      )
        throw Error('Trip sharing source or sign-in changed');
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
      throw Error('Original sharing sign-in required');
    const fence = async () => {
      current();
      const now = await owner.perform(() => stayAuthIdentity());
      current();
      if (!same(now, opening)) throw Error('Sharing sign-in changed');
    };
    await fence();
    let result;
    try {
      result = await owner.perform(() => client.rpc(name, p.args));
    } finally {
      await fence();
    }
    if (result.error) throw result.error;
    return result.data;
  };
}
export function tripSharingPort(call: (name: string, args: unknown) => Promise<unknown>) {
  return {
    linkContext: (trip: string, purpose: 'public_read' | 'trip_invite') =>
      call(tripSharingRpcNames.link[0], { p_trip_id: trip, p_purpose: purpose }),
    invitationContext: (hash: string) => call(tripSharingRpcNames.invitation[0], { p_token_sha256: hash }),
    save: (command: TripSharingCommand) =>
      call(tripSharingRpcNames[tripSharingKind(command)][1], { p_command: command }),
    outcome: (command: TripSharingCommand, cancel: boolean) =>
      call(tripSharingRpcNames[tripSharingKind(command)][2], { p_command: command, p_cancel: cancel }),
  };
}
