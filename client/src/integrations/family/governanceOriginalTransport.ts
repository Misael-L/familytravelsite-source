import api from '../../api/client';
import { governanceOriginalContext } from './governanceOriginalContract';
import {
  checkedGovernanceOriginalOutcome,
  checkedGovernanceOriginalReceipt,
  governanceOriginalIntent,
  governanceOriginalUrl,
  type GovernanceOriginalIntent,
} from './governanceOriginalDispatch';
const options = (p: GovernanceOriginalIntent) => ({ headers: { 'X-Idempotency-Key': p.command.operation_id } });
export const familyGovernanceOriginalRepo = {
  context: async (trip: string) =>
    governanceOriginalContext.parse((await api.post(governanceOriginalUrl(trip) + '/context', {})).data),
  execute: async (original: GovernanceOriginalIntent) => {
    const p = governanceOriginalIntent.parse(original);
    return checkedGovernanceOriginalReceipt(
      p,
      (await api.post(governanceOriginalUrl(p.command.scope.trip_id) + '/commands', p, options(p))).data
    );
  },
  outcome: async (original: GovernanceOriginalIntent, cancel = false) => {
    const p = governanceOriginalIntent.parse(original);
    return checkedGovernanceOriginalOutcome(
      p,
      (
        await api.post(
          governanceOriginalUrl(p.command.scope.trip_id) + (cancel ? '/cancel' : '/outcome'),
          p,
          options(p)
        )
      ).data
    );
  },
};
