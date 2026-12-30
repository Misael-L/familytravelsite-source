import { Check, Clock, Copy, RotateCw, X } from 'lucide-react';
import Modal from '../../components/shared/Modal';
import { useNetworkMode } from '../../hooks/useNetworkMode';
import { useTranslation } from '../../i18n';
import { isNativeApp } from '../../native/platform';
import { familyFrontend, type FamilyFrontendRepository } from './repository';
import type { RetainedCopyDialogPort } from './retainedCopyDialogPort';
import { useTripPlanningCopyDialog } from './useTripPlanningCopyDialog';
type Props = {
  tripId: number;
  tripTitle: string;
  onClose(): void;
  onCopied(result: Awaited<ReturnType<FamilyFrontendRepository['listTrips']>>): void;
  repo?: FamilyFrontendRepository;
  port?: RetainedCopyDialogPort;
};
export function FamilyTripPlanningCopyDialog(props: Props) {
  return <CopyDialog key={props.tripId} {...props} />;
}
function CopyDialog({ tripId, tripTitle, onClose, onCopied, repo = familyFrontend, port }: Props) {
  const { t } = useTranslation(),
    { offline } = useNetworkMode(),
    state = useTripPlanningCopyDialog(repo, tripId, `${tripTitle} (${t('dashboard.copySuffix')})`, onCopied, port);
  const planningKeys = new Set([
    'cancellation_pending',
    'cancellation_pendingText',
    'cancelled',
    'cancelledText',
    'cancel',
    'unknown',
    'includes',
  ]);
  const key = (v: string) => t('dashboard.confirm.copy.' + (planningKeys.has(v) ? 'planning.' : 'recovery.') + v),
    disabled = state.loading || state.busy || state.expired,
    writeDisabled = disabled || offline || isNativeApp();
  const button =
    'rounded-lg border border-edge-secondary px-3 py-2 text-sm font-medium text-content disabled:opacity-50';
  const action = (kind: 'submit' | 'retry' | 'inspect' | 'cancel' | 'confirm' | 'withdraw') => () =>
    void state.action(kind);
  const primary =
    state.phase === 'prepared'
      ? ['send', 'submit']
      : state.phase === 'attempted' || state.phase === 'cancellation_pending'
        ? ['check', 'inspect']
        : state.phase === 'committed'
          ? ['refresh', 'confirm']
          : null;
  const contents = (
    <div className="flex flex-col gap-3">
      <div className="rounded-xl border border-edge-secondary p-3">
        <p className="mb-2 flex items-center gap-2 font-semibold text-content">
          <Check size={16} />
          {t('dashboard.confirm.copy.willCopy')}
        </p>
        <p>{key('includes')}</p>
        {port?.guestPeople?.(state.entry) && <p className="mt-2">{t('dashboard.confirm.copy.guest.people')}</p>}
        {port?.removalHistory?.(state.entry) && <p className="mt-2">{t('dashboard.confirm.copy.removal.history')}</p>}
      </div>
      <div className="rounded-xl border border-edge-secondary p-3">
        <p className="mb-2 flex items-center gap-2 font-semibold text-content">
          <X size={16} />
          {t('dashboard.confirm.copy.wontCopy')}
        </p>
        <p>{port?.removalHistory?.(state.entry) ? t('dashboard.confirm.copy.removal.omits') : key('omits')}</p>
      </div>
    </div>
  );
  return (
    <Modal
      dialogLabel={t('dashboard.confirm.copy.title')}
      isOpen
      onClose={onClose}
      title={
        <span className="flex items-center gap-2">
          <Copy size={20} />
          {t('dashboard.confirm.copy.title')}
        </span>
      }
      size="md"
      footer={
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className={button} onClick={onClose}>
            {t('common.close')}
          </button>
          {!state.expired &&
            !state.loading &&
            (primary ? (
              <button
                type="button"
                className={button + ' bg-content !text-surface-card'}
                disabled={disabled || offline || (state.phase === 'prepared' && isNativeApp())}
                onClick={action(primary[1] as 'submit' | 'inspect' | 'confirm')}
                aria-busy={state.busy}
              >
                {state.busy ? <RotateCw className="inline animate-spin" size={16} /> : null} {key(primary[0])}
              </button>
            ) : !['withdrawn', 'cancelled'].includes(state.phase ?? '') ? (
              <button
                type="button"
                className={button + ' bg-content !text-surface-card'}
                disabled={writeDisabled || !!state.error}
                onClick={() => void state.start()}
              >
                {t('dashboard.confirm.copy.confirm')}
              </button>
            ) : null)}
        </div>
      }
    >
      <div className="flex flex-col gap-4 text-sm text-content-secondary">
        {!state.expired && <p className="break-words font-medium text-content">{tripTitle}</p>}
        {state.expired ? (
          <p role="status">{key('expired')}</p>
        ) : (
          <>
            {state.loading ? <p role="status">{key('loading')}</p> : null}
            {state.entries.length > 0 ? (
              <label className="flex min-w-0 flex-col gap-1">
                {key('saved')}
                <select
                  className="w-full min-w-0 rounded-lg border border-edge-secondary bg-surface-card p-2 text-content"
                  value={state.selected ?? ''}
                  disabled={disabled}
                  onChange={(e) => state.select(e.target.value)}
                >
                  {state.selected === null ? <option value="">{key('new')}</option> : null}
                  {state.entries.map((e) => (
                    <option key={e.id} value={e.id}>
                      {state.checked(e).original.command.title} · {key(state.checked(e).phase)}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            {state.phase ? (
              <p role="status" className="rounded-xl border border-edge-secondary p-3">
                <Clock size={16} className="mr-2 inline" />
                {key(state.phase + 'Text')}
              </p>
            ) : null}
            {state.notice ? <p role="status">{key(state.notice)}</p> : null}
            {offline ? <p role="status">{t('common.needsConnection')}</p> : null}
            {state.error ? (
              <p role="alert" className="break-words text-red-600">
                {state.error}
              </p>
            ) : null}
            <div className="flex flex-wrap gap-2">
              {state.phase === 'attempted' ? (
                <button type="button" className={button} disabled={writeDisabled} onClick={action('retry')}>
                  {key('retry')}
                </button>
              ) : null}
              {state.phase === 'attempted' || state.phase === 'cancellation_pending' ? (
                <button type="button" className={button} disabled={writeDisabled} onClick={action('cancel')}>
                  {key('cancel')}
                </button>
              ) : null}
              {state.phase === 'prepared' ? (
                <button type="button" className={button} disabled={disabled} onClick={action('withdraw')}>
                  {key('withdraw')}
                </button>
              ) : null}
              {(state.phase === 'committed' || state.phase === 'withdrawn' || state.phase === 'cancelled') &&
              !state.entries.some((e) => e.state === 'pending') ? (
                <button type="button" className={button} disabled={disabled} onClick={state.newCopy}>
                  {key('another')}
                </button>
              ) : null}
              {state.error ? (
                <button type="button" className={button} disabled={disabled} onClick={() => void state.reload()}>
                  {key('reload')}
                </button>
              ) : null}
            </div>
            {state.phase ? (
              <details>
                <summary className="cursor-pointer text-content">{key('details')}</summary>
                <div className="mt-3">{contents}</div>
              </details>
            ) : (
              contents
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
