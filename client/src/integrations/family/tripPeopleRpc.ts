import { captureFamilyOperation } from '@family/backend/supabase/operationContext';
import { stayAuthIdentity, type StayAuthIdentity } from '@family/backend/supabase/stayRpc';
import { getSupabaseBrowserClient } from './legacy/data/supabase/client';
import { getSupabaseUrl } from './legacy/data/supabase/env';
import { sameOriginalStayRow as same } from './originalStayIntentQueue';
import { tripPeopleKind, type TripPeopleCommand, type TripPeopleKind } from './tripPeopleCommandContract';
import { tripPeopleCommandsQualified } from './tripPeopleCommandQualification';
import { tripPeopleRpcNames, tripPeopleRpcRequest } from './tripPeopleRpcContract';
function fail(): never {
  throw Error('The original Trip people source or sign-in changed.');
}
export function createTripPeopleRpc(expectedIdentity: StayAuthIdentity) {
  const expected = structuredClone(expectedIdentity),
    source = getSupabaseUrl(),
    client = getSupabaseBrowserClient();
  return async (name: string, raw: unknown): Promise<unknown> => {
    const p = tripPeopleRpcRequest(name, raw),
      owner = captureFamilyOperation();
    const current = () => {
      owner.assertCurrent();
      if (!tripPeopleCommandsQualified() || getSupabaseUrl() !== source || getSupabaseBrowserClient() !== client)
        fail();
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
      result = await owner.perform(() => client.rpc(name, p.args));
    } finally {
      await fence();
    }
    if (result.error) throw result.error;
    return result.data;
  };
}
export function tripPeoplePort(call: (name: string, args: unknown) => Promise<unknown>) {
  return {
    context: (kind: TripPeopleKind, trip: string, person: string | null) =>
      call(tripPeopleRpcNames[kind][0], {
        p_trip_id: trip,
        [kind === 'membership' ? 'p_person_id' : kind === 'guest' ? 'p_guest_person_id' : 'p_target_person_id']: person,
      }),
    save: (command: TripPeopleCommand) => call(tripPeopleRpcNames[tripPeopleKind(command)][1], { p_command: command }),
    outcome: (command: TripPeopleCommand, cancel: boolean) =>
      call(tripPeopleRpcNames[tripPeopleKind(command)][2], { p_command: command, p_cancel: cancel }),
  };
}
