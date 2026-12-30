import { captureFamilyOperation } from '@family/backend/supabase/operationContext';
import { stayAuthIdentity } from '@family/backend/supabase/stayRpc';
import { isEffectivelyOffline } from '../../sync/networkMode';
import { getSupabaseBrowserClient } from './legacy/data/supabase/client';
import { getSupabaseUrl } from './legacy/data/supabase/env';
import {
  parseTripCoverAckV2,
  parseTripCoverCommandV2,
  parseTripCoverContextV2,
  parseTripCoverOutcomeV2,
  type TripCoverCommandV2,
} from './tripCoverCommandContract';
import { tripCoverCommandsV2Qualified, tripCoverUploadsV2Qualified } from './tripCoverCommandQualification';
import { tripCoverRpcNamesV2, tripCoverRpcRequestV2 } from './tripCoverRpcContract';
import {
  COVER_UPLOAD_TYPE_V2,
  copyTripCoverUploadBytesV2,
  parseTripCoverUploadReceiptV2,
  tripCoverUploadFrameV2,
} from './tripCoverUploadFrame';
import {
  metadataCommandFailure,
  parseTripMetadataScope,
  sameMetadataScope,
  type TripMetadataScope,
} from './tripMetadataCommandContract';
/** One exact v2 request. A lost reply is recovery work, never an automatic
 * retry, legacy fallback or a command rebased onto a new private session. */
export function createTripCoverPortV2(expectedScope: TripMetadataScope) {
  const scope = parseTripMetadataScope(expectedScope),
    source = getSupabaseUrl(),
    client = getSupabaseBrowserClient();
  async function invoke<T>(
    name: string,
    args: unknown,
    parse: (raw: unknown, command: TripCoverCommandV2 | undefined) => Promise<T>,
    upload?: { command: TripCoverCommandV2; bytes: ArrayBuffer }
  ) {
    const p = upload
        ? { command: upload.command, mode: 1, args: {} as { p_trip_id?: string } }
        : tripCoverRpcRequestV2(name, args),
      owner = captureFamilyOperation();
    const check = () => {
      owner.assertCurrent();
      if (
        !tripCoverCommandsV2Qualified() ||
        (upload && !tripCoverUploadsV2Qualified()) ||
        isEffectivelyOffline() ||
        getSupabaseUrl() !== source ||
        getSupabaseBrowserClient() !== client
      )
        throw metadataCommandFailure();
    };
    check();
    if (p.command ? !sameMetadataScope(p.command.scope, scope, p.mode === 2) : p.args.p_trip_id !== scope.trip_id)
      throw metadataCommandFailure();
    const fence = async () => {
      check();
      const now = await owner.perform(() => stayAuthIdentity());
      check();
      if (now.user_id !== scope.user_id || now.session_id !== scope.session_id) throw metadataCommandFailure();
    };
    // Capture owner/source/SDK before hashing; copy caller bytes synchronously in upload().
    check();
    const body = upload ? await tripCoverUploadFrameV2(upload.command, upload.bytes) : undefined;
    await fence();
    let response;
    try {
      response = await owner.perform(async () => {
        check();
        return upload
          ? await client.functions.invoke('save-existing-trip-cover', {
              body,
              headers: { 'Content-Type': COVER_UPLOAD_TYPE_V2 },
              signal: AbortSignal.timeout(45000),
            })
          : await client.rpc(name, p.args);
      });
    } finally {
      await fence();
    }
    if (response.error) throw response.error;
    const result = await parse(response.data, p.command);
    await fence();
    return result;
  }
  return {
    upload: (raw: TripCoverCommandV2, input: ArrayBuffer) => {
      const command = parseTripCoverCommandV2(raw);
      if (command.desired.kind !== 'upload') throw metadataCommandFailure();
      return invoke(
        '',
        undefined,
        async (value, c) => {
          if (!c) throw metadataCommandFailure();
          return parseTripCoverUploadReceiptV2(value, c);
        },
        { command, bytes: copyTripCoverUploadBytesV2(input) }
      );
    },
    context: () =>
      invoke(tripCoverRpcNamesV2[0], { p_trip_id: scope.trip_id }, (raw) => parseTripCoverContextV2(raw, scope)),
    save: (command: TripCoverCommandV2) =>
      invoke(tripCoverRpcNamesV2[1], { p_command: command }, async (raw, c) => {
        if (!c) throw metadataCommandFailure();
        const ack = await parseTripCoverAckV2(raw, c);
        if (ack.status !== 'committed') throw metadataCommandFailure();
        return ack;
      }),
    outcome: (command: TripCoverCommandV2, cancel: boolean) =>
      invoke(tripCoverRpcNamesV2[2], { p_command: command, p_cancel: cancel }, async (raw, c) => {
        if (!c) throw metadataCommandFailure();
        return parseTripCoverOutcomeV2(raw, c, scope);
      }),
  };
}
