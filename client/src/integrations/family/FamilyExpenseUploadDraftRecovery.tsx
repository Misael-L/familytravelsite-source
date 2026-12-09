import { useState } from 'react';
import { useNetworkMode } from '../../hooks/useNetworkMode';
import { useTranslation } from '../../i18n';
import type { RetainedExpenseUploadDraft } from './plannerExpenseUploadDraftRecovery';

export function FamilyExpenseUploadDraftRecovery({
  draft,
  busy,
  run,
  withdrawn,
  continued,
}: {
  draft: RetainedExpenseUploadDraft;
  busy: boolean;
  run: (work: () => Promise<unknown>) => Promise<void>;
  withdrawn: () => Promise<void>;
  continued: () => Promise<void>;
}) {
  const { t } = useTranslation(),
    key = (part: string, params?: Record<string, string | number>) => t('costs.uploadDraft.' + part, params);
  const [confirm, setConfirm] = useState(false),
    [checked, setChecked] = useState(false);
  const button = 'rounded-lg border border-edge px-3 py-2 text-content disabled:opacity-50';
  return (
    <section className="flex min-w-0 flex-col gap-3 break-words" aria-label={key('title')}>
      <p>
        <bdi>{draft.name}</bdi> ·{' '}
        <bdi dir="ltr" className="break-all tabular-nums">
          {draft.total} {draft.currency}
        </bdi>
      </p>
      <p>{key('counts', { count: draft.receipts, registered: draft.registered })}</p>
      {draft.conversion && (
        <p>
          {t('costs.exact.savedConversion')}:{' '}
          <bdi dir="ltr" className="break-all">
            {draft.conversion}
          </bdi>
        </p>
      )}
      <p>{key('help')}</p>
      <div className="flex flex-wrap gap-2">
        <button
          className={button}
          type="button"
          disabled={busy}
          onClick={() =>
            void run(async () => {
              await draft.check();
              setChecked(true);
            })
          }
        >
          {key('check')}
        </button>
        <DraftContinuation draft={draft} busy={busy} run={run} continued={continued} />
        <button className={button} type="button" disabled={busy || !draft.canWithdraw} onClick={() => setConfirm(true)}>
          {key('cancel')}
        </button>
      </div>
      {checked && <p role="status">{key('checked')}</p>}
      {confirm && (
        <div role="group" aria-label={key('cancelTitle')} className="flex flex-col gap-2">
          <p>{key('cancelHelp')}</p>
          <div className="flex flex-wrap gap-2">
            <button
              className={button}
              type="button"
              disabled={busy || !draft.canWithdraw}
              onClick={() =>
                void run(async () => {
                  await draft.withdraw();
                  await withdrawn();
                })
              }
            >
              {key('confirmCancel')}
            </button>
            <button className={button} type="button" disabled={busy} onClick={() => setConfirm(false)}>
              {key('keep')}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

function DraftContinuation({
  draft,
  busy,
  run,
  continued,
}: {
  draft: RetainedExpenseUploadDraft;
  busy: boolean;
  run: (work: () => Promise<unknown>) => Promise<void>;
  continued: () => Promise<void>;
}) {
  const { t } = useTranslation(),
    key = (part: string) => t('costs.uploadDraft.' + part);
  const { offline } = useNetworkMode(),
    uploads = draft.registered < draft.receipts;
  const action = uploads ? draft.continueUploads : draft.prepareExpense;
  if (!action) return null;
  return (
    <>
      <button
        className="rounded-lg border border-edge px-3 py-2 text-content disabled:opacity-50"
        type="button"
        disabled={busy || offline || !draft.canWithdraw}
        onClick={() =>
          void run(async () => {
            await action();
            await continued();
          })
        }
      >
        {key(uploads ? 'continueUploads' : 'prepareSave')}
      </button>
      {!uploads && <p>{key('prepareHelp')}</p>}
    </>
  );
}
