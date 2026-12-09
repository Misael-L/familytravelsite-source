import type { ExactExpenseDesired } from '@family/backend/lib/costs/expenseContract';
import { Wallet, X } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { DialogButton, DialogFooter, DialogShell, DialogTile } from '../../components/shared/DialogShell';
import { useTranslation } from '../../i18n';
import { useTripStore } from '../../store/tripStore';
import { ExpenseFormLifetime } from './ExpenseFormLifetime';
import { validExpenseFormInput } from './expenseFormValidation';
import type { FamilyNewExpenseFormProps } from './FamilyNewExpenseForm';
import { fxExpenseFormInput, fxExpenseFormPreview } from './fxExpenseFormInput';
import {
  ExpenseAllocationFields,
  ExpenseCoreFields,
  ExpenseReceiptFields,
  type ExpenseFormCurrency,
} from './newExpenseFormFields';
import type { SelectedFxExpenseFormInput } from './selectedFxExpenseFormSession';
import { useSelectedFxExpenseForm } from './useSelectedFxExpenseForm';

export type FamilyFxExpenseFormProps = FamilyNewExpenseFormProps & { targetCurrency: ExpenseFormCurrency };
/** Qualified local entry; one frozen form owns the retained FX/receipt save attempt. */
export function FamilyFxExpenseForm(props: FamilyFxExpenseFormProps) {
  const { t } = useTranslation();
  return (
    <ExpenseFormLifetime endedMessage={t('costs.expenseForm.ended')}>
      <MountedFxExpenseForm key={`${props.tripId}/${props.expenseId ?? 'new'}`} {...props} />
    </ExpenseFormLifetime>
  );
}
function MountedFxExpenseForm(props: FamilyFxExpenseFormProps) {
  const { t } = useTranslation(),
    key = (part: string) => t('costs.expenseForm.' + part);
  const label = useId(),
    [id] = useState(() => props.expenseId ?? crypto.randomUUID()),
    [target] = useState(() => structuredClone(props.targetCurrency));
  const [desired, setDesired] = useState(() => ({
    ...structuredClone(props.initial),
    exchange_rate: props.initial.currency_code === target.code ? '1' : props.initial.exchange_rate,
  }));
  const [effectiveTime, setEffectiveTime] = useState(''),
    [files, setFiles] = useState(() => [...(props.initialFiles ?? [])]),
    [fileIds, setFileIds] = useState(() => [...(props.initialFileIds ?? [])]);
  const [publication, setPublication] = useState(props.publication ?? 'direct'),
    [frozen, setFrozen] = useState<SelectedFxExpenseFormInput | null>(null);
  const locked = useRef(false),
    actions = useSelectedFxExpenseForm(props.tripId, props.onSaved);
  const tripCurrency = useTripStore((s) => s.trip?.currency);
  const targetCurrent =
    tripCurrency === target.code &&
    props.targetCurrency.code === target.code &&
    props.targetCurrency.minorUnit === target.minorUnit;
  let input: SelectedFxExpenseFormInput | null = frozen,
    preview = '';
  try {
    input ??= fxExpenseFormInput({
      expense_id: id,
      desired,
      currencies: props.currencies,
      target,
      effectiveTime,
      publication,
      files,
      file_ids: fileIds,
    });
    preview = fxExpenseFormPreview(input);
  } catch {
    input = null;
  }
  const shown = frozen ?? { expense_id: id, desired, files, file_ids: fileIds, publication };
  const { selection: _selection, ...base } = input ?? { ...shown, selection: undefined };
  const valid =
    !!input && targetCurrent && validExpenseFormInput(base, props.people, props.currencies, props.receipts ?? []);
  const change = (next: ExactExpenseDesired) => {
    if (locked.current) return;
    if (next.currency_code !== desired.currency_code) {
      next = { ...next, exchange_rate: next.currency_code === target.code ? '1' : '' };
      setEffectiveTime('');
    }
    setDesired(next);
  };
  const submit = () => {
    if (!valid || !input || !actions.available || locked.current) return;
    locked.current = true;
    setFrozen(input);
    void actions.save(input).catch(() => false);
  };
  const close = () => {
    if (!actions.saving) props.onClose();
  };
  return (
    <DialogShell
      labelledBy={label}
      width="editor"
      blocked={actions.saving}
      onClose={close}
      discardGuard={{
        desired: shown.desired,
        file_ids: shown.file_ids,
        publication: shown.publication,
        effectiveTime,
        files: shown.files.map((f) => [f.name, f.size, f.lastModified]),
        target,
      }}
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      header={
        <div className="flex items-center gap-3 bg-surface-secondary px-6 py-5">
          <DialogTile>
            <Wallet aria-hidden />
          </DialogTile>
          <h2 id={label} className="flex-1 text-xl font-semibold text-content">
            {key('add')}
          </h2>
          <button type="button" aria-label={key('closeForm')} disabled={actions.saving} onClick={close}>
            <X />
          </button>
        </div>
      }
      footer={
        <DialogFooter>
          <DialogButton disabled={actions.saving} onClick={close}>
            {t('common.close')}
          </DialogButton>
          <DialogButton variant="primary" disabled={!valid || !actions.available || actions.held} onClick={submit}>
            {actions.saving
              ? t('common.saving')
              : key(shown.publication === 'propose' ? 'proposeExpense' : 'saveExpense')}
          </DialogButton>
        </DialogFooter>
      }
    >
      <fieldset disabled={actions.held} className="flex flex-col gap-4">
        <ExpenseCoreFields
          desired={shown.desired}
          change={change}
          currencies={props.currencies}
          showExchangeRate={false}
        />
        <fieldset className="grid grid-cols-1 gap-3 rounded-lg border border-edge p-3 sm:grid-cols-2">
          <legend>{key('conversion')}</legend>
          <label>
            {t('costs.paymentForm.target')}
            <input
              className="w-full rounded-lg border border-edge bg-surface-input px-3 py-2 text-content"
              readOnly
              value={target.code}
            />
          </label>
          <label>
            {t('costs.paymentForm.rate')}
            <input
              className="w-full rounded-lg border border-edge bg-surface-input px-3 py-2 text-content"
              inputMode="decimal"
              dir="ltr"
              readOnly={shown.desired.currency_code === target.code}
              value={shown.desired.exchange_rate}
              onChange={(e) => change({ ...shown.desired, exchange_rate: e.target.value })}
            />
          </label>
          <p className="sm:col-span-2">
            <bdi dir="ltr" className="break-all">
              1 {shown.desired.currency_code} = {shown.desired.exchange_rate || '…'} {target.code}
            </bdi>
            . {key('targetHelp')}
          </p>
          {shown.desired.currency_code === target.code ? (
            <p>{key('sameCurrency')}</p>
          ) : (
            <>
              <p>{t('costs.exact.manualRate')}</p>
              <label>
                {t('costs.paymentForm.effective')}
                <input
                  className="w-full rounded-lg border border-edge bg-surface-input px-3 py-2 text-content"
                  type="datetime-local"
                  step="1"
                  value={effectiveTime}
                  onChange={(e) => {
                    if (!locked.current) setEffectiveTime(e.target.value);
                  }}
                />
              </label>
            </>
          )}
          {preview && (
            <p aria-label={key('preview')} className="sm:col-span-2">
              {t('costs.paymentReview.converted')}:{' '}
              <bdi dir="ltr" className="break-all tabular-nums">
                {preview}
              </bdi>
            </p>
          )}
        </fieldset>
        <ExpenseAllocationFields desired={shown.desired} change={change} people={props.people} />
        <ExpenseReceiptFields
          files={shown.files}
          changeFiles={(next) => {
            if (!locked.current) setFiles(next);
          }}
          receipts={props.receipts ?? []}
          selected={shown.file_ids}
          changeSelected={(next) => {
            if (!locked.current) setFileIds(next);
          }}
        />
        <label>
          {key('saveAs')}
          <select
            aria-label={key('saveAs')}
            className="w-full rounded-lg border border-edge bg-surface-input px-3 py-2 text-content"
            value={shown.publication}
            onChange={(e) => {
              if (!locked.current) setPublication(e.target.value as 'direct' | 'propose');
            }}
          >
            <option value="direct">{key('expense')}</option>
            <option value="propose">{key('proposal')}</option>
          </select>
        </label>
      </fieldset>
      {!targetCurrent && <p role="status">{key('targetChanged')}</p>}
      {!valid && !actions.held && <p role="status">{key('invalid')}</p>}
      {!actions.available && !actions.held && <p role="status">{key('unavailable')}</p>}
      {actions.message && <p role="status">{actions.message}</p>}
      {actions.held && !actions.saving && <p>{key('heldHelp')}</p>}
    </DialogShell>
  );
}
