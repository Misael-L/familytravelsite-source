import type { NativeImportChoices } from './importNativeConfirmation';
import type { ImportNativeDraft } from './importNativeDraftContract';
export type ImportNativeReviewState = {
  fields: Map<string, NativeImportChoices['fields'][number]>;
  issues: string[];
  details: boolean;
  followups: boolean;
};
export const emptyImportNativeReview = (): ImportNativeReviewState => ({
  fields: new Map(),
  issues: [],
  details: false,
  followups: false,
});
export function importNativeReviewChoices(
  draft: ImportNativeDraft,
  value: ImportNativeReviewState
): NativeImportChoices {
  if (!value.details || !value.followups)
    throw new Error('Check the final booking details and requested follow-ups before saving.');
  const fields = draft.projection.fields.map((f) => {
    const choice = value.fields.get(f.path);
    if (!choice) throw new Error('Confirm every extracted field before saving.');
    return choice;
  });
  if (fields.some((f) => f.action !== 'verified' && !f.note.trim()))
    throw new Error('Add a note for every correction, omission or source-only choice.');
  const missing = draft.projection.issues.findIndex((_, i) => !value.issues[i]?.trim());
  if (missing !== -1) throw new Error(`Explain source check ${missing + 1} before saving.`);
  return {
    details_confirmed: true,
    followups_confirmed: true,
    fields,
    issues: draft.projection.issues.map((issue, i) => ({ ...issue, note: value.issues[i] ?? '' })),
  };
}
