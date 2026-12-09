import { useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from '../../i18n';
import { captureReadSession } from '../../sync/readSession';
import { expenseCommandFailure } from './expenseCommandOriginal';
import type { PlannerExpenseWorkspace } from './plannerExpenseWorkspacePort';
import {
  sameSelectedExpenseFormInput,
  snapshotSelectedExpenseFormInput,
  type SelectedExpenseFormInput,
} from './selectedNewExpenseFormSession';
import { usePlannerExpenseWorkspace } from './usePlannerExpenseWorkspace';

type Result = import('./selectedNewExpenseFormSession').SelectedExpenseFormResult;
type Adapter<I, R> = {
  snapshot: (raw: I) => I;
  same: (a: I, b: I) => boolean;
  submit: (session: PlannerExpenseWorkspace, input: I) => Promise<R>;
};
const plain: Adapter<SelectedExpenseFormInput, Result> = {
  snapshot: snapshotSelectedExpenseFormInput,
  same: sameSelectedExpenseFormInput,
  submit(session, input) {
    if (!session.bundles) throw expenseCommandFailure('This Trip has no admitted expense and receipt form.');
    return session.bundles.newForm().submit(input);
  },
};
/** Opening, save and completion share one mounted lifetime. Publication may
 * pause while saving; the owned workspace remains until this view is retired. */
export function useSelectedNewExpenseForm(
  tripId: number | string,
  onSaved: (status: 'committed' | 'proposed') => void
) {
  return useSelectedExpenseFormAttempt(tripId, onSaved, plain);
}
export function useSelectedExpenseFormAttempt<I, R extends { status: string }>(
  tripId: number | string,
  onSaved: (status: 'committed' | 'proposed') => void,
  adapter: Adapter<I, R>
) {
  const { t } = useTranslation();
  const workspace = usePlannerExpenseWorkspace(tripId),
    life = useRef<{ live: boolean } | null>(null);
  const attempt = useRef<{ input: I; promise: Promise<R>; check: () => void } | null>(null);
  const [saving, setSaving] = useState(false),
    [held, setHeld] = useState(false),
    [message, setMessage] = useState('');
  // Commit the guard before the mounted form can receive its first input.
  useLayoutEffect(() => {
    const token = { live: true };
    life.current = token;
    return () => {
      token.live = false;
      if (life.current === token) life.current = null;
    };
  }, [tripId]);
  const save = (raw: I) => {
    try {
      const input = adapter.snapshot(raw),
        token = life.current,
        local = captureReadSession();
      const check = () => {
        local.assertCurrent();
        if (!token?.live || life.current !== token)
          throw expenseCommandFailure('This expense form ended. Original work remains available in recovery.');
      };
      check();
      if (attempt.current) {
        attempt.current.check();
        if (!adapter.same(attempt.current.input, input))
          throw expenseCommandFailure('The original save is held. Do not replace it with changed values.');
        return attempt.current.promise;
      }
      setSaving(true);
      setHeld(true);
      setMessage('');
      const promise = Promise.resolve().then(async () => {
        try {
          check();
          const session = await workspace.open();
          check();
          const result = await adapter.submit(session, input);
          check();
          if (!session.current()) throw expenseCommandFailure();
          if (result.status === 'committed' || result.status === 'proposed') {
            setMessage(result.status === 'proposed' ? 'proposalSaved' : 'saved');
            try {
              onSaved(result.status);
            } catch {
              if (token?.live) setMessage(result.status === 'proposed' ? 'refreshProposal' : 'refreshSaved');
            }
          } else setMessage('held');
          return result;
        } catch (error) {
          if (token?.live && life.current === token) setMessage('unconfirmed');
          throw error;
        } finally {
          if (token?.live && life.current === token) setSaving(false);
        }
      });
      attempt.current = { input, promise, check };
      return promise;
    } catch (error) {
      return Promise.reject(error);
    }
  };
  return {
    available: workspace.available,
    saving,
    held,
    message: message ? t('costs.expenseForm.' + message) : '',
    save,
  };
}
