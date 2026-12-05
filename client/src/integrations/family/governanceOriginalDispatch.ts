import { FamilyApiError } from './errors';
import { governanceReceipt } from './governanceContract';
import type { GovernanceOriginalIntent } from './governanceOriginalContract';
import { dependencyIdentity } from './packingBagDependencyContract';
export { checkedGovernanceOriginalOutcome, governanceOriginalIntent } from './governanceOriginalContract';
export type { GovernanceOriginalIntent } from './governanceOriginalContract';
export const governanceOriginalUrl = (trip: string | number) => `/trips/${trip}/family/governance-original`;
export const governanceOriginalIdentity = (v: unknown) => dependencyIdentity(v, true);
export function governanceFailure(message: string): never {
  throw new FamilyApiError(409, 'governance_original', message);
}
export function checkedGovernanceOriginalReceipt(p: GovernanceOriginalIntent, raw: unknown) {
  const r = governanceReceipt.parse(raw),
    c = p.command;
  if (
    r.trip_id !== c.scope.trip_id ||
    r.operation_id !== c.operation_id ||
    r.action !== c.action ||
    r.target_id !== c.target_id
  )
    governanceFailure('Another governance acknowledgement was returned. Preserve the original.');
  return r;
}
