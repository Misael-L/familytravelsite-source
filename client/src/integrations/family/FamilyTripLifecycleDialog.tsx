import type { TripLifecycleAction } from '@family/backend/lib/trips/lifecycle';
import { Archive, ArchiveRestore, RotateCw, Trash2 } from 'lucide-react';
import Modal from '../../components/shared/Modal';
import { useNetworkMode } from '../../hooks/useNetworkMode';
import { useTranslation } from '../../i18n';
import { familyFrontend, type FamilyFrontendRepository } from './repository';
import type { TripLifecycleListResult } from './tripLifecycleDialogBinding';
import { checkedTripLifecycleEntry } from './tripLifecycleJournal';
import { tripLifecycleCommandsQualified } from './tripLifecycleQualification';
import { useTripLifecycleDialog } from './useTripLifecycleDialog';
type Props = {
  tripId: number;
  tripTitle: string;
  action: TripLifecycleAction;
  onClose(): void;
  onConfirmed(result: TripLifecycleListResult, current: () => boolean): Promise<void> | void;
  repo?: FamilyFrontendRepository;
};
const repositoryKeys = new WeakMap<FamilyFrontendRepository, number>();
let nextRepositoryKey = 0;
function repositoryKey(repo: FamilyFrontendRepository) {
  let key = repositoryKeys.get(repo);
  if (key === undefined) {
    key = ++nextRepositoryKey;
    repositoryKeys.set(repo, key);
  }
  return key;
}
export function FamilyTripLifecycleDialog(props: Props) {
  return (
    <LifecycleDialog
      key={repositoryKey(props.repo ?? familyFrontend) + ':' + props.tripId + ':' + props.action}
      {...props}
    />
  );
}
function LifecycleDialog({ tripId, tripTitle, action, onClose, onConfirmed, repo = familyFrontend }: Props) {
  const { t } = useTranslation(),
    { offline } = useNetworkMode(),
    state = useTripLifecycleDialog(repo, tripId, action, onConfirmed);
  const k = (key: string) => t('dashboard.lifecycle.' + key),
    disabled = state.loading || state.busy || state.expired,
    writeDisabled = disabled || offline || !tripLifecycleCommandsQualified();
  const button =
    'rounded-lg border border-edge-secondary px-3 py-2 text-sm font-medium text-content disabled:opacity-50';
  const phaseAction =
    state.phase === 'prepared'
      ? 'submit'
      : state.phase === 'attempted' || state.phase === 'cancellation_pending'
        ? 'inspect'
        : state.phase === 'committed'
          ? 'confirm'
          : null;
  const visibleAction = state.entry ? checkedTripLifecycleEntry(state.entry).original.command.action : action;
  const icon =
    visibleAction === 'trash' ? (
      <Trash2 size={20} />
    ) : visibleAction === 'archive' ? (
      <Archive size={20} />
    ) : (
      <ArchiveRestore size={20} />
    );
  return (
    <Modal
      isOpen
      onClose={onClose}
      dialogLabel={k(visibleAction)}
      size="md"
      title={
        <span className="flex items-center gap-2">
          {icon}
          {k(visibleAction)}
        </span>
      }
      footer={
        <LifecycleFooter
          state={state}
          action={action}
          onClose={onClose}
          k={k}
          disabled={disabled}
          writeDisabled={writeDisabled}
          offline={offline}
          button={button}
          phaseAction={phaseAction}
        />
      }
    >
      <LifecycleBody
        state={state}
        tripTitle={tripTitle}
        visibleAction={visibleAction}
        k={k}
        disabled={disabled}
        writeDisabled={writeDisabled}
        offline={offline}
        button={button}
      />
    </Modal>
  );
}
type ViewProps = {
  state: ReturnType<typeof useTripLifecycleDialog>;
  k(key: string): string;
  disabled: boolean;
  writeDisabled: boolean;
  offline: boolean;
  button: string;
};
function LifecycleFooter({
  state,
  action,
  onClose,
  k,
  disabled,
  writeDisabled,
  offline,
  button,
  phaseAction,
}: ViewProps & { action: TripLifecycleAction; onClose(): void; phaseAction: 'submit' | 'inspect' | 'confirm' | null }) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-wrap justify-end gap-2">
      <button type="button" className={button} onClick={onClose}>
        {t('common.close')}
      </button>
      {!state.expired &&
        (phaseAction ? (
          <button
            type="button"
            className={button + ' bg-content !text-surface-card'}
            disabled={disabled || offline || (phaseAction === 'submit' && writeDisabled)}
            aria-busy={state.busy}
            onClick={() => void state.action(phaseAction)}
          >
            {state.busy && <RotateCw size={16} className="me-2 inline animate-spin" />}
            {k(phaseAction)}
          </button>
        ) : !state.phase ? (
          <button
            type="button"
            className={button + ' bg-content !text-surface-card'}
            disabled={writeDisabled || !state.review || !!state.error}
            onClick={() => void state.start()}
          >
            {k(action)}
          </button>
        ) : null)}
    </div>
  );
}
function LifecycleBody({
  state,
  tripTitle,
  visibleAction,
  k,
  disabled,
  writeDisabled,
  offline,
  button,
}: ViewProps & { tripTitle: string; visibleAction: TripLifecycleAction }) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-col gap-4 text-sm text-content-secondary" aria-busy={state.busy || state.loading}>
      {state.expired ? (
        <p role="status">{k('expired')}</p>
      ) : (
        <>
          <p className="break-words font-semibold text-content">{tripTitle}</p>
          <p>{k(visibleAction + 'Text')}</p>
          {state.loading && <p role="status">{k('loading')}</p>}
          {state.entries.length > 0 && (
            <label className="flex min-w-0 flex-col gap-1">
              {k('saved')}
              <select
                className="w-full min-w-0 rounded-lg border border-edge-secondary bg-surface-card p-2 text-content"
                disabled={disabled}
                value={state.selected ?? ''}
                onChange={(e) => state.select(e.target.value)}
              >
                <option value="" disabled={state.entries.some((e) => e.state === 'pending')}>
                  {k('new')}
                </option>
                {state.entries.map((e) => {
                  const c = checkedTripLifecycleEntry(e);
                  return (
                    <option key={e.id} value={e.id}>
                      {k(c.original.command.action)} · {k(c.phase)}
                    </option>
                  );
                })}
              </select>
            </label>
          )}
          {state.phase && (
            <p role="status" className="rounded-lg border border-edge-secondary p-3">
              {k(state.phase + 'Text')}
            </p>
          )}
          {state.notice && <p role="status">{k(state.notice)}</p>}
          {offline && <p role="status">{t('common.needsConnection')}</p>}
          {state.error && (
            <p role="alert" className="break-words text-red-600">
              {state.error}
            </p>
          )}
          <LifecycleRecoveryActions
            state={state}
            k={k}
            disabled={disabled}
            writeDisabled={writeDisabled}
            offline={offline}
            button={button}
          />
        </>
      )}
    </div>
  );
}
function LifecycleRecoveryActions({ state, k, disabled, writeDisabled, offline, button }: ViewProps) {
  return (
    <div className="flex flex-wrap gap-2">
      {state.phase === 'attempted' && (
        <button type="button" className={button} disabled={writeDisabled} onClick={() => void state.action('retry')}>
          {k('retry')}
        </button>
      )}
      {(state.phase === 'attempted' || state.phase === 'cancellation_pending') && (
        <button type="button" className={button} disabled={writeDisabled} onClick={() => void state.action('cancel')}>
          {k('cancel')}
        </button>
      )}
      {state.phase === 'prepared' && (
        <button type="button" className={button} disabled={disabled} onClick={() => void state.action('withdraw')}>
          {k('withdraw')}
        </button>
      )}
      {!state.entries.some((e) => e.state === 'pending') && (
        <button type="button" className={button} disabled={disabled || offline} onClick={() => void state.refresh()}>
          {k('refresh')}
        </button>
      )}
    </div>
  );
}
