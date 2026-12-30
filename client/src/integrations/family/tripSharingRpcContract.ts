import { z } from 'zod';
import { parseTripSharingCommand, tripSharingKind } from './tripSharingCommandContract';
export const tripSharingRpcNames = {
  link: ['get_family_trip_link_context_v1', 'save_family_trip_link_v1', 'get_family_trip_link_outcome_v1'],
  invitation: [
    'get_family_trip_invitation_context_v1',
    'accept_family_trip_invitation_v1',
    'get_family_trip_invitation_outcome_v1',
  ],
} as const;
export const isTripSharingRpc = (name: string | undefined) =>
  Object.values(tripSharingRpcNames).some((names) => names.some((n) => n === name));
const uuid = z.string().regex(/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
export function tripSharingRpcRequest(name: string, raw: unknown) {
  const kind = (Object.keys(tripSharingRpcNames) as (keyof typeof tripSharingRpcNames)[]).find((k) =>
    tripSharingRpcNames[k].some((n) => n === name)
  );
  if (!kind) throw Error('Unknown sharing RPC');
  const mode = tripSharingRpcNames[kind].findIndex((n) => n === name);
  if (mode === 0) {
    const args =
      kind === 'link'
        ? z
            .object({ p_trip_id: uuid, p_purpose: z.enum(['public_read', 'trip_invite']) })
            .strict()
            .parse(raw)
        : z
            .object({ p_token_sha256: z.string().regex(/^[0-9a-f]{64}$/) })
            .strict()
            .parse(raw);
    return { kind, mode, command: undefined, args };
  }
  const p = z
    .object({ p_command: z.unknown(), ...(mode === 2 ? { p_cancel: z.boolean() } : {}) })
    .strict()
    .parse(raw);
  const command = parseTripSharingCommand(p.p_command);
  if (tripSharingKind(command) !== kind) throw Error('Sharing command dialect changed');
  return {
    kind,
    mode,
    command,
    args: { p_command: command, ...(mode === 2 ? { p_cancel: (p as { p_cancel: boolean }).p_cancel } : {}) },
  };
}
