import { useState } from 'react';
import { useTranslation } from '../../i18n';
import type { PlannerTaskRecovery, RetainedTask } from './plannerTaskRecovery';
import {
  renderRecoveryMessage,
  domainRecoveryMessage as text,
  type DomainRecoveryPart,
  type RecoveryText,
  type RetainedRecoveryMessage,
} from './retainedRecoveryMessages';
type Choice = { label: RetainedRecoveryMessage; confirm: () => Promise<void> };
/** Explicit decisions over the captured original. Dismissing a confirmation sends nothing. */
export function FamilyPackingRecoveryActions({
  task,
  candidates,
  more,
  recovery,
  busy,
  run,
  inspect,
  visible,
  reload,
  message,
}: {
  task: RetainedTask | null;
  candidates?: Array<{ id: string; action: string }>;
  more?: () => Promise<void>;
  recovery: PlannerTaskRecovery;
  busy: boolean;
  run: (work: () => Promise<void>) => Promise<void>;
  inspect: () => Promise<RetainedTask | null>;
  visible: () => boolean;
  reload: () => Promise<void>;
  message: (text: RecoveryText) => void;
}) {
  const { t } = useTranslation(),
    key = (part: DomainRecoveryPart, params?: { name: string }) => renderRecoveryMessage(text(part, params), t);
  const [choice, setChoice] = useState<Choice | null>(null),
    [parents, setParents] = useState<Array<{ id: string; name: string }>>([]),
    [settled, setSettled] = useState<string[]>([]);
  const button = 'rounded-lg border border-edge px-3 py-2 text-content disabled:opacity-50';
  const cancel = async (id: string) => {
    if (!task?.terminal) return;
    const decision = await task.terminal.prepare(id);
    if (!visible()) return;
    setChoice({
      label:
        task.action.startsWith('bag-') && task.action !== 'bag-restore'
          ? text('cancelBagQuestion')
          : text('cancelRestoreQuestion'),
      confirm: async () => {
        const result = await decision.cancel();
        if (!visible()) return;
        if (result === 'cancelled') setSettled((old) => [...new Set([...old, id])]);
        await inspect();
        const bagChange = task.action.startsWith('bag-') && task.action !== 'bag-restore';
        if (bagChange) await reload();
        message(
          result === 'cancelled'
            ? bagChange
              ? text('bagCancelled')
              : text('restoreCancelled')
            : bagChange
              ? text('bagCommitted')
              : text('restoreCommitted')
        );
      },
    });
  };
  return (
    <div className="flex min-w-0 flex-col gap-3 break-words" aria-label={key('packingTitle')}>
      {task?.parents && (
        <button
          className={button}
          disabled={busy}
          onClick={() =>
            void run(async () => {
              const p = await task.parents!.list();
              if (visible()) {
                setParents(p);
                if (!p.length) message(text('noParent'));
              }
            })
          }
        >
          {key('findParent')}
        </button>
      )}
      {parents.map((parent) => (
        <button
          key={parent.id}
          className={button}
          disabled={busy}
          onClick={() =>
            void run(async () => {
              if (!task?.parents) return;
              const p = await task.parents.prepare(parent.id);
              if (!visible()) return;
              if (p.status === 'child-committed') {
                await inspect();
                message(text('childCommitted'));
                return;
              }
              setChoice({
                label: text('parentQuestion', { name: parent.name }),
                confirm: async () => {
                  const status = await p.submit();
                  if (!visible()) return;
                  await inspect();
                  setParents([]);
                  message(status === 'committed' ? text('parentRestored') : text('parentUnknown'));
                },
              });
            })
          }
        >
          {key('parentRestore')} · <bdi>{parent.name}</bdi>
        </button>
      ))}
      {(task?.terminal?.operations ?? []).map((op) => (
        <button key={op.id} className={button} disabled={busy} onClick={() => void run(() => cancel(op.id))}>
          {key(
            op.action === 'bag-restore'
              ? 'cancelBagRestore'
              : op.action === 'category-restore-batch'
                ? 'cancelListRestore'
                : op.action.startsWith('bag-')
                  ? 'cancelBagChange'
                  : 'cancelItemRestore'
          )}
        </button>
      ))}
      {(recovery.replacements ? (candidates ?? []) : settled.map((id) => ({ id, action: 'restore' }))).map(
        ({ id, action }) => (
          <button
            key={id}
            className={button}
            disabled={busy}
            onClick={() =>
              void run(async () => {
                if (!recovery.replacement) return;
                const p = await recovery.replacement(id, visible);
                if (!visible()) return;
                setChoice({
                  label: text('newQuestion'),
                  confirm: async () => {
                    await p.submit();
                    if (!visible()) return;
                    setSettled((old) => old.filter((x) => x !== id));
                    await inspect();
                    await reload();
                  },
                });
              })
            }
          >
            {key(
              recovery.replacements
                ? action === 'category-restore-batch'
                  ? 'prepareNewList'
                  : action === 'bag-restore'
                    ? 'prepareNewBag'
                    : 'prepareNewItem'
                : 'prepareNew'
            )}
          </button>
        )
      )}
      {more && (
        <button className={button} disabled={busy} onClick={() => void run(more)}>
          {key('more')}
        </button>
      )}
      {choice && (
        <section role="alertdialog" aria-label={renderRecoveryMessage(choice.label, t)} className="flex flex-col gap-2">
          <p>{renderRecoveryMessage(choice.label, t)}</p>
          <p>{key('exportHelp')}</p>
          <button
            className={button}
            disabled={busy}
            onClick={() =>
              void run(async () => {
                const held = choice;
                setChoice(null);
                await held.confirm();
              })
            }
          >
            {t('common.confirm')}
          </button>
          <button className={button} disabled={busy} onClick={() => setChoice(null)}>
            {key('keep')}
          </button>
        </section>
      )}
      <button className={button} disabled={busy} onClick={() => void run(reload)}>
        {key('refresh')}
      </button>
    </div>
  );
}
