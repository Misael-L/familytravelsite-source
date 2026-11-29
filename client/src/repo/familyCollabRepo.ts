import type { CollabPollCreateRequest } from '@trek/shared';
import api, { postMultipart } from '../api/client';
import type {
  ChatMessage,
  ChatReadHead,
  ChatUpdatePage,
  CollabLink,
  CollabPollData,
  PreviewPollBoard,
  RecoveryItem,
} from '../types/collab';
import { requireOnline } from './onlineOnly';

type TripId = number | string;
type RevisionCommand = { operationId: string; expectedRevision: number | undefined };
export type PreviewPollCommand =
  | { kind: 'create'; body: CollabPollCreateRequest & { operationId: string } }
  | { kind: 'vote' | 'close' | 'trash' | 'restore'; id: number; body: RevisionCommand & { optionIndex?: number } };

function resource(tripId: TripId, board: 'messages' | 'links' | 'polls') {
  return `/trips/${tripId}/family/collab/${board}`;
}

/**
 * Family collaboration is online-only. Pending command identities, revisions and
 * session ownership remain with the caller; these commands never enter the stock
 * mutation queue or write private preview data to its cache.
 */
export const familyCollabRepo = {
  async changeLink(
    tripId: TripId,
    linkId: number,
    action: 'pin' | 'unpin' | 'trash' | 'restore',
    command: RevisionCommand
  ) {
    requireOnline();
    return (await api.post<{ link: CollabLink }>(`${resource(tripId, 'links')}/${linkId}/${action}`, command)).data;
  },

  async sendMessage(
    tripId: TripId,
    payload: { operationId: string; text: string; replyTo: number | undefined },
    files: File[]
  ) {
    requireOnline();
    const multipart = files.length ? new FormData() : undefined;
    if (multipart) {
      multipart.set('operationId', payload.operationId);
      multipart.set('text', payload.text);
      if (payload.replyTo !== undefined) multipart.set('replyTo', String(payload.replyTo));
      for (const file of files) multipart.append('file', file);
    }
    const path = resource(tripId, 'messages');
    return multipart
      ? postMultipart<{ message: ChatMessage }>(path, multipart)
      : (await api.post<{ message: ChatMessage }>(path, payload)).data;
  },

  async reactToMessage(
    tripId: TripId,
    messageId: number,
    command: { operationId: string; emoji: string; present: boolean }
  ) {
    requireOnline();
    return (await api.post<{ message: ChatMessage }>(`${resource(tripId, 'messages')}/${messageId}/react`, command))
      .data;
  },

  async messageTrash(tripId: TripId, signal?: AbortSignal) {
    requireOnline();
    return (await api.get<{ messages: RecoveryItem[] }>(`${resource(tripId, 'messages')}/trash`, { signal })).data;
  },

  async moveMessage(tripId: TripId, messageId: number, action: 'trash' | 'restore', command: RevisionCommand) {
    requireOnline();
    return (await api.post<{ message: ChatMessage }>(`${resource(tripId, 'messages')}/${messageId}/${action}`, command))
      .data;
  },

  async messageUpdates(tripId: TripId, head: ChatReadHead, signal?: AbortSignal) {
    requireOnline();
    return (
      await api.get<ChatUpdatePage>(`${resource(tripId, 'messages')}/updates`, {
        params: head.id === null ? { change: head.change } : { after: head.id, change: head.change },
        signal,
      })
    ).data;
  },

  async pollBoard(tripId: TripId, signal?: AbortSignal) {
    requireOnline();
    return (await api.get<PreviewPollBoard>(resource(tripId, 'polls'), { signal })).data;
  },

  async changePoll(tripId: TripId, command: PreviewPollCommand) {
    requireOnline();
    const path = resource(tripId, 'polls');
    const target = command.kind === 'create' ? path : `${path}/${command.id}/${command.kind}`;
    return (await api.post<{ poll: CollabPollData }>(target, command.body)).data;
  },
};
