import { tripSharingCommandsQualified } from './tripSharingQualification';
import { tripSharingRpcRequest } from './tripSharingRpcContract';
export function allowsTripSharingRpc(name: string | undefined, body: BodyInit | null | undefined, primary: string) {
  if (
    !tripSharingCommandsQualified() ||
    !name ||
    typeof body !== 'string' ||
    new TextEncoder().encode(body).length > 16384 ||
    !['read', 'write'].includes(primary)
  )
    return false;
  try {
    const p = tripSharingRpcRequest(name, JSON.parse(body));
    return p.mode === 0 || (p.mode === 2 && 'p_cancel' in p.args && p.args.p_cancel === false) || primary === 'write';
  } catch {
    return false;
  }
}
