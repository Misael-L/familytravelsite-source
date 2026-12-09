import { type ExactExpenseDesired } from '@family/backend/lib/costs/expenseContract';
import { Wallet, X } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { DialogButton, DialogFooter, DialogShell, DialogTile } from '../../components/shared/DialogShell';
import { useTranslation } from '../../i18n';
import { ExpenseFormLifetime } from './ExpenseFormLifetime';
import { validExpenseFormInput } from './expenseFormValidation';
import {
  ExpenseAllocationFields,
  ExpenseCoreFields,
  ExpenseReceiptFields,
  type ExpenseFormCurrency,
  type ExpenseFormPerson,
  type ExpenseFormReceipt,
} from './newExpenseFormFields';
import { type SelectedExpenseFormInput } from './selectedNewExpenseFormSession';
import { useSelectedNewExpenseForm } from './useSelectedNewExpenseForm';

export type FamilyNewExpenseFormProps = {
  tripId: number | string;
  expenseId?: string;
  initial: ExactExpenseDesired;
  people: ExpenseFormPerson[];
  currencies: ExpenseFormCurrency[];
  receipts?: ExpenseFormReceipt[];
  initialFileIds?: string[];
  initialFiles?: File[];
  publication?: 'direct' | 'propose';
  onClose: () => void;
  onSaved: (status: 'committed' | 'proposed') => void;
};
/** Candidate selected editor. Ordinary Costs entry/admission is installed by B04e. */
export function FamilyNewExpenseForm(props: FamilyNewExpenseFormProps) {
  const { t } = useTranslation();
  return (
    <ExpenseFormLifetime endedMessage={t('costs.expenseForm.ended')}>
      <MountedNewExpenseForm key={`${props.tripId}/${props.expenseId ?? 'new'}`} {...props} />
    </ExpenseFormLifetime>
  );
}

function MountedNewExpenseForm(props: FamilyNewExpenseFormProps) {
  const { t } = useTranslation(),
    key = (part: string) => t('costs.expenseForm.' + part);
  const label = useId(),
    [id] = useState(() => props.expenseId ?? crypto.randomUUID());
  const [desired, setDesired] = useState(() => structuredClone(props.initial));
  const [files, setFiles] = useState(() => [...(props.initialFiles ?? [])]),
    [fileIds, setFileIds] = useState(() => [...(props.initialFileIds ?? [])]);
  const [publication, setPublication] = useState(props.publication ?? 'direct'),
    [fileVersion, setFileVersion] = useState(0);
  const locked = useRef(false),
    [frozen, setFrozen] = useState<SelectedExpenseFormInput | null>(null),
    actions = useSelectedNewExpenseForm(props.tripId, props.onSaved);
  const shown = frozen ?? { expense_id: id, desired, files, file_ids: fileIds, publication };
  const valid = validExpenseFormInput(shown, props.people, props.currencies, props.receipts ?? []);
  const change = (next: ExactExpenseDesired) => {
    if (!locked.current) setDesired(next);
  };
  const submit = () => {
    if (!valid || !actions.available || locked.current) return;
    const input = {
      ...shown,
      desired: structuredClone(shown.desired),
      files: [...shown.files],
      file_ids: [...shown.file_ids],
    };
    locked.current = true;
    setFrozen(input);
    void actions.save(input).catch(() => {
      // Handled by useSelectedNewExpenseForm: its held state and message remain visible.
      return false;
    });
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
      discardGuard={{ desired: shown.desired, file_ids: shown.file_ids, publication: shown.publication, fileVersion }}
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
        <ExpenseCoreFields desired={shown.desired} change={change} currencies={props.currencies} />
        <ExpenseAllocationFields desired={shown.desired} change={change} people={props.people} />
        <ExpenseReceiptFields
          files={shown.files}
          changeFiles={(next) => {
            if (!locked.current) {
              setFiles(next);
              setFileVersion((v) => v + 1);
            }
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
      {!valid && !actions.held && <p role="status">{key('invalid')}</p>}
      {!actions.available && !actions.held && <p role="status">{key('unavailable')}</p>}
      {actions.message && <p role="status">{actions.message}</p>}
      {actions.held && !actions.saving && <p>{key('heldHelp')}</p>}
    </DialogShell>
  );
}
