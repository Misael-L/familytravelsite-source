import { minorToDecimal } from '@family/backend/lib/costs/exactMoney';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { onPrivateSessionEnd } from '../../db/privateSessionEvents';
import { useTranslation } from '../../i18n';
import { onFamilyActorChange } from '../../integrations/family/actorEvents';
import { costsReadControlsQualified } from '../../integrations/family/costsReadControlsQualification';
import { expensePlanningQualificationEnabled } from '../../integrations/family/expensePlanningQualification';
import { FamilyExpensePlanningEditor } from '../../integrations/family/FamilyExpensePlanningEditor';
import { FamilyPlanningGovernancePanel } from '../../integrations/family/FamilyPlanningGovernancePanel';
import { useFamilyPlannerController } from '../../integrations/family/plannerControllerContext';
import { planningGovernanceQualificationEnabled } from '../../integrations/family/planningGovernanceQualification';
import type { FamilyCostsPublication } from '../../integrations/family/settlementPublication';
import { currentFilePreviewPort } from '../../repo/filePreview';
import { useTripStore } from '../../store/tripStore';
import { captureReadSession } from '../../sync/readSession';
import type { ExactBudgetItem } from '../../types';
import { downloadBlob } from '../../utils/fileDownload';
import { catMeta } from './costsCategories';
import { readCostsView, saveCostsView, type CostsView } from './costsViewPreference';
import { exactCostsCivilDay } from './exactCostsCivilDay';
import {
  buildExactCostsCsv,
  emptyCostsReadFilters,
  exactCostsReadModel,
  filterExactCosts,
} from './exactCostsReadModel';
import { FamilyCostsReadToolbar } from './FamilyCostsReadToolbar';
import { FamilyExactCostsTable } from './FamilyExactCostsTable';
import { FamilyExactExpenseDetail } from './FamilyExactExpenseDetail';
import { ReceiptPreviewModal } from './ReceiptPreviewModal';
const BUTTON = 'rounded-lg border border-edge px-3 py-2 text-sm disabled:opacity-40';
/** Read interactions over the checked full cohort; financial writers stay on their independent admission. */
export function FamilyCostsExplorer({
  tripId,
  publication,
  onEdit,
  onDelete,
  busy,
  planningBusy,
  onPlanningActive,
  paymentActions,
}: {
  tripId: number;
  publication: FamilyCostsPublication;
  onEdit?: (id: string) => void;
  onDelete?: (id: string) => void;
  busy: boolean;
  planningBusy?: boolean;
  onPlanningActive?: (active: boolean) => void;
  paymentActions?: { busy: boolean; edit: (id: string) => void; undo: (id: string) => void };
}) {
  const controller = useFamilyPlannerController(),
    owner = controller?.owner,
    { t, locale } = useTranslation(),
    files = useTripStore((s) => s.files),
    [filters, setFilters] = useState(emptyCostsReadFilters),
    [selected, setSelected] = useState<string | null>(null),
    [planning, setPlanning] = useState<string | null>(null),
    [governance, setGovernance] = useState<string | null>(null),
    [preview, setPreview] = useState<{ expense: string; file: number } | null>(null),
    [problem, setProblem] = useState(''),
    [retired, setRetired] = useState(false),
    alive = useRef(true),
    [, refresh] = useState(0);
  const [opening] = useState(() => {
    try {
      if (!owner) return null;
      return {
        owner,
        read: captureReadSession(),
        context: owner.repository.captureContext(publication.snapshot.scope.trip_id, { revision: false }),
      };
    } catch {
      return null;
    }
  });
  const [view, setView] = useState<CostsView>(() => {
    try {
      opening?.context.assertCurrent();
      return opening ? readCostsView(opening.read) : 'list';
    } catch {
      return 'list';
    }
  });
  const day = (value: string | null) => exactCostsCivilDay(value, locale, t('costs.exact.undated'));
  useLayoutEffect(() => {
    alive.current = true;
    const end = onPrivateSessionEnd(() => {
      alive.current = false;
      setRetired(true);
    });
    const changed = owner?.repository.subscribeContext(() => refresh((n) => n + 1));
    const actor = onFamilyActorChange(() => refresh((n) => n + 1));
    return () => {
      alive.current = false;
      end();
      changed?.();
      actor();
    };
  }, [owner]);
  const views = owner?.repository.knownViews();
  const model = useMemo(() => {
    try {
      if (!views) return null;
      return exactCostsReadModel(publication, views, files);
    } catch {
      return null;
    }
  }, [publication, views, files]);
  const checkContext = () => {
    if (
      !opening ||
      retired ||
      owner !== opening.owner ||
      !views ||
      !costsReadControlsQualified() ||
      !controller?.publication ||
      controller.publication.layer !== 'published' ||
      !controller.publication.current() ||
      controller.publication.session.userId !== publication.snapshot.scope.user_id ||
      controller.publication.session.personId !== publication.snapshot.scope.person_id ||
      controller.publication.session.familyId !== publication.snapshot.scope.family_id ||
      controller.publication.trip !== publication.snapshot.scope.trip_id ||
      controller.publication.ids !== views.ids ||
      owner.repository.knownViews() !== views ||
      useTripStore.getState().familyCosts !== publication ||
      useTripStore.getState().trip?.id !== tripId
    )
      throw Error(t('costs.exact.reload'));
    opening.read.assertCurrent();
    opening.context.assertCurrent();
  };
  let current = !!model;
  try {
    checkContext();
  } catch {
    current = false;
  }
  const check = () => {
    if (!alive.current) throw Error(t('costs.exact.reload'));
    checkContext();
  };
  const act = (work: () => void) => {
    try {
      check();
      if (!model) throw Error(t('costs.exact.reloadReceipts'));
      work();
    } catch (error) {
      setProblem(error instanceof Error ? error.message : t('costs.exact.unavailable'));
    }
  };
  if (!current) return <p role="status">{t('costs.exact.reload')}</p>;
  if (!model) return null;
  const visible = filterExactCosts(model, filters),
    selectedRow = model.rows.find((r) => r.family_exact.state.id === selected),
    previewRow = model.rows.find((r) => r.family_exact.state.id === preview?.expense),
    previewIndex = previewRow?.receipts?.findIndex((r) => r.id === preview?.file) ?? -1,
    amount = (r: ExactBudgetItem) => r.total_price + ' ' + r.currency,
    details = (row: ExactBudgetItem) => (
      <button
        type="button"
        className={BUTTON}
        onClick={() => act(() => setSelected(row.family_exact.state.id))}
        aria-label={t('costs.exact.detailsFor', { name: row.name })}
      >
        {t('costs.exact.details')}
      </button>
    ),
    edit = (row: ExactBudgetItem) =>
      onEdit && (
        <button
          type="button"
          className={BUTTON}
          disabled={busy}
          onClick={() => act(() => onEdit(row.family_exact.state.id))}
          aria-label={t('costs.exact.editNamed', { name: row.name })}
        >
          {t('costs.exact.edit')}
        </button>
      );
  const remove = (row: ExactBudgetItem) =>
    onDelete && (
      <button
        type="button"
        className={BUTTON}
        disabled={busy}
        onClick={() => act(() => onDelete(row.family_exact.state.id))}
        aria-label={t('costs.exact.removeNamed', { name: row.name })}
      >
        {t('costs.exact.remove')}
      </button>
    );
  const planningBlocked = planningBusy ?? busy;
  const planningButton = (row: ExactBudgetItem) =>
    expensePlanningQualificationEnabled() && (
      <button
        type="button"
        className={BUTTON}
        disabled={planningBlocked}
        aria-expanded={planning === row.family_exact.state.id}
        aria-label={t('costs.planning.title') + ' · ' + row.name}
        onClick={() =>
          act(() => {
            setGovernance(null);
            setPlanning((value) => (value === row.family_exact.state.id ? null : row.family_exact.state.id));
          })
        }
      >
        {t('costs.planning.title')}
      </button>
    );
  const governanceButton = (row: ExactBudgetItem) =>
    planningGovernanceQualificationEnabled() && (
      <button
        type="button"
        className={BUTTON}
        disabled={planningBlocked}
        aria-expanded={governance === row.family_exact.state.id}
        aria-label={t('costs.planningGovernance.title') + ' · ' + row.name}
        onClick={() =>
          act(() => {
            setPlanning(null);
            setGovernance((value) => (value === row.family_exact.state.id ? null : row.family_exact.state.id));
          })
        }
      >
        {t('costs.planningGovernance.title')}
      </button>
    );
  const planningEditor = (row: ExactBudgetItem) =>
    governance === row.family_exact.state.id &&
    !planningBlocked &&
    planningGovernanceQualificationEnabled() &&
    owner ? (
      <FamilyPlanningGovernancePanel
        key={'governance:' + row.family_exact.state.id}
        repo={owner.repository}
        tripId={tripId}
        expense={row.family_exact.state}
        cohort={publication}
        assertCurrent={check}
        personName={model.person}
        onActiveChange={onPlanningActive}
      />
    ) : planning === row.family_exact.state.id && !planningBlocked && expensePlanningQualificationEnabled() && owner ? (
      <FamilyExpensePlanningEditor
        key={row.family_exact.state.id}
        repo={owner.repository}
        tripId={tripId}
        expense={row.family_exact.state}
        cohort={publication}
        assertCurrent={check}
        onActiveChange={onPlanningActive}
      />
    ) : null;
  return (
    <>
      <FamilyCostsReadToolbar
        model={model}
        visible={visible}
        filters={filters}
        view={view}
        onFilters={(next) => act(() => setFilters(next))}
        onView={(next) =>
          act(() => {
            if (!opening) return;
            saveCostsView(opening.read, next);
            check();
            setView(next);
          })
        }
        onExport={() =>
          act(() => {
            const csv = buildExactCostsCsv(model);
            check();
            downloadBlob(new Blob([csv], { type: 'text/csv;charset=utf-8;' }), 'trip-expenses.csv');
          })
        }
      />
      {problem && <p role="alert">{problem}</p>}
      <section aria-label={t('costs.expenses')}>
        <h3 className="font-semibold">{t('costs.expenses')}</h3>
        {!visible.rows.length ? (
          <p className="py-4 text-content-muted">
            {t(model.rows.length ? 'costs.exact.noMatches' : 'costs.exact.noExpenses')}
          </p>
        ) : view === 'list' ? (
          <ul className="divide-y divide-edge">
            {[...visible.rows]
              .sort((a, b) => (b.expense_date ?? '').localeCompare(a.expense_date ?? '') || a.sort_order - b.sort_order)
              .map((row) => (
                <li key={row.id} className="min-w-0 space-y-2 py-3">
                  <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                    <p className="min-w-0 break-words font-medium">{row.name}</p>
                    <div className="flex flex-wrap gap-2">
                      {details(row)}
                      {edit(row)}
                      {remove(row)}
                      {planningButton(row)}
                      {governanceButton(row)}
                    </div>
                  </div>
                  <p className="break-all tabular-nums">
                    <bdi dir="ltr">{amount(row)}</bdi>
                  </p>
                  <p className="text-sm text-content-muted">
                    {day(row.expense_date)} · {t(catMeta(row.category).labelKey)}
                  </p>
                  {row.note && <p className="break-words text-sm">{row.note}</p>}
                  {planningEditor(row)}
                  {!!row.receipts?.length && (
                    <p className="text-sm">{t('costs.exact.receiptsCount', { count: row.receipts.length })}</p>
                  )}
                </li>
              ))}
          </ul>
        ) : (
          <FamilyExactCostsTable
            rows={visible.rows}
            person={model.person}
            interact={act}
            expanded={planningEditor}
            actions={(row) => (
              <div className="flex flex-wrap gap-2">
                {details(row)}
                {edit(row)}
                {remove(row)}
                {planningButton(row)}
                {governanceButton(row)}
              </div>
            )}
          />
        )}
      </section>
      <section aria-label={t('costs.exact.payments')}>
        <h3 className="font-semibold">{t('costs.exact.payments')}</h3>
        {!visible.payments.length && (
          <p className="py-4 text-content-muted">
            {t(model.snapshot.payments.length ? 'costs.exact.noPaymentMatches' : 'costs.exact.noPayments')}
          </p>
        )}
        <ul className="divide-y divide-edge">
          {visible.payments.map((p) => (
            <li key={p.id} className="min-w-0 space-y-1 py-3">
              <p className="break-words font-medium">
                {model.person(p.from_person_id)} → {model.person(p.to_person_id)}
              </p>
              <p className="break-all tabular-nums">
                <bdi dir="ltr">
                  {p.source.minor_unit === null
                    ? p.source.amount
                    : minorToDecimal(p.source.amount_minor, p.source.minor_unit)}{' '}
                  {p.source.currency_code ?? t('costs.exact.currencyUnknown')}
                </bdi>
              </p>
              <p className="text-xs text-content-muted">{day(p.settled_on)}</p>
              <p className="break-words text-xs text-content-muted" aria-label={t('costs.exact.paymentConversion')}>
                <bdi dir="ltr">
                  {p.fx.target
                    ? `1 ${p.source.currency_code} = ${p.fx.rate} ${p.fx.target.currency_code}`
                    : t('costs.exact.conversionUnknown')}
                </bdi>
              </p>
              {p.note && <p className="break-words text-sm">{p.note}</p>}
              {paymentActions && (
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    className={BUTTON}
                    disabled={paymentActions.busy}
                    aria-label={t('costs.exact.editPaymentNamed', {
                      from: model.person(p.from_person_id),
                      to: model.person(p.to_person_id),
                    })}
                    onClick={() => act(() => paymentActions.edit(p.id))}
                  >
                    {t('costs.exact.editPayment')}
                  </button>
                  <button
                    type="button"
                    className={BUTTON}
                    disabled={paymentActions.busy}
                    aria-label={t('costs.exact.undoPaymentNamed', {
                      from: model.person(p.from_person_id),
                      to: model.person(p.to_person_id),
                    })}
                    onClick={() => act(() => paymentActions.undo(p.id))}
                  >
                    {t('costs.exact.undoPayment')}
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      </section>
      {selected &&
        (!selectedRow ? (
          <p role="status">{t('costs.exact.expenseGone')}</p>
        ) : (
          <FamilyExactExpenseDetail
            row={selectedRow}
            person={model.person}
            onClose={() => setSelected(null)}
            onEdit={
              onEdit && !busy
                ? () =>
                    act(() => {
                      setSelected(null);
                      onEdit(selectedRow.family_exact.state.id);
                    })
                : undefined
            }
            onDelete={
              onDelete && !busy
                ? () =>
                    act(() => {
                      setSelected(null);
                      onDelete(selectedRow.family_exact.state.id);
                    })
                : undefined
            }
            onReceipt={(receipts, index) =>
              act(() => {
                if (!currentFilePreviewPort()) throw Error(t('costs.exact.reloadFiles'));
                const file = receipts[index];
                if (!file) throw Error(t('costs.exact.receiptGone'));
                setPreview({ expense: selectedRow.family_exact.state.id, file: file.id });
              })
            }
          />
        ))}
      {preview && previewRow && previewIndex >= 0 && (
        <ReceiptPreviewModal
          key={preview.expense + ':' + preview.file}
          receipts={previewRow.receipts ?? []}
          initialIndex={previewIndex}
          onClose={() => setPreview(null)}
        />
      )}
    </>
  );
}
