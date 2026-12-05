import type { FamilyImportItemRow } from '../../db/familyImportRows';
import type { RetainedFamilyImport } from './bookingImportRetention';
import { checkedImportSourceReview, importSourceFields } from './bookingImportSourceReview';
import { checkedNativeDraft, type ImportNativeDraft } from './importNativeDraftContract';
import { importNativeTargetLabel, importNativeTargetOptions } from './importNativeFieldPresentation';

export function ImportEarlierWork({ item, snapshot }: { item: FamilyImportItemRow; snapshot: RetainedFamilyImport }) {
  const link = snapshot.job.continuations?.find((l) => l.child_item_id === item.id),
    parent = snapshot.items.find((i) => i.id === link?.parent_item_id);
  if (!parent) return null;
  const review = checkedImportSourceReview(parent.original, parent.revision, parent.sourceReview),
    fields = importSourceFields(parent.original),
    draft =
      parent.nativeDraft === undefined ? null : checkedNativeDraft(parent, parent.nativeDraft, snapshot.job.tripId);
  return (
    <details className="min-w-0 space-y-3 rounded-xl border border-edge p-3 text-sm">
      <summary className="cursor-pointer font-semibold">Earlier kept work · entry {parent.ordinal + 1}</summary>
      <p>
        Earlier source choices and booking edits are read only. Review this new entry explicitly; earlier booking edits
        are not applied automatically.
      </p>
      {link?.terminal && (
        <p>Earlier original: {link.terminal.status}. Its complete save and recovery record are kept.</p>
      )}
      <dl className="space-y-2">
        {review.fields.map((f) => (
          <div key={f.path}>
            <dt className="font-semibold">{fields.find((v) => v.path === f.path)?.label ?? 'Source field'}</dt>
            <dd className="whitespace-pre-wrap break-words">
              {f.decision === 'use'
                ? 'Use extracted value'
                : f.decision === 'correct'
                  ? 'Correct in details'
                  : 'Leave unset'}
              {f.note ? ': ' + f.note : ''}
            </dd>
          </div>
        ))}
      </dl>
      {draft && (
        <>
          <h4 className="font-semibold">Earlier booking details</h4>
          <dl className="space-y-2">
            {importNativeTargetOptions(draft.payload).map((t) => (
              <div key={t.path}>
                <dt className="font-semibold">{importNativeTargetLabel(t.path)}</dt>
                <dd className="whitespace-pre-wrap break-words">
                  {keptValue(t.value, draft)}
                  {t.active ? '' : ' (earlier inactive suggestion)'}
                </dd>
              </div>
            ))}
          </dl>
        </>
      )}
      <p>
        Earlier follow-ups: {parent.followups?.attachDocumentIds.length ?? 0} document(s) ·{' '}
        {parent.followups?.createExpense ? 'expense requested' : 'no expense'} ·{' '}
        {parent.followups?.createStay ? 'stay requested' : 'no new stay'}.
      </p>
    </details>
  );
}
function keptValue(value: unknown, draft: ImportNativeDraft): string {
  if (value === null || value === undefined || value === '') return 'Not chosen';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'object') {
    const v = value as { kind?: string; value?: string; day_id?: string };
    if (v.kind === 'unspecified') return 'Date not chosen';
    if (v.kind === 'civil') return v.value ?? 'Date not chosen';
    if (v.kind === 'day') value = v.day_id;
    else return 'Earlier booking selection kept';
  }
  if (typeof value === 'string' && /^[a-f0-9-]{36}$/.test(value)) {
    const day = draft.calendar.find((d) => d.id === value);
    return day ? `Day ${day.day_index} · ${day.civil_day ?? 'dates not chosen'}` : 'Earlier Trip reference';
  }
  return String(value);
}
