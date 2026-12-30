import { tripPeopleCommandsQualified } from './tripPeopleCommandQualification';
import { tripPeopleRpcRequest } from './tripPeopleRpcContract';
export function allowsTripPeopleRpc(name: string | undefined, body: BodyInit | null | undefined): boolean {
  if (!tripPeopleCommandsQualified() || !name || typeof body !== 'string') return false;
  try {
    tripPeopleRpcRequest(name, JSON.parse(body));
    return true;
  } catch {
    return false;
  }
}
