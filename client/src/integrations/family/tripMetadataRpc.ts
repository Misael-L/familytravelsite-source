import { captureFamilyOperation } from '@family/backend/supabase/operationContext';
import { stayAuthIdentity } from '@family/backend/supabase/stayRpc';
import { isEffectivelyOffline } from '../../sync/networkMode';
import { getSupabaseBrowserClient } from './legacy/data/supabase/client';
import { getSupabaseUrl } from './legacy/data/supabase/env';
import {
  metadataCommandFailure,
  metadataCommandKind,
  parseTripMetadataAck,
  parseTripMetadataCommand,
  parseTripMetadataContext,
  parseTripMetadataOutcome,
  parseTripMetadataScope,
  parseTripMetadataUploadReceipt,
  sameMetadataScope,
  type TripMetadataCommand,
  type TripMetadataKind,
  type TripMetadataScope,
} from './tripMetadataCommandContract';
import { tripMetadataCommandsQualified } from './tripMetadataCommandQualification';
import { tripMetadataRpcNames, tripMetadataRpcRequest } from './tripMetadataRpcContract';
import { METADATA_COVER_UPLOAD_TYPE, tripMetadataUploadFrame } from './tripMetadataUploadFrame';
async function committed(raw: unknown, command: TripMetadataCommand) {
  const p = await parseTripMetadataAck(raw, command);
  if (p.status !== 'committed') throw metadataCommandFailure();
  return p;
}
/** Fixed typed transport only. Retention/retry decisions belong to the durable
 * workspace; a lost reply is never automatically sent again or rebased here. */
export function createTripMetadataPort(expectedScope: TripMetadataScope) {
  const scope = parseTripMetadataScope(expectedScope),
    source = getSupabaseUrl(),
    client = getSupabaseBrowserClient();
  const invoke = async <T>(
    command: TripMetadataCommand | undefined,
    recovery: boolean,
    work: (fence: () => Promise<void>, check: () => void) => PromiseLike<{ data: unknown; error: unknown }>,
    parse: (v: unknown) => Promise<T>
  ) => {
    const owner = captureFamilyOperation();
    const current = () => {
      owner.assertCurrent();
      if (
        !tripMetadataCommandsQualified() ||
        isEffectivelyOffline() ||
        getSupabaseUrl() !== source ||
        getSupabaseBrowserClient() !== client
      )
        throw metadataCommandFailure();
    };
    current();
    if (command && !sameMetadataScope(command.scope, scope, recovery)) throw metadataCommandFailure();
    const fence = async () => {
      current();
      const now = await owner.perform(() => stayAuthIdentity());
      current();
      if (now.user_id !== scope.user_id || now.session_id !== scope.session_id) throw metadataCommandFailure();
    };
    await fence();
    let result;
    try {
      result = await owner.perform(() => {
        current();
        return work(fence, current);
      });
    } finally {
      await fence();
    }
    if (result.error) throw result.error;
    const value = await parse(result.data);
    await fence();
    return value;
  };
  const rpc = async (name: string, args: unknown) => {
    const p = tripMetadataRpcRequest(name, args);
    if (!p.command && p.args.p_trip_id !== scope.trip_id) throw metadataCommandFailure();
    return invoke(
      p.command,
      p.mode === 2,
      () => client.rpc(name, p.args),
      async (raw) => {
        if (!p.command) return parseTripMetadataContext(raw, p.kind, scope);
        return p.mode === 2 ? parseTripMetadataOutcome(raw, p.command, scope) : committed(raw, p.command);
      }
    );
  };
  return {
    context: (kind: TripMetadataKind) => rpc(tripMetadataRpcNames[kind][0], { p_trip_id: scope.trip_id }),
    save: (raw: TripMetadataCommand) => {
      const c = parseTripMetadataCommand(raw);
      return rpc(tripMetadataRpcNames[metadataCommandKind(c)][1], { p_command: c });
    },
    outcome: (raw: TripMetadataCommand, cancel: boolean) => {
      const c = parseTripMetadataCommand(raw);
      return rpc(tripMetadataRpcNames[metadataCommandKind(c)][2], { p_command: c, p_cancel: cancel });
    },
    upload: async (raw: TripMetadataCommand, bytes: ArrayBuffer) => {
      const c = parseTripMetadataCommand(raw);
      if (c.format !== 'family.trip-cover-command.v1' || c.desired.kind !== 'upload') throw metadataCommandFailure();
      return invoke(
        c,
        false,
        async (beforeSend, check) => {
          const body = await tripMetadataUploadFrame(c, bytes);
          // Keep the captured host owner across hashing and the final Auth fence.
          await beforeSend();
          check();
          return client.functions.invoke('save-existing-trip-cover', {
            body,
            headers: { 'Content-Type': METADATA_COVER_UPLOAD_TYPE },
            signal: AbortSignal.timeout(45000),
          });
        },
        (rawAck) => parseTripMetadataUploadReceipt(rawAck, c)
      );
    },
  };
}
