import { useState } from 'react';
import { useTranslation } from '../../i18n';
import type { PlannerRecoveryDecision, PlannerRecoveryResult, RetainedTask } from './plannerTaskRecovery';
import { renderRecoveryMessage } from './retainedRecoveryMessages';

/** Only an explicit second confirmation can arm cancellation. Dismissal is entirely local. */
export function FamilyCreationRecoveryActions({
  task,
  busy,
  run,
  settled,
}: {
  task: RetainedTask;
  busy: boolean;
  run: (work: () => Promise<unknown>) => Promise<void>;
  settled: (result: Exclude<PlannerRecoveryResult, 'unknown'>) => Promise<void>;
}) {
  const { t } = useTranslation(),
    key = (part: string) => t('family.recovery.' + part);
  const [decision, setDecision] = useState<PlannerRecoveryDecision | null>(null);
  const button = 'rounded-lg border border-edge px-3 py-2 text-content disabled:opacity-50';
  const controls = task.creation;
  if (!controls) return null;
  const booking = task.domain === 'booking';
  return (
    <div
      className="flex min-w-0 flex-col gap-3 break-words"
      aria-label={
        controls.ariaLabel
          ? renderRecoveryMessage(controls.ariaLabel, t)
          : key(booking ? 'bookingDecision' : 'plannerDecision')
      }
    >
      {!decision ? (
        <button
          type="button"
          className={button}
          disabled={busy}
          onClick={() =>
            void run(async () => {
              const prepared = await controls.prepare();
              setDecision(prepared);
            })
          }
        >
          {controls.label
            ? renderRecoveryMessage(controls.label, t)
            : key(booking ? 'cancelBookingSave' : 'cancelPlannerSave')}
        </button>
      ) : (
        <div className="flex flex-col gap-2" role="group" aria-label={key('confirmTitle')}>
          <p>
            {controls.description
              ? renderRecoveryMessage(controls.description, t)
              : key(booking ? 'bookingCancelHelp' : 'plannerCancelHelp')}
          </p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={button} disabled={busy} onClick={() => setDecision(null)}>
              {key('keep')}
            </button>
            <button
              type="button"
              className={button}
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  const result = await decision.cancel();
                  await settled(result);
                })
              }
            >
              {key('confirm')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
