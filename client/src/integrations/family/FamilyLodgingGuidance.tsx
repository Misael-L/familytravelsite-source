import type { Accommodation } from '../../types';
import { completeLodgingRow } from './nativeLodgingDetails';
/** Display saved wall clocks verbatim: locale minute formatting must not hide seconds or an overnight offset. */
export function FamilyLodgingGuidance({ stay, dayId }: { stay: Accommodation; dayId: number }) {
  const row = completeLodgingRow(stay);
  if (!row) return null;
  const f = row.fields;
  return (
    <div aria-label="Lodging guidance" className="space-y-1 px-3 py-2 text-xs text-content-muted">
      {stay.start_day_id === dayId && (f.check_in_time || f.check_in_window_end) && (
        <p>
          Check-in: {f.check_in_time}
          {f.check_in_window_end
            ? `${f.check_in_time ? ' – ' : 'until '}${f.check_in_window_end}${f.check_in_window_end_day_offset === 1 ? ' (+1 day)' : ''}`
            : ''}
        </p>
      )}
      {stay.end_day_id === dayId && f.check_out_time && <p>Check-out: {f.check_out_time}</p>}
      {f.time_zone && <p>Time zone: {f.time_zone}</p>}
    </div>
  );
}
