import { captureFamilyOperation } from '@family/backend/supabase/operationContext';
import { stayAuthIdentity } from '@family/backend/supabase/stayRpc';
import { isEffectivelyOffline } from '../../sync/networkMode';
import { getSupabaseBrowserClient } from './legacy/data/supabase/client';
import { getSupabaseUrl } from './legacy/data/supabase/env';
import {
  NEW_TRIP_UPLOAD_TYPE,
  newTripFailure,
  parseNewTripAck,
  parseNewTripCommand,
  parseNewTripContext,
  parseNewTripCoverOutcome,
  parseNewTripOutcome,
  parseNewTripScope,
  requireNewTrip,
  sameNewTripScope,
  type NewTripAck,
  type NewTripCommand,
  type NewTripScope,
} from './newTripCommandContract';
import { newTripCommandsQualified, newTripUploadsQualified } from './newTripCommandQualification';
import { NEW_TRIP_RPCS, parseNewTripRpc } from './newTripSdkBoundary';
import { newTripUploadFrame, parseNewTripUploadResponse } from './newTripUploadFrame';
import { copyTripCoverUploadBytesV2 } from './tripCoverUploadFrame';
/** Exactly one SDK dispatch. Only outcomes may use a later private session;
 * execution never refreshes/rebinds an original or falls back to legacy RPCs. */
export function createNewTripPort(expected: NewTripScope, expectedSource?: string) {
  const scope = parseNewTripScope(expected),
    source = getSupabaseUrl();
  requireNewTrip(expectedSource === undefined || expectedSource === source);
  const client = getSupabaseBrowserClient();
  async function invoke<T>(
    name: string,
    args: unknown,
    parse: (value: unknown, c: NewTripCommand | undefined) => T,
    upload?: { command: NewTripCommand; creation: NewTripAck; bytes: ArrayBuffer }
  ) {
    const p = upload ? { mode: 1, command: upload.command, args: {} } : parseNewTripRpc(name, args),
      owner = captureFamilyOperation();
    const check = () => {
      owner.assertCurrent();
      if (
        !newTripCommandsQualified() ||
        (upload && !newTripUploadsQualified()) ||
        isEffectivelyOffline() ||
        getSupabaseUrl() !== source ||
        getSupabaseBrowserClient() !== client
      )
        throw newTripFailure();
    };
    check();
    requireNewTrip(
      p.command
        ? sameNewTripScope(p.command.scope, scope, p.mode >= 2)
        : 'p_family_id' in p.args && p.args.p_family_id === scope.family_id
    );
    const fence = async () => {
      check();
      const now = await owner.perform(() => stayAuthIdentity());
      check();
      requireNewTrip(now.user_id === scope.user_id && now.session_id === scope.session_id);
    };
    const body = upload ? await newTripUploadFrame(upload.command, upload.creation, upload.bytes) : undefined;
    await fence();
    let response;
    try {
      response = await owner.perform(async () => {
        check();
        return upload
          ? await client.functions.invoke('save-new-trip-cover', {
              body,
              headers: { 'Content-Type': NEW_TRIP_UPLOAD_TYPE },
              signal: AbortSignal.timeout(45000),
            })
          : await client.rpc(name, p.args);
      });
    } finally {
      await fence();
    }
    if (response.error) throw response.error;
    const result = parse(response.data, p.command);
    await fence();
    return result;
  }
  return {
    context: () => invoke(NEW_TRIP_RPCS[0], { p_family_id: scope.family_id }, (raw) => parseNewTripContext(raw, scope)),
    create: (raw: NewTripCommand) =>
      invoke(NEW_TRIP_RPCS[1], { p_command: raw }, (value, c) => {
        if (!c) throw newTripFailure();
        const ack = parseNewTripAck(value, c);
        requireNewTrip(ack.status === 'committed');
        return ack;
      }),
    outcome: (raw: NewTripCommand, cancel: boolean) =>
      invoke(NEW_TRIP_RPCS[2], { p_command: raw, p_cancel: cancel }, (value, c) => {
        if (!c) throw newTripFailure();
        return parseNewTripOutcome(value, c, scope);
      }),
    coverOutcome: (raw: NewTripCommand, parent: NewTripAck, cancel: boolean) => {
      const c = parseNewTripCommand(raw),
        creation = parseNewTripAck(parent, c);
      requireNewTrip(creation.status === 'committed' && c.cover.kind === 'upload');
      return invoke(NEW_TRIP_RPCS[3], { p_command: c, p_cancel: cancel }, (value) =>
        parseNewTripCoverOutcome(value, c, creation, scope)
      );
    },
    upload: (raw: NewTripCommand, parent: NewTripAck, input: ArrayBuffer) => {
      const c = parseNewTripCommand(raw),
        creation = parseNewTripAck(parent, c);
      requireNewTrip(c.cover.kind === 'upload' && creation.status === 'committed');
      return invoke('', undefined, (value) => parseNewTripUploadResponse(value, c, creation), {
        command: c,
        creation,
        bytes: copyTripCoverUploadBytesV2(input),
      });
    },
  };
}
