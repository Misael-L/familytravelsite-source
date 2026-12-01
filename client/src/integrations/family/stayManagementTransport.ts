import api from '../../api/client';
import { stayManagementView } from './stayChangeContract';
import {
  boundStayValue,
  checkedStayContext,
  checkedStayOutcome,
  checkedStayReceipt,
  stayManagementContextRequest,
  stayManagementOriginal,
  stayManagementPageRequest,
  stayManagementUrl,
  type StayManagementOriginal,
} from './stayManagementProtocol';
const path = (p: StayManagementOriginal) => stayManagementUrl(p.command.scope.trip_id);
const options = (p: StayManagementOriginal) => ({ headers: { 'X-Idempotency-Key': p.command.operation_id } });
export const familyStayManagementRepo = {
  view: async (trip: string | number, page?: unknown) => {
    const raw =
      page === undefined
        ? (await api.get(stayManagementUrl(trip))).data
        : (await api.post(stayManagementUrl(trip) + '/page', stayManagementPageRequest.parse(page))).data;
    boundStayValue(raw, 4 * 1024 * 1024);
    return stayManagementView.parse(raw);
  },
  context: async (trip: string | number, request: unknown) => {
    const input = stayManagementContextRequest.parse(request);
    return checkedStayContext(input, (await api.post(stayManagementUrl(trip) + '/context', input)).data);
  },
  execute: async (original: StayManagementOriginal) => {
    const p = stayManagementOriginal.parse(original);
    return checkedStayReceipt(p, (await api.post(path(p) + '/commands', p, options(p))).data);
  },
  outcome: async (original: StayManagementOriginal, cancel = false) => {
    const p = stayManagementOriginal.parse(original);
    return checkedStayOutcome(p, (await api.post(path(p) + (cancel ? '/cancel' : '/outcome'), p, options(p))).data);
  },
};
