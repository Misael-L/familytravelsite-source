import { decimalToMinor, minorToDecimal } from '@family/backend/lib/costs/exactMoney';
import { calculateExpenseFxMinor } from '@family/backend/lib/costs/expenseFxFact';
import type { ExactPaymentState } from '@family/backend/lib/costs/settlementSnapshot';
import { ArrowLeftRight } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { exactCostsCivilDay } from '../../components/Budget/exactCostsCivilDay';
import {
  DialogButton,
  DialogFooter,
  DialogHeader,
  DialogShell,
  DialogTile,
  NEUTRAL_TINT,
} from '../../components/shared/DialogShell';
import { useTranslation } from '../../i18n';
import { FinancialTransferFlow } from './FinancialTransferFlow';
import type { ExpenseFormCurrency } from './newExpenseFormFields';
import {
  paymentAuthorFacts,
  paymentAuthorPublication,
  snapshotPaymentFormInput,
  type PaymentAuthorOriginal,
  type PaymentFormInput,
  type PaymentPublication,
} from './paymentFormContract';
import { PaymentFieldIssue, paymentFieldsDesired, type PaymentFields } from './paymentFormFields';
import type { PlannerPaymentWorkspace } from './plannerPaymentWorkspacePort';
import type { FamilyCostsPublication } from './settlementPublication';
export type PaymentFormIntent =
  | { kind: 'manual'; payment?: string }
  | { kind: 'undo'; payment: string }
  | { kind: 'settlement'; selection: { from_person_id: string; to_person_id: string } | null };
const CONTROL = 'w-full min-w-0 rounded-lg border border-edge bg-surface-input px-3 py-2';
export function FamilyPaymentForm({
  intent,
  session,
  publication,
  currencies,
  onClose,
  onSaved,
}: {
  tripId: number;
  intent: PaymentFormIntent;
  session: Pick<PlannerPaymentWorkspace, 'snapshot' | 'draft' | 'directAvailable' | 'proposalsAvailable'>;
  publication: FamilyCostsPublication;
  currencies: ExpenseFormCurrency[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t } = useTranslation(),
    key = (part: string) => t('costs.paymentForm.' + part);
  const label = useId(),
    draft = useRef<ReturnType<PlannerPaymentWorkspace['draft']> | null>(null),
    [publicationMode, setPublicationMode] = useState<PaymentPublication>(
      session.directAvailable === false ? 'propose' : 'direct'
    ),
    snapshot = session.snapshot,
    prior = 'payment' in intent ? snapshot.payments.find((p) => p.id === intent.payment) : undefined,
    [paymentId] = useState(() => prior?.id ?? crypto.randomUUID()),
    names = new Map([...publication.roster, ...publication.people].map((p) => [p.person_id, p.name])),
    people = prior ? [...names].map(([person_id, name]) => ({ person_id, name })) : publication.roster,
    person = (id: string) => names.get(id) ?? t('costs.exact.traveler'),
    [fields, setFields] = useState<PaymentFields>(() => ({
      from: prior?.from_person_id ?? people[0]?.person_id ?? '',
      to: prior?.to_person_id ?? people[1]?.person_id ?? '',
      amount: prior?.source.amount ?? '',
      currency: prior?.source.currency_code ?? snapshot.currency?.currency_code ?? '',
      rate: '1',
      day: prior?.settled_on ?? '',
      note: prior?.note ?? '',
      replace: !prior,
      effective: '',
    })),
    [phase, setPhase] = useState<
      'editing' | 'reviewing' | 'reviewed' | 'sending' | 'held' | 'reviewfailed' | 'cancelled'
    >('editing'),
    [prepared, setPrepared] = useState<PaymentAuthorOriginal | null>(null),
    [problem, setProblem] = useState(''),
    lock = useRef(false),
    dispatching = useRef(false);
  let input: PaymentFormInput | null = null,
    invalid = '';
  try {
    if ('payment' in intent && !prior) invalid = 'missingPayment';
    else if (intent.kind !== 'undo' && new TextEncoder().encode(fields.note).length > 20000) invalid = 'noteTooLong';
    if (invalid) throw new PaymentFieldIssue('details');
    input =
      intent.kind === 'undo'
        ? { kind: 'payment', payment_id: prior!.id, desired: null }
        : intent.kind === 'settlement'
          ? {
              kind: 'settlement',
              mode: intent.selection ? 'quick' : 'all',
              selection: intent.selection,
              metadata: { settled_on: fields.day || null, note: fields.note || null },
            }
          : {
              kind: 'payment',
              payment_id: paymentId,
              desired: paymentFieldsDesired(fields, currencies, snapshot, prior),
            };
    input = snapshotPaymentFormInput(input, snapshot.scope.trip_id);
  } catch (error) {
    input = null;
    invalid ||= error instanceof PaymentFieldIssue ? 'validation.' + error.code : 'validation.details';
  }
  const busy = phase === 'reviewing' || phase === 'sending',
    frozen = phase !== 'editing';
  const change = <K extends keyof PaymentFields>(key: K, value: PaymentFields[K]) => {
    if (!lock.current) setFields((f) => ({ ...f, [key]: value }));
  };
  const review = () => {
    if (!input || lock.current) return;
    lock.current = true;
    setPhase('reviewing');
    setProblem('');
    const captured = input;
    void Promise.resolve()
      .then(() => {
        const action = session.draft(publicationMode);
        draft.current = action;
        return action.prepare(captured);
      })
      .then(
        (value) => {
          setPrepared(value);
          setPhase('reviewed');
        },
        () => {
          setProblem('reviewUnavailable');
          setPhase('reviewfailed');
        }
      );
  };
  const submit = () => {
    if (phase !== 'reviewed' || dispatching.current || !draft.current) return;
    dispatching.current = true;
    setPhase('sending');
    void draft.current.submit().then(
      (result) => {
        if (result.status === 'committed' || result.status === 'proposed') {
          try {
            onSaved();
          } catch {
            setPhase('held');
            setProblem(result.status === 'proposed' ? 'proposalRefresh' : 'savedRefresh');
          }
        } else if (result.status === 'cancelled') {
          setPhase('cancelled');
          setProblem('cancelled');
        } else {
          setPhase('held');
          setProblem('held');
        }
      },
      () => {
        setPhase('held');
        setProblem('unconfirmed');
      }
    );
  };
  return (
    <DialogShell
      labelledBy={label}
      width="editor"
      blocked={busy}
      onClose={onClose}
      discardGuard={fields}
      header={
        <DialogHeader
          labelId={label}
          title={
            intent.kind === 'undo'
              ? t('costs.exact.undoPayment')
              : intent.kind === 'settlement'
                ? t('costs.settleUp')
                : prior
                  ? t('costs.editPayment')
                  : t('costs.addPayment')
          }
          tile={
            <DialogTile>
              <ArrowLeftRight aria-hidden />
            </DialogTile>
          }
          tint={NEUTRAL_TINT}
          onClose={() => {
            if (!busy) onClose();
          }}
        />
      }
      footer={
        <DialogFooter>
          <DialogButton disabled={busy} onClick={onClose}>
            {t('common.close')}
          </DialogButton>
          {phase === 'editing' ? (
            <DialogButton variant="primary" disabled={!input} onClick={review}>
              {key(intent.kind === 'undo' ? 'reviewUndo' : 'reviewPayment')}
            </DialogButton>
          ) : phase === 'reviewed' ? (
            <DialogButton variant="primary" onClick={submit}>
              {publicationMode === 'propose'
                ? t('costs.planningGovernance.submit')
                : intent.kind === 'undo'
                  ? key('confirmUndo')
                  : key('recordPayment')}
            </DialogButton>
          ) : busy ? (
            <span role="status">{key(phase === 'reviewing' ? 'checking' : 'recording')}</span>
          ) : null}
        </DialogFooter>
      }
    >
      {session.proposalsAvailable && (
        <div className="mb-4 space-y-2">
          <label className="block">
            {key('action')}
            <select
              aria-label={key('action')}
              className={CONTROL}
              disabled={frozen}
              value={publicationMode}
              onChange={(e) => {
                if (!lock.current) setPublicationMode(e.target.value as PaymentPublication);
              }}
            >
              {session.directAvailable !== false && <option value="direct">{key('direct')}</option>}
              <option value="propose">{key('propose')}</option>
            </select>
          </label>
          {publicationMode === 'propose' && <p>{key('proposalHelp')}</p>}
        </div>
      )}
      {!prepared ? (
        <fieldset disabled={frozen} className="space-y-4">
          {intent.kind === 'manual' && (
            <>
              <div className="grid gap-3 sm:grid-cols-2">
                <label>
                  {t('costs.from')}
                  <select
                    aria-label={t('costs.from')}
                    className={CONTROL}
                    value={fields.from}
                    onChange={(e) => change('from', e.target.value)}
                  >
                    {people.map((p) => (
                      <option key={p.person_id} value={p.person_id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  {t('costs.to')}
                  <select
                    aria-label={t('costs.to')}
                    className={CONTROL}
                    value={fields.to}
                    onChange={(e) => change('to', e.target.value)}
                  >
                    {people.map((p) => (
                      <option key={p.person_id} value={p.person_id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <label className="block">
                {key('amount')}
                <input
                  aria-label={key('amount')}
                  className={CONTROL}
                  inputMode="decimal"
                  value={fields.amount}
                  onChange={(e) => change('amount', e.target.value)}
                />
              </label>
              <label className="block">
                {t('costs.currency')}
                <select
                  aria-label={t('costs.currency')}
                  className={CONTROL}
                  value={fields.currency}
                  disabled={!fields.replace}
                  onChange={(e) => {
                    if (!lock.current)
                      setFields((f) => ({
                        ...f,
                        currency: e.target.value,
                        rate: e.target.value === snapshot.currency?.currency_code ? '1' : '',
                      }));
                  }}
                >
                  {fields.replace ? (
                    currencies.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.code}
                      </option>
                    ))
                  ) : (
                    <option value={fields.currency}>{fields.currency || t('costs.exact.currencyUnknown')}</option>
                  )}
                </select>
              </label>
              {prior && (
                <label className="block">
                  <input
                    type="checkbox"
                    checked={fields.replace}
                    disabled={!snapshot.currency}
                    onChange={(e) => {
                      if (!lock.current)
                        setFields((f) => ({
                          ...f,
                          replace: e.target.checked,
                          currency: prior.source.currency_code ?? snapshot.currency?.currency_code ?? '',
                          rate: prior.source.currency_code === snapshot.currency?.currency_code ? '1' : '',
                        }));
                    }}
                  />{' '}
                  {key('replaceConversion')}
                </label>
              )}
              {!fields.replace ? (
                <p>{key('keepConversion')}</p>
              ) : (
                <>
                  <p>
                    {key('target')}:{' '}
                    {snapshot.currency ? (
                      <bdi dir="ltr">{snapshot.currency.currency_code}</bdi>
                    ) : (
                      key('chooseTripCurrency')
                    )}
                  </p>
                  <label className="block">
                    {key('rate')}
                    <input
                      aria-label={key('rate')}
                      className={CONTROL}
                      inputMode="decimal"
                      readOnly={fields.currency === snapshot.currency?.currency_code}
                      value={fields.rate}
                      onChange={(e) => change('rate', e.target.value)}
                    />
                  </label>
                  <label className="block">
                    {key('effective')}
                    <input
                      className={CONTROL}
                      type="datetime-local"
                      step="1"
                      value={fields.effective}
                      onChange={(e) => change('effective', e.target.value)}
                    />
                  </label>
                </>
              )}
            </>
          )}
          {intent.kind === 'undo' && prior && (
            <>
              <p>{key('undoHelp')}</p>
              <PaymentLine payment={prior} person={person} />
            </>
          )}
          {intent.kind !== 'undo' && (
            <>
              <label className="block">
                {key('date')}
                <input
                  aria-label={key('date')}
                  className={CONTROL}
                  type="date"
                  value={fields.day}
                  onChange={(e) => change('day', e.target.value)}
                />
              </label>
              <label className="block">
                {t('costs.note')}
                <textarea
                  aria-label={t('costs.note')}
                  className={CONTROL}
                  rows={3}
                  value={fields.note}
                  maxLength={20000}
                  onChange={(e) => change('note', e.target.value)}
                />
              </label>
            </>
          )}
        </fieldset>
      ) : (
        <PaymentReview original={prepared} prior={prior} person={person} />
      )}
      {!prepared && invalid && <p role="status">{key(invalid)}</p>}
      {phase === 'reviewfailed' && <p>{key('reviewFailed')}</p>}
      {problem && <p role="status">{key(problem)}</p>}
    </DialogShell>
  );
}
function PaymentLine({ payment: p, person }: { payment: ExactPaymentState; person: (id: string) => string }) {
  const { t } = useTranslation();
  return (
    <p className="break-words">
      <FinancialTransferFlow from={person(p.from_person_id)} to={person(p.to_person_id)} />:{' '}
      <bdi dir="ltr" className="break-all tabular-nums">
        {p.source.amount}
        {p.source.currency_code ? ' ' + p.source.currency_code : ''}
      </bdi>
      {!p.source.currency_code && <> {t('costs.exact.currencyUnknown')}</>}
    </p>
  );
}
function PaymentReview({
  original,
  prior,
  person,
}: {
  original: PaymentAuthorOriginal;
  prior?: ExactPaymentState;
  person: (id: string) => string;
}) {
  const { t, locale } = useTranslation(),
    key = (part: string) => t('costs.paymentForm.' + part),
    day = (value: string | null) => exactCostsCivilDay(value, locale, t('costs.exact.undated'));
  const c = paymentAuthorFacts(original),
    proposed = paymentAuthorPublication(original) === 'propose';
  if (c.kind === 'settlement') {
    const currency = c.money.currency;
    if (!currency) throw Error('Settlement currency required.');
    return (
      <section aria-label={key('review')} className="min-w-0 space-y-4 break-words">
        <h3 className="font-semibold">{key(proposed ? 'proposedTransfers' : 'recordTransfers')}</h3>
        {!c.transfers.length ? (
          <p>{t('costs.exact.noPaymentsNeeded')}</p>
        ) : (
          <ul className="space-y-3">
            {c.transfers.map((p) => (
              <li key={p.from_person_id + ':' + p.to_person_id}>
                <FinancialTransferFlow from={person(p.from_person_id)} to={person(p.to_person_id)} />:{' '}
                <bdi dir="ltr" className="break-all tabular-nums">
                  {minorToDecimal(p.amount_minor, currency.minor_unit)} {currency.currency_code}
                </bdi>
              </li>
            ))}
          </ul>
        )}
        <p>
          {t('budget.table.date')}: {day(c.metadata.settled_on)}
        </p>
        {c.metadata.note && <p className="whitespace-pre-wrap">{c.metadata.note}</p>}
        <p>{key(proposed ? 'proposalHelp' : 'balanceHelp')}</p>
      </section>
    );
  }
  const d = c.desired;
  if (!d)
    return (
      <section aria-label={key('review')} className="min-w-0 space-y-4 break-words">
        <h3 className="font-semibold">{proposed ? t('costs.paymentReview.proposedRemove') : key('confirmUndo')}</h3>
        {prior && <PaymentLine payment={prior} person={person} />}
        <p>{proposed ? t('costs.paymentReview.deleteHelp') : key('undoResult')}</p>
      </section>
    );
  const selection = d.fx_selection,
    replacement = selection.mode === 'replace' ? selection : null;
  const converted = replacement
    ? calculateExpenseFxMinor(
        decimalToMinor(d.amount, replacement.source.minor_unit).toString(),
        replacement.source,
        replacement.target,
        replacement.rate
      )
    : null;
  const currency = replacement?.source.currency_code ?? prior?.source.currency_code;
  return (
    <section aria-label={key('review')} className="min-w-0 space-y-4 break-words">
      <h3 className="font-semibold">
        {proposed
          ? t('costs.paymentReview.' + (prior ? 'proposedChange' : 'proposedNew'))
          : key(prior ? 'replacePayment' : 'recordPayment')}
      </h3>
      <p>
        <FinancialTransferFlow from={person(d.from_person_id)} to={person(d.to_person_id)} />
      </p>
      <p className="font-semibold">
        <bdi dir="ltr" className="break-all tabular-nums">
          {d.amount}
          {currency ? ' ' + currency : ''}
        </bdi>
        {!currency && <> {t('costs.exact.currencyUnknown')}</>}
      </p>
      <p>
        {converted ? (
          <>
            {t('costs.paymentReview.converted')}:{' '}
            <bdi dir="ltr" className="break-all tabular-nums">
              {minorToDecimal(converted.amount_minor, converted.minor_unit)} {converted.currency_code}
            </bdi>
          </>
        ) : (
          key('keepConversion')
        )}
      </p>
      {replacement && (
        <p>
          {t('costs.exact.recordedConversion')}:{' '}
          <bdi dir="ltr" className="break-all">
            1 {replacement.source.currency_code} = {replacement.rate} {replacement.target.currency_code}
          </bdi>
        </p>
      )}
      <p>
        {t('budget.table.date')}: {day(d.settled_on)}
      </p>
      {d.note && <p className="whitespace-pre-wrap">{d.note}</p>}
    </section>
  );
}
