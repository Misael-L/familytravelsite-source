import { decimalToMinor, minorToDecimal } from '@family/backend/lib/costs/exactMoney';
import type { ExactExpenseDesired } from '@family/backend/lib/costs/expenseContract';
import { convertExpenseFxMinor } from '@family/backend/lib/costs/expenseFxFact';
import { Wallet, X } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { DialogButton, DialogFooter, DialogShell, DialogTile } from '../../components/shared/DialogShell';
import { useTranslation } from '../../i18n';
import { ExpenseFormLifetime } from './ExpenseFormLifetime';
import {
  checkedExpenseEditBaseline,
  expenseEditDesired,
  snapshotExpenseEditInput,
  type ExpenseEditBaseline,
} from './existingExpenseForm';
import { validExpenseFormInput } from './expenseFormValidation';
import { fxExpenseFormInput, fxExpenseFormPreview } from './fxExpenseFormInput';
import {
  ExpenseAllocationFields,
  ExpenseCoreFields,
  ExpenseReceiptFields,
  type ExpenseFormCurrency,
  type ExpenseFormPerson,
  type ExpenseFormReceipt,
} from './newExpenseFormFields';
import type { SelectedFxExpenseFormInput } from './selectedFxExpenseFormSession';
import { useSelectedFxExpenseEdit } from './useSelectedFxExpenseForm';
type Props = {
  tripId: number | string;
  baseline: ExpenseEditBaseline;
  people: ExpenseFormPerson[];
  currencies: ExpenseFormCurrency[];
  target: ExpenseFormCurrency | null;
  receipts: ExpenseFormReceipt[];
  allowed: ('direct' | 'propose')[];
  onClose: () => void;
  onSaved: (status: 'committed' | 'proposed') => void;
};
export function FamilyEditExpenseForm(props: Props) {
  const { t } = useTranslation();
  return (
    <ExpenseFormLifetime endedMessage={t('costs.expenseForm.ended')}>
      <Mounted key={props.baseline.expense_id} {...props} />
    </ExpenseFormLifetime>
  );
}
function Mounted(props: Props) {
  const { t } = useTranslation(),
    key = (part: string) => t('costs.expenseForm.' + part);
  const label = useId(),
    [baseline] = useState(() => checkedExpenseEditBaseline(props.baseline)),
    [desired, setDesired] = useState(() => expenseEditDesired(baseline));
  const [replace, setReplace] = useState(false),
    [effectiveTime, setEffectiveTime] = useState(''),
    [fileIds, setFileIds] = useState(() => baseline.receipts.map((r) => r.file_id)),
    [publication, setPublication] = useState<'direct' | 'propose'>(
      props.allowed.includes('direct') ? 'direct' : 'propose'
    );
  const [frozen, setFrozen] = useState<SelectedFxExpenseFormInput | null>(null),
    locked = useRef(false),
    actions = useSelectedFxExpenseEdit(props.tripId, baseline, props.onSaved);
  const currencies = replace
    ? props.currencies
    : [{ code: baseline.entry.state.currency_code, minorUnit: baseline.entry.state.currency_minor_unit }];
  let input: SelectedFxExpenseFormInput | null = frozen,
    preview = '';
  try {
    if (!input)
      input =
        replace && props.target
          ? fxExpenseFormInput({
              expense_id: baseline.expense_id,
              desired,
              currencies,
              target: props.target,
              effectiveTime,
              publication,
              file_ids: fileIds,
              files: [],
            })
          : snapshotExpenseEditInput(
              {
                expense_id: baseline.expense_id,
                desired,
                selection: { format: 'family.expense-fx-selection.v1', mode: 'preserve' },
                publication,
                file_ids: fileIds,
                files: [],
              },
              baseline
            );
    if (input.selection.mode === 'replace') preview = fxExpenseFormPreview(input);
    else if (baseline.entry.fx.target) {
      const converted = convertExpenseFxMinor(
        decimalToMinor(input.desired.total, baseline.entry.state.currency_minor_unit).toString(),
        baseline.entry.fx
      );
      preview = minorToDecimal(converted.amount_minor, converted.minor_unit) + ' ' + converted.currency_code;
    }
  } catch {
    input = null;
  }
  const shown = frozen ?? { desired, file_ids: fileIds, publication },
    valid =
      !!input &&
      props.allowed.includes(shown.publication) &&
      validExpenseFormInput(
        (({ selection: _selection, ...base }) => base)(input),
        props.people,
        currencies,
        props.receipts
      );
  const change = (next: ExactExpenseDesired) => {
    if (locked.current) return;
    if (next.currency_code !== desired.currency_code)
      next = { ...next, exchange_rate: next.currency_code === props.target?.code ? '1' : '' };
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
        replace,
        effectiveTime,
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
          <h2 id={label} className="flex-1 text-xl font-semibold">
            {key('edit')}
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
              : key(shown.publication === 'propose' ? 'proposeChanges' : 'saveChanges')}
          </DialogButton>
        </DialogFooter>
      }
    >
      <fieldset disabled={actions.held} className="flex flex-col gap-4">
        <ExpenseCoreFields desired={shown.desired} change={change} currencies={currencies} showExchangeRate={false} />
        <fieldset className="space-y-2 rounded-lg border border-edge p-3">
          <legend>{key('conversion')}</legend>
          <p>
            {baseline.entry.fx.target ? (
              <>
                {t('costs.exact.recordedConversion')}:{' '}
                <bdi dir="ltr" className="break-all">
                  1 {baseline.entry.fx.source.currency_code} = {baseline.entry.fx.rate}{' '}
                  {baseline.entry.fx.target.currency_code}
                </bdi>
              </>
            ) : (
              t('costs.exact.conversionUnknownSentence')
            )}
          </p>
          <label>
            <input
              type="checkbox"
              checked={replace}
              disabled={!props.target}
              onChange={(e) => {
                if (locked.current) return;
                const next = e.target.checked;
                setReplace(next);
                setEffectiveTime('');
                setDesired((d) => ({
                  ...d,
                  currency_code: baseline.entry.state.currency_code,
                  exchange_rate: next
                    ? baseline.entry.state.currency_code === props.target?.code
                      ? '1'
                      : ''
                    : baseline.entry.state.exchange_rate,
                }));
              }}
            />{' '}
            {t('costs.paymentForm.replaceConversion')}
          </label>
          {!replace && <p>{t('costs.paymentForm.keepConversion')}</p>}
          {replace && props.target && (
            <>
              <p>
                {t('costs.paymentForm.target')}: <bdi dir="ltr">{props.target.code}</bdi>
              </p>
              <label>
                {t('costs.paymentForm.rate')}
                <input
                  className="w-full rounded-lg border border-edge bg-surface-input px-3 py-2"
                  inputMode="decimal"
                  dir="ltr"
                  readOnly={shown.desired.currency_code === props.target.code}
                  value={shown.desired.exchange_rate}
                  onChange={(e) => change({ ...shown.desired, exchange_rate: e.target.value })}
                />
              </label>
              <label>
                {t('costs.paymentForm.effective')}
                <input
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
            <p aria-label={key('preview')}>
              {t('costs.paymentReview.converted')}:{' '}
              <bdi dir="ltr" className="break-all tabular-nums">
                {preview}
              </bdi>
            </p>
          )}
        </fieldset>
        <ExpenseAllocationFields desired={shown.desired} change={change} people={props.people} />
        <ExpenseReceiptFields
          files={[]}
          allowUploads={false}
          changeFiles={() => {}}
          receipts={props.receipts}
          selected={shown.file_ids}
          changeSelected={(ids) => {
            if (!locked.current) setFileIds(ids);
          }}
        />
        <p className="text-sm text-content-muted">{key('receiptsHelp')}</p>
        <label>
          {key('saveAs')}
          <select
            aria-label={key('saveAs')}
            value={shown.publication}
            onChange={(e) => {
              if (!locked.current) setPublication(e.target.value as 'direct' | 'propose');
            }}
          >
            {props.allowed.includes('direct') && <option value="direct">{key('saveDirect')}</option>}
            {props.allowed.includes('propose') && <option value="propose">{key('proposeChanges')}</option>}
          </select>
        </label>
      </fieldset>
      {!valid && <p role="status">{key('invalid')}</p>}
      {actions.message && <p role="status">{actions.message}</p>}
    </DialogShell>
  );
}
