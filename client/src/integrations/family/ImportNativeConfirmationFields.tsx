import { importSourceFields } from './bookingImportSourceReview';
import type { NativeImportChoices } from './importNativeConfirmation';
import type { ImportNativeDraft } from './importNativeDraftContract';
import type { ImportNativeEditingSession } from './importNativeEditorPort';
import { importNativeTargetLabel, importNativeTargetOptions, importNativeValue } from './importNativeFieldPresentation';
import type { ImportNativeReviewState } from './importNativeReviewState';
import { TransportFormField as Field } from './TransportFormField';
import { transportInput } from './transportFormStyles';
export function ImportNativeConfirmationFields({
  session,
  draft,
  value,
  change,
}: {
  session: ImportNativeEditingSession;
  draft: ImportNativeDraft;
  value: ImportNativeReviewState;
  change: (v: ImportNativeReviewState) => void;
}) {
  const item = session.source.items.find((i) => i.id === session.itemId);
  if (!item) throw new Error('The retained source item is unavailable.');
  const original = importSourceFields(item.original),
    targets = importNativeTargetOptions(draft.payload);
  const set = (path: string, choice: NativeImportChoices['fields'][number]) =>
    change({ ...value, fields: new Map(value.fields).set(path, choice), details: false, followups: false });
  return (
    <section className="space-y-3" aria-label="Final source confirmation">
      <h3 className="font-semibold">Confirm the kept booking details</h3>
      <p className="text-sm">
        Check every extracted field against your document and the details above. A correction needs the booking fields
        you chose and a note. For an omission, clear its booking values above and keep the details first.
      </p>
      <p className="text-sm">
        {value.fields.size} of {draft.projection.fields.length} source fields confirmed.
      </p>
      {draft.projection.fields.map((f) => {
        const source = original.find((x) => x.path === f.path),
          label = source?.label ?? 'Source field',
          choice = value.fields.get(f.path);
        return (
          <details className="min-w-0 rounded-xl border border-edge p-3" key={f.path}>
            <summary className="cursor-pointer text-sm font-semibold">
              {label} ·{' '}
              {choice
                ? choice.action === 'verified'
                  ? 'Matches source'
                  : choice.action === 'corrected'
                    ? 'Corrected'
                    : choice.action === 'omitted'
                      ? 'Left unset'
                      : 'Source only'
                : 'Not confirmed'}
            </summary>
            <div className="mt-3 space-y-2 text-sm">
              <p className="whitespace-pre-wrap break-words">
                Source: {source?.value === null ? 'Not provided' : String(source?.value ?? 'Not provided')}
              </p>
              {f.note && <p className="whitespace-pre-wrap break-words">Earlier review: {f.note}</p>}
              {f.targets.map((t) => {
                const current = targets.find((x) => x.path === t);
                return current ? (
                  <p key={t}>
                    {importNativeTargetLabel(t)}: {importNativeValue(current.value, session.context, session.people)}
                    {current.active ? '' : ' (kept suggestion; not saved)'}
                  </p>
                ) : null;
              })}
              <Field label={`Final decision · ${label}`}>
                <select
                  className={transportInput}
                  value={choice?.action ?? ''}
                  onChange={(e) => {
                    const action = e.target.value;
                    if (!action) {
                      const fields = new Map(value.fields);
                      fields.delete(f.path);
                      change({ ...value, fields, details: false, followups: false });
                      return;
                    }
                    if (
                      action === 'verified' ||
                      action === 'corrected' ||
                      action === 'omitted' ||
                      action === 'source_only'
                    )
                      set(f.path, { path: f.path, action, targets: action === 'verified' ? f.targets : [], note: '' });
                  }}
                >
                  <option value="">Not confirmed</option>
                  <option value="verified">Matches the source</option>
                  <option value="corrected" disabled={f.decision === 'leave_unset'}>
                    Corrected in booking details
                  </option>
                  <option value="omitted">Leave unset</option>
                  <option value="source_only">Keep only in the source</option>
                </select>
              </Field>
              {choice?.action === 'corrected' && (
                <fieldset className="space-y-2">
                  <legend>Booking fields chosen for {label}</legend>
                  {targets
                    .filter((t) => t.active)
                    .map((t) => (
                      <label key={t.path} className="flex items-start gap-2">
                        <input
                          type="checkbox"
                          checked={choice.targets.includes(t.path)}
                          onChange={(e) =>
                            set(f.path, {
                              ...choice,
                              targets: e.target.checked
                                ? [...choice.targets, t.path]
                                : choice.targets.filter((p) => p !== t.path),
                            })
                          }
                        />
                        <span>
                          {importNativeTargetLabel(t.path)}:{' '}
                          {importNativeValue(t.value, session.context, session.people)}
                        </span>
                      </label>
                    ))}
                </fieldset>
              )}
              {choice && choice.action !== 'verified' && (
                <Field label={`Final review note · ${label}`}>
                  <textarea
                    rows={2}
                    maxLength={4096}
                    className={transportInput}
                    value={choice.note}
                    onChange={(e) => set(f.path, { ...choice, note: e.target.value })}
                  />
                </Field>
              )}
            </div>
          </details>
        );
      })}
      {draft.projection.issues.map((issue, i) => (
        <div className="space-y-2 rounded-xl border border-edge p-3" key={`${issue.path}:${issue.message}`}>
          <p className="whitespace-pre-wrap text-sm">{issue.message}</p>
          <Field label={`Resolution note · source check ${i + 1}`}>
            <textarea
              maxLength={4096}
              className={transportInput}
              value={value.issues[i] ?? ''}
              onChange={(e) => {
                const issues = [...value.issues];
                issues[i] = e.target.value;
                change({ ...value, issues, details: false, followups: false });
              }}
            />
          </Field>
        </div>
      ))}
      <div className="space-y-2 text-sm">
        <h4 className="font-semibold">Requested follow-ups</h4>
        <p>
          {item.followups?.attachDocumentIds.length
            ? `${item.followups.attachDocumentIds.length} document attachment(s) requested`
            : 'No document attachment requested'}{' '}
          · {item.followups?.createExpense ? 'Linked expense requested' : 'No linked expense requested'} ·{' '}
          {item.followups?.createStay ? 'New stay requested' : 'No new stay requested'}
        </p>
        {item.followups?.attachDocumentIds.length || item.followups?.createExpense ? (
          <p role="status">
            Document and expense follow-ups are not available yet. The complete save remains blocked; your draft and
            documents are kept.
          </p>
        ) : null}
        <label className="flex gap-2">
          <input
            type="checkbox"
            checked={value.details}
            onChange={(e) => change({ ...value, details: e.target.checked })}
          />
          I checked all kept booking details, dates, travelers and source decisions.
        </label>
        <label className="flex gap-2">
          <input
            type="checkbox"
            checked={value.followups}
            onChange={(e) => change({ ...value, followups: e.target.checked })}
          />
          I checked the requested follow-ups and the complete save.
        </label>
      </div>
    </section>
  );
}
