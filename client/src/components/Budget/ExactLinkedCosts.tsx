import { useId } from 'react';
import { useTripStore } from '../../store/tripStore';
import { isExactBudgetItem } from '../../utils/exactBudget';
import { formatMoney } from '../../utils/formatters';
import { DialogButton, DialogFooter, DialogHeader, DialogShell, DialogTile, NEUTRAL_TINT } from '../shared/DialogShell';
/** Exact saved details only. New/edit/link/delete admission belongs to the qualified Costs editor. */
export function ExactLinkedCosts({
  reservationId,
  placeId,
}: {
  reservationId?: number | null;
  placeId?: number | null;
}) {
  const items = useTripStore((s) => s.budgetItems),
    trip = useTripStore((s) => s.trip);
  const linked = items.filter(
    (i) => (reservationId != null && i.reservation_id === reservationId) || (placeId != null && i.place_id === placeId)
  );
  return (
    <section aria-label="Linked costs" className="min-w-0 space-y-2 py-2">
      <h3 className="text-sm font-semibold">
        Costs <span className="text-xs font-normal text-content-muted">Read only</span>
      </h3>
      {linked.length === 0 ? (
        <p className="text-sm text-content-muted">No linked expenses.</p>
      ) : (
        linked.map((item) => {
          if (!isExactBudgetItem(item) || item.trip_id !== trip?.id)
            return (
              <p role="alert" key={item.id}>
                Reload this trip to read its current Costs.
              </p>
            );
          return (
            <div key={item.id} className="min-w-0 rounded-xl border border-edge p-3">
              <p className="break-words">{item.name}</p>
              <p aria-label="Saved expense amount" className="break-all tabular-nums">
                {formatMoney(item.total_price, item.currency!, 'en')}
              </p>
              {item.receipts?.map((file) => (
                <p className="break-words text-xs text-content-muted" key={file.id}>
                  {file.original_name}
                </p>
              ))}
            </div>
          );
        })
      )}
    </section>
  );
}

export function ExactExpenseReadOnly({ onClose }: { onClose: () => void }) {
  const id = useId();
  return (
    <DialogShell
      onClose={onClose}
      labelledBy={id}
      width="narrow"
      header={
        <DialogHeader
          tile={<DialogTile>€</DialogTile>}
          tint={NEUTRAL_TINT}
          title="Expense"
          labelId={id}
          onClose={onClose}
        />
      }
      footer={
        <DialogFooter>
          <DialogButton onClick={onClose}>Close</DialogButton>
        </DialogFooter>
      }
    >
      <p>This expense is currently read only. You can view it in Costs.</p>
    </DialogShell>
  );
}
