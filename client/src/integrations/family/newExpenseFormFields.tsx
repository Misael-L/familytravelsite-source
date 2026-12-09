import type { ExactExpenseDesired } from '@family/backend/lib/costs/expenseContract';
import { COST_CATEGORIES } from '@trek/shared';
import { catMeta } from '../../components/Budget/costsCategories';
import { useTranslation } from '../../i18n';
export type ExpenseFormPerson = { id: string; name: string };
export type ExpenseFormCurrency = { code: string; minorUnit: number };
export type ExpenseFormReceipt = { id: string; name: string };
type Model = {
  desired: ExactExpenseDesired;
  change: (value: ExactExpenseDesired) => void;
  people: ExpenseFormPerson[];
};
const field = 'w-full rounded-lg border border-edge bg-surface-input px-3 py-2 text-content';
export function ExpenseCoreFields({
  desired: d,
  change,
  currencies,
  showExchangeRate = true,
}: Pick<Model, 'desired' | 'change'> & { currencies: ExpenseFormCurrency[]; showExchangeRate?: boolean }) {
  const { t } = useTranslation(),
    key = (part: string, params?: Record<string, string | number>) => t('costs.expenseForm.' + part, params);
  const patch = (value: Partial<ExactExpenseDesired>) => change({ ...d, ...value });
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <label>
        {key('name')}
        <input className={field} value={d.name} onChange={(e) => patch({ name: e.target.value })} />
      </label>
      <label>
        {t('budget.category')}
        <select
          aria-label={t('budget.category')}
          className={field}
          value={d.category}
          onChange={(e) => patch({ category: e.target.value })}
        >
          {COST_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {t(catMeta(c).labelKey)}
            </option>
          ))}
        </select>
      </label>
      <label>
        {key('total')}
        <input
          className={field}
          inputMode="decimal"
          dir="ltr"
          value={d.total}
          onChange={(e) => patch({ total: e.target.value })}
        />
      </label>
      <label>
        {t('costs.currency')}
        <select
          aria-label={t('costs.currency')}
          className={field}
          value={d.currency_code}
          onChange={(e) => patch({ currency_code: e.target.value })}
        >
          {currencies.map((c) => (
            <option key={c.code} value={c.code}>
              {c.code}
            </option>
          ))}
        </select>
      </label>
      <label>
        {t('budget.table.date')}
        <input
          className={field}
          type="date"
          value={d.expense_date ?? ''}
          onChange={(e) => patch({ expense_date: e.target.value || null })}
        />
      </label>
      {showExchangeRate && (
        <label>
          {t('costs.paymentForm.rate')}
          <input
            className={field}
            inputMode="decimal"
            dir="ltr"
            value={d.exchange_rate}
            onChange={(e) => patch({ exchange_rate: e.target.value })}
          />
        </label>
      )}
      <label className="sm:col-span-2">
        {t('costs.note')}
        <textarea
          className={field}
          value={d.note ?? ''}
          rows={3}
          onChange={(e) => patch({ note: e.target.value || null })}
        />
      </label>
    </div>
  );
}
export function ExpenseAllocationFields({ desired: d, change, people }: Model) {
  const { t } = useTranslation(),
    key = (part: string, params?: Record<string, string | number>) => t('costs.expenseForm.' + part, params);
  const patch = (value: Partial<ExactExpenseDesired>) => change({ ...d, ...value });
  const mode = (value: ExactExpenseDesired['split_mode']) =>
    patch({
      split_mode: value,
      shares:
        value === 'equal' || value === 'custom'
          ? (d.shares.length ? d.shares : people.map((p) => ({ person_id: p.id, amount: null }))).map((s) => ({
              ...s,
              amount: value === 'equal' ? null : (s.amount ?? '0'),
            }))
          : [],
      items: value === 'ticket' ? d.items : [],
    });
  return (
    <>
      <fieldset className="flex flex-col gap-2">
        <legend>{key('whoPaid')}</legend>
        {people.map((p) => {
          const payer = d.payers.find((s) => s.person_id === p.id);
          return (
            <div key={p.id} className="flex flex-wrap items-center gap-2">
              <label>
                <input
                  type="checkbox"
                  checked={!!payer}
                  onChange={() =>
                    patch({
                      payers: payer
                        ? d.payers.filter((s) => s.person_id !== p.id)
                        : [...d.payers, { person_id: p.id, amount: '0' }],
                    })
                  }
                />{' '}
                {p.name}
              </label>
              {payer && (
                <>
                  <label>
                    {key('paidBy', { person: p.name })}
                    <input
                      className={field}
                      inputMode="decimal"
                      dir="ltr"
                      value={payer.amount}
                      onChange={(e) =>
                        patch({
                          payers: d.payers.map((s) => (s.person_id === p.id ? { ...s, amount: e.target.value } : s)),
                        })
                      }
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      patch({ payers: d.payers.map((s) => (s.person_id === p.id ? { ...s, amount: d.total } : s)) })
                    }
                  >
                    {key('useTotal')}
                  </button>
                </>
              )}
            </div>
          );
        })}
        {!d.payers.length && <p>{t('costs.exact.nobodyPaid')}</p>}
      </fieldset>
      <label>
        {t('costs.exact.split')}
        <select
          aria-label={t('costs.exact.split')}
          className={field}
          value={d.split_mode}
          onChange={(e) => mode(e.target.value as ExactExpenseDesired['split_mode'])}
        >
          <option value="unallocated">{key('noSplit')}</option>
          <option value="equal">{t('costs.exact.equally')}</option>
          <option value="custom">{t('costs.exact.custom')}</option>
          <option value="ticket">{t('costs.exact.items')}</option>
        </select>
      </label>
      {(d.split_mode === 'equal' || d.split_mode === 'custom') && (
        <fieldset>
          <legend>{t('costs.exact.participants')}</legend>
          {people.map((p) => {
            const share = d.shares.find((s) => s.person_id === p.id);
            return (
              <div key={p.id} className="flex flex-wrap gap-2">
                <label>
                  <input
                    type="checkbox"
                    checked={!!share}
                    onChange={() =>
                      patch({
                        shares: share
                          ? d.shares.filter((s) => s.person_id !== p.id)
                          : [...d.shares, { person_id: p.id, amount: d.split_mode === 'equal' ? null : '0' }],
                      })
                    }
                  />
                  {p.name}
                </label>
                {share && d.split_mode === 'custom' && (
                  <label>
                    {key('shareFor', { person: p.name })}
                    <input
                      className={field}
                      inputMode="decimal"
                      dir="ltr"
                      value={share.amount ?? ''}
                      onChange={(e) =>
                        patch({
                          shares: d.shares.map((s) => (s.person_id === p.id ? { ...s, amount: e.target.value } : s)),
                        })
                      }
                    />
                  </label>
                )}
              </div>
            );
          })}
        </fieldset>
      )}
      {d.split_mode === 'ticket' && <ExpenseTicketFields desired={d} change={change} people={people} />}
    </>
  );
}
function ExpenseTicketFields({ desired: d, change, people }: Model) {
  const { t } = useTranslation(),
    key = (part: string, params?: Record<string, string | number>) => t('costs.expenseForm.' + part, params);
  const update = (id: string, values: Partial<ExactExpenseDesired['items'][number]>) =>
    change({ ...d, items: d.items.map((i) => (i.id === id ? { ...i, ...values } : i)) });
  return (
    <fieldset className="flex flex-col gap-3">
      <legend>{t('costs.exact.items')}</legend>
      {d.items.map((item, index) => (
        <div key={item.id} className="rounded-lg border border-edge p-3">
          <label>
            {key('itemName', { count: index + 1 })}
            <input className={field} value={item.name} onChange={(e) => update(item.id, { name: e.target.value })} />
          </label>
          <label>
            {key('itemAmount', { count: index + 1 })}
            <input
              className={field}
              inputMode="decimal"
              dir="ltr"
              value={item.amount}
              onChange={(e) => update(item.id, { amount: e.target.value })}
            />
          </label>
          {people.map((p) => (
            <label key={p.id}>
              <input
                type="checkbox"
                aria-label={key('itemPerson', { person: p.name, count: index + 1 })}
                checked={item.person_ids.includes(p.id)}
                onChange={() =>
                  update(item.id, {
                    person_ids: item.person_ids.includes(p.id)
                      ? item.person_ids.filter((id) => id !== p.id)
                      : [...item.person_ids, p.id],
                  })
                }
              />
              {p.name}
            </label>
          ))}
          <button type="button" onClick={() => change({ ...d, items: d.items.filter((i) => i.id !== item.id) })}>
            {key('removeItem', { count: index + 1 })}
          </button>
        </div>
      ))}
      <button
        type="button"
        onClick={() =>
          change({ ...d, items: [...d.items, { id: crypto.randomUUID(), name: '', amount: '0', person_ids: [] }] })
        }
      >
        {key('addItem')}
      </button>
    </fieldset>
  );
}
export function ExpenseReceiptFields({
  files,
  changeFiles,
  receipts,
  selected,
  changeSelected,
  allowUploads = true,
}: {
  files: File[];
  allowUploads?: boolean;
  changeFiles: (files: File[]) => void;
  receipts: ExpenseFormReceipt[];
  selected: string[];
  changeSelected: (ids: string[]) => void;
}) {
  const { t } = useTranslation(),
    key = (part: string, params?: Record<string, string | number>) => t('costs.expenseForm.' + part, params);
  return (
    <fieldset className="flex flex-col gap-2">
      <legend>{t('costs.exact.receipts')}</legend>
      {allowUploads && (
        <label>
          {key('addReceiptFiles')}
          <input
            type="file"
            className="block w-full min-w-0"
            accept="image/*,.pdf,.heic,.heif"
            multiple
            onChange={(e) => {
              changeFiles([...files, ...Array.from(e.target.files ?? [])]);
              e.target.value = '';
            }}
          />
        </label>
      )}
      {allowUploads && <p>{key('uploadHelp')}</p>}
      {files.map((file, index) => (
        <div key={index} className="flex gap-2">
          <bdi className="min-w-0 flex-1 break-all">{file.name}</bdi>
          <button
            type="button"
            aria-label={key('removeReceipt', { count: index + 1 })}
            className="shrink-0"
            onClick={() => changeFiles(files.filter((_, i) => i !== index))}
          >
            {t('common.remove')}
          </button>
        </div>
      ))}
      {receipts.map((r) => (
        <label key={r.id}>
          <input
            type="checkbox"
            checked={selected.includes(r.id)}
            onChange={() =>
              changeSelected(selected.includes(r.id) ? selected.filter((id) => id !== r.id) : [...selected, r.id])
            }
          />
          {r.name}
        </label>
      ))}
      {!!files.length && !!selected.length && <p role="status">{key('mixedReceipts')}</p>}
    </fieldset>
  );
}
