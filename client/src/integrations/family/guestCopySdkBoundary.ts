import { guestCopyQualified } from './guestCopyQualification';
import { guestCopyRpcRequest } from './guestCopyRpcContract';
export function allowsGuestCopyRpc(name: string | undefined, body: BodyInit | null | undefined): boolean {
  if (!guestCopyQualified() || !name || typeof body !== 'string') return false;
  try {
    guestCopyRpcRequest(name, JSON.parse(body));
    return true;
  } catch {
    return false;
  }
}
