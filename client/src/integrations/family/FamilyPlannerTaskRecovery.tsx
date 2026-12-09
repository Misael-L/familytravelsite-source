import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { useNetworkMode } from '../../hooks/useNetworkMode';
import { useTranslation } from '../../i18n';
import { FamilyCreationRecoveryActions } from './FamilyCreationRecoveryActions';
import { FamilyExpenseUploadDraftRecovery } from './FamilyExpenseUploadDraftRecovery';
import { FamilyPackingRecoveryActions } from './FamilyPackingRecoveryActions';
import type { PlannerReadProblem } from './plannerBoundaryOwner';
import type { RetainedExpenseUploadDraft } from './plannerExpenseUploadDraftRecovery';
import type {
  PackingReplacementPage,
  PlannerRecoveryResult,
  PlannerTaskRecovery,
  RetainedTask,
} from './plannerTaskRecovery';
import {
  recoveryMessage,
  renderRecoveryMessage,
  toRecoveryMessage,
  type RetainedRecoveryMessage,
} from './retainedRecoveryMessages';

function settlementMessage(
  task: RetainedTask,
  result: Exclude<PlannerRecoveryResult, 'unknown'>
): RetainedRecoveryMessage {
  if (task.resultMessage) return toRecoveryMessage(task.resultMessage(result));
  if (result === 'proposed') return recoveryMessage('proposed');
  if (result === 'rejected') return recoveryMessage('rejected');
  if (result === 'superseded') return recoveryMessage('superseded');
  if (task.settlementMessage) return toRecoveryMessage(task.settlementMessage(result));
  if (result === 'committed') return recoveryMessage('committed');
  if (task.domain === 'booking') return recoveryMessage('cancelBooking');
  if (task.domain === 'planner') return recoveryMessage('cancelPlanner');
  if (task.intent !== 'cancel-command') return recoveryMessage('cancelRestore');
  return recoveryMessage(task.domain === 'stay' ? 'cancelStay' : 'cancelPacking');
}

function recoveryDomain(task: RetainedTask | null, draft: RetainedExpenseUploadDraft | null, replacement: boolean) {
  return task?.domain ?? (draft ? 'expense draft' : replacement ? 'packing' : 'task');
}

function recoveryLabels(
  task: RetainedTask | null,
  key: (part: string) => string,
  t: Parameters<typeof renderRecoveryMessage>[1]
) {
  const cancellation = task?.intent === 'cancel-restore' || task?.intent === 'cancel-command';
  return {
    check: task?.checkLabel ? renderRecoveryMessage(task.checkLabel, t) : key('check'),
    retry: task?.retryLabel ? renderRecoveryMessage(task.retryLabel, t) : key(cancellation ? 'retryCancel' : 'retry'),
  };
}

/** Recovery is owned by the failed read, not by an unpublished or previous native Trip. */
export function FamilyPlannerTaskRecovery({
  problem,
  recovery,
}: {
  problem: PlannerReadProblem | Pick<PlannerReadProblem, 'current' | 'retry'>;
  recovery: PlannerTaskRecovery;
}) {
  const { t } = useTranslation(),
    key = (part: string) => t('family.recovery.' + part),
    { offline } = useNetworkMode(),
    [task, setTask] = useState<RetainedTask | null>(null),
    [draft, setDraft] = useState<RetainedExpenseUploadDraft | null>(null),
    [replacementPage, setReplacementPage] = useState<PackingReplacementPage | null>(null),
    [busy, setBusy] = useState(false),
    [inspection, setInspection] = useState(0),
    [message, setMessage] = useState<RetainedRecoveryMessage | null>(null),
    live = useRef(false),
    flight = useRef(false),
    generation = useRef(0),
    inspectionAbort = useRef<AbortController | null>(null);
  const run = async (work: () => Promise<unknown>) => {
    if (flight.current || !live.current || !problem.current()) return;
    flight.current = true;
    setBusy(true);
    setMessage(null);
    try {
      await work();
    } catch {
      if (live.current && problem.current()) {
        setMessage(recoveryMessage('actionFailed'));
        try {
          await inspect();
        } catch {
          /* The exact retained work stays protected. */
        }
      }
    } finally {
      flight.current = false;
      if (live.current && problem.current()) setBusy(false);
    }
  };
  const inspect = async (settled = false) => {
    const token = ++generation.current;
    inspectionAbort.current?.abort();
    const abort = new AbortController();
    inspectionAbort.current = abort;
    const visible = () => live.current && generation.current === token && problem.current();
    const selected = (await recovery.expenseUploads?.inspect(visible, abort.signal)) ?? null;
    const result = selected
      ? null
      : await recovery.inspect(() => live.current && generation.current === token && problem.current(), abort.signal);
    const page =
      !selected && recovery.replacements
        ? await recovery.replacements(() => live.current && generation.current === token && problem.current())
        : null;
    if (live.current && generation.current === token && problem.current()) {
      setReplacementPage(page);
      setTask(result);
      setDraft(selected);
      setInspection((n) => n + 1);
      if (!settled && !result && !selected && !recovery.replacement) setMessage(recoveryMessage('notRetryable'));
    }
    return result ?? selected;
  };
  const inspectOnMount = useEffectEvent(() => {
    void run(inspect);
  });
  const retire = useEffectEvent(() => {
    live.current = false;
    generation.current++;
    inspectionAbort.current?.abort();
  });
  useEffect(() => {
    live.current = true;
    inspectOnMount();
    return () => {
      retire();
    };
  }, [recovery]);
  const domain = recoveryDomain(task, draft, !!recovery.replacement);
  const unavailable = busy || offline;
  const labels = recoveryLabels(task, key, t);
  const settle = async (result: PlannerRecoveryResult) => {
    if (!task) return;
    if (!live.current || !problem.current()) return;
    if (result === 'unknown') {
      setMessage(
        task.unresolvedMessage
          ? toRecoveryMessage(task.unresolvedMessage)
          : recoveryMessage(
              task.intent === 'cancel-restore' || task.intent === 'cancel-command' ? 'unknownCancel' : 'unknownSave'
            )
      );
      return;
    }
    setMessage(settlementMessage(task, result));
    const remaining = await inspect(true);
    if (remaining) return;
    await problem.retry(); // Fresh, guarded canonical read; never publish the historical acknowledgement.
  };
  const confirm = async (retry: boolean) => {
    if (!task) return;
    await settle(await (retry ? task.retry() : task.check()));
  };
  const button = 'rounded-lg border border-edge px-3 py-2 text-content disabled:opacity-50';
  return (
    <section className="flex min-w-0 flex-col gap-3 break-words" aria-label={key('title')} aria-busy={busy}>
      {task && (
        <p>
          <bdi>{task.name ? renderRecoveryMessage(task.name, t) : key('original')}</bdi>
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {task && (
          <>
            <button
              type="button"
              className={button}
              disabled={unavailable}
              onClick={() => void run(() => confirm(false))}
            >
              {labels.check}
            </button>
            {labels.retry !== labels.check && (
              <button
                type="button"
                className={button}
                disabled={unavailable}
                onClick={() => void run(() => confirm(true))}
              >
                {labels.retry}
              </button>
            )}
          </>
        )}
        <button
          type="button"
          className={button}
          disabled={busy || (!draft && offline)}
          onClick={() => void run(inspect)}
        >
          {key('inspect')}
        </button>
        <button
          type="button"
          className={button}
          disabled={busy}
          onClick={() => void run(() => recovery.export(() => live.current && problem.current()))}
        >
          {t('settings.offline.retained.export')}
        </button>
        <a className={button} href="/settings?tab=offline">
          {t('settings.tabs.offline')}
        </a>
      </div>
      {draft && (
        <FamilyExpenseUploadDraftRecovery
          key={inspection}
          draft={draft}
          busy={busy}
          run={run}
          continued={async () => {
            const remaining = await inspect(true);
            if (!remaining && live.current && problem.current()) await problem.retry();
          }}
          withdrawn={async () => {
            if (!live.current || !problem.current()) return;
            setDraft(null);
            setMessage(recoveryMessage('draftCancelled'));
            await problem.retry();
          }}
        />
      )}
      {task?.creation && (
        <FamilyCreationRecoveryActions key={inspection} task={task} busy={unavailable} run={run} settled={settle} />
      )}
      {domain === 'packing' && (
        <FamilyPackingRecoveryActions
          task={task}
          candidates={replacementPage?.items}
          more={
            replacementPage?.next_offset !== null && replacementPage?.next_offset !== undefined
              ? async () => {
                  if (!recovery.replacements) return;
                  const offset = replacementPage.next_offset;
                  if (offset === null) return;
                  const token = generation.current;
                  const page = await recovery.replacements(
                    () => live.current && generation.current === token && problem.current(),
                    offset
                  );
                  if (live.current && generation.current === token && problem.current())
                    setReplacementPage((old) => ({
                      items: [...(old?.items ?? []), ...page.items],
                      next_offset: page.next_offset,
                    }));
                }
              : undefined
          }
          recovery={recovery}
          busy={unavailable}
          run={run}
          inspect={async () => {
            const found = await inspect();
            return found && 'action' in found ? found : null;
          }}
          visible={() => live.current && problem.current()}
          reload={async () => {
            await problem.retry();
          }}
          message={(text) => setMessage(toRecoveryMessage(text))}
        />
      )}
      {message && <p role="status">{renderRecoveryMessage(message, t)}</p>}
    </section>
  );
}
