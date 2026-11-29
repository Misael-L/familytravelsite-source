import { useCallback, useRef } from 'react';
import { familyCollabRepo } from '../../repo/familyCollabRepo';
import { captureReadSession } from '../../sync/readSession';

export function usePreviewChatSend(tripId: number | string) {
  const operation = useRef<string | null>(null);
  const clearSendOperation = useCallback(() => {
    operation.current = null;
  }, []);
  const sendPreviewDraft = useCallback(
    async (text: string, replyTo: number | undefined, files: File[]) => {
      const scope = captureReadSession();
      operation.current ??= crypto.randomUUID();
      const payload = { operationId: operation.current, text, replyTo };
      const data = await familyCollabRepo.sendMessage(tripId, payload, files);
      if (!scope.contextCurrent()) throw new Error('Original session ended');
      if (operation.current === payload.operationId) clearSendOperation();
      return data;
    },
    [clearSendOperation, tripId]
  );

  return { sendPreviewDraft, clearSendOperation };
}
