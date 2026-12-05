import { CalendarDays, Check, Loader2 } from 'lucide-react';
import { useState } from 'react';
import { currentPlannerFileCommandPort } from '../../repo/plannerFileCommandPort';
import type { Day, TranslationFn, TripFile } from '../../types';

/** Day attachments use the observed Family command only; never the legacy link queue. */
export function FamilyFileDayLinks({
  file,
  days,
  t,
  refresh,
  onError,
  disabled = false,
  onBusyChange,
  canEdit,
}: {
  file: TripFile;
  days: Day[];
  t: TranslationFn;
  refresh: () => unknown;
  onError: (error: unknown) => void;
  canEdit: () => boolean;
  disabled?: boolean;
  onBusyChange?: (busy: boolean) => void;
}) {
  const [busy, setBusy] = useState<number | null>(null);
  const port = currentPlannerFileCommandPort();
  if (!port || !file.family_linked_day_ids || !days.length) return null;
  const toggle = async (day: number) => {
    if (busy !== null || disabled || !canEdit()) return;
    setBusy(day);
    onBusyChange?.(true);
    try {
      if (file.family_linked_day_ids?.includes(day))
        await port.removeLinkTo(file.trip_id, file.id, (link) => link.day_id === day);
      else await port.addLink(file.trip_id, file.id, { day_id: day });
      await refresh();
    } catch (error) {
      onError(error);
    } finally {
      setBusy(null);
      onBusyChange?.(false);
    }
  };
  return (
    <div role="group" aria-label={t('dayplan.days')} className="my-3 flex flex-col gap-1">
      <p className="px-3 text-xs font-semibold text-content-muted">{t('dayplan.days')}</p>
      {days.map((day) => (
        <button
          type="button"
          key={day.id}
          disabled={busy !== null || disabled}
          aria-pressed={file.family_linked_day_ids?.includes(day.id) ?? false}
          onClick={() => void toggle(day.id)}
          className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-start text-sm text-content hover:bg-surface-tertiary disabled:opacity-60"
        >
          <CalendarDays size={14} />
          <span className="min-w-0 flex-1 truncate">
            {t('dayplan.dayN', { n: day.day_number })}
            {day.title ? ` — ${day.title}` : ''}
          </span>
          {busy === day.id ? (
            <Loader2 size={14} className="animate-spin" />
          ) : file.family_linked_day_ids?.includes(day.id) ? (
            <Check size={14} />
          ) : null}
        </button>
      ))}
    </div>
  );
}
