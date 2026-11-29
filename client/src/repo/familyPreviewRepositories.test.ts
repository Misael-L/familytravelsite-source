import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { _resetNetworkMode, setForcedOffline } from '../sync/networkMode';
import { familyCollabRepo } from './familyCollabRepo';
import { familyRouteWaypointsRepo } from './familyRouteWaypointsRepo';
import { familyTourEditorRepo } from './familyTourEditorRepo';
import { OnlineOnlyError } from './onlineOnly';

const requests = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn(), multipart: vi.fn() }));
vi.mock('../api/client', () => ({ default: requests, apiClient: requests, postMultipart: requests.multipart }));

const online = (value: boolean) => Object.defineProperty(navigator, 'onLine', { value, configurable: true });
beforeEach(() => {
  online(true);
  _resetNetworkMode();
  vi.clearAllMocks();
});
afterEach(() => {
  online(true);
  _resetNetworkMode();
});

it.each(['browser', 'forced'] as const)(
  'refuses every preview transport before requests in %s offline mode',
  async (mode) => {
    if (mode === 'browser') online(false);
    else setForcedOffline(true);
    const revision = { operationId: 'same-pending-operation', expectedRevision: 4 };
    const operations = [
      () => familyCollabRepo.changeLink(5, 9, 'pin', revision),
      () => familyCollabRepo.sendMessage(5, { operationId: revision.operationId, text: '', replyTo: 0 }, []),
      () =>
        familyCollabRepo.sendMessage(5, { operationId: revision.operationId, text: '', replyTo: 0 }, [
          new File(['image'], 'photo.png'),
        ]),
      () => familyCollabRepo.reactToMessage(5, 9, { operationId: revision.operationId, emoji: '👍', present: true }),
      () => familyCollabRepo.messageTrash(5),
      () => familyCollabRepo.moveMessage(5, 9, 'restore', revision),
      () => familyCollabRepo.messageUpdates(5, { id: 9, change: 'observed-cursor' }),
      () => familyCollabRepo.pollBoard(5),
      () =>
        familyCollabRepo.changePoll(5, {
          kind: 'create',
          body: { operationId: revision.operationId, question: 'Where?', options: ['A', 'B'], multiple_choice: false },
        }),
      () => familyCollabRepo.changePoll(5, { kind: 'vote', id: 9, body: { ...revision, optionIndex: 0 } }),
      () => familyCollabRepo.changePoll(5, { kind: 'close', id: 9, body: revision }),
      () => familyCollabRepo.changePoll(5, { kind: 'trash', id: 9, body: revision }),
      () => familyCollabRepo.changePoll(5, { kind: 'restore', id: 9, body: revision }),
      () =>
        familyTourEditorRepo.saveStation(5, 9, {
          ...revision,
          stationKey: 'observed-key',
          name: 'Station',
          stayMinutes: 10,
        }),
      () => familyTourEditorRepo.saveTrackPoint(5, 9, { ...revision, pointIndex: 2, point: [52, 10] }),
      () => familyRouteWaypointsRepo.read(5),
      () => familyRouteWaypointsRepo.save(5, { dayId: 2, fromId: 3, toId: 4, revision: 4, point: null }),
    ];
    for (const operation of operations) await expect(operation()).rejects.toBeInstanceOf(OnlineOnlyError);
    for (const request of Object.values(requests)) expect(request).not.toHaveBeenCalled();
  }
);
