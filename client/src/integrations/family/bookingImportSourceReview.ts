import type { BookingImportPreviewItem } from '@trek/shared';
import { dependencyIdentity } from './packingBagDependencyContract';

export type ImportSourceCheck = { path: string; decision: 'use' | 'correct' | 'leave_unset'; note: string };
export type ImportSourceReview = {
  format: 'family.import-source-review.v1';
  review_revision: number;
  original_identity: string;
  fields: ImportSourceCheck[];
};
export type ImportSourceField = { path: string; label: string; value: string | number | boolean | null };
const labels: Record<string, string> = {
  metadata: 'Quoted details',
  _venue: 'Venue',
  _accommodation: 'Stay',
  endpoints: 'Route',
  type: 'Booking type',
  title: 'Title',
  reservation_time: 'Start date and time',
  reservation_end_time: 'End date and time',
  confirmation_number: 'Confirmation code',
  location: 'Address',
  price: 'Quoted amount',
  priceCurrency: 'Quoted currency',
  url: 'Booking link',
  name: 'Name',
  code: 'Code',
  lat: 'Latitude',
  lng: 'Longitude',
  timezone: 'Time zone',
  local_time: 'Local time',
  local_date: 'Local date',
  role: 'Role',
  sequence: 'Order',
  check_in: 'Check-in date',
  check_out: 'Check-out date',
  confirmation: 'Confirmation',
  address: 'Address',
};
/** Literal parsed facts only. No timezone, date, place match or expense is inferred. */
export function importSourceFields(original: BookingImportPreviewItem): ImportSourceField[] {
  const fields: ImportSourceField[] = [];
  const walk = (value: unknown, path: string[], label: string[]) => {
    if (value === undefined) return;
    if (value === null || ['string', 'number', 'boolean'].includes(typeof value)) {
      fields.push({ path: JSON.stringify(path), label: label.join(' · '), value: value as ImportSourceField['value'] });
    } else if (Array.isArray(value))
      value.forEach((v, i) => walk(v, [...path, String(i)], [...label, `Stop ${i + 1}`]));
    else if (typeof value === 'object') {
      for (const [key, v] of Object.entries(value)) {
        if (!path.length && ['source', 'needs_review'].includes(key)) continue;
        walk(
          v,
          [...path, key],
          [
            ...label,
            Object.prototype.hasOwnProperty.call(labels, key) ? labels[key] : key.replace(/^_/, '').replace(/_/g, ' '),
          ]
        );
      }
    }
  };
  walk(original, [], []);
  return fields;
}
const identity = (v: unknown) => dependencyIdentity(v, true);
export function makeImportSourceReview(
  original: BookingImportPreviewItem,
  revision: number,
  checks: readonly ImportSourceCheck[]
): ImportSourceReview {
  const paths = importSourceFields(original).map((f) => f.path);
  if (
    !Number.isSafeInteger(revision) ||
    revision < 1 ||
    checks.length !== paths.length ||
    checks.some(
      (c, i) =>
        !c ||
        Object.keys(c).sort().join(',') !== 'decision,note,path' ||
        c.path !== paths[i] ||
        !['use', 'correct', 'leave_unset'].includes(c.decision) ||
        typeof c.note !== 'string' ||
        c.note.length > 4096 ||
        (c.decision !== 'use' && !c.note.trim())
    )
  )
    throw new Error('Check every extracted field and explain corrections or values you plan to leave unset.');
  const receipt: ImportSourceReview = {
    format: 'family.import-source-review.v1',
    review_revision: revision,
    original_identity: identity(original),
    fields: structuredClone([...checks]),
  };
  if (new TextEncoder().encode(JSON.stringify(receipt)).length > 2 * 1024 * 1024)
    throw new Error('This source review is too large. Keep the original documents.');
  return receipt;
}
export function checkedImportSourceReview(
  original: BookingImportPreviewItem,
  revision: number,
  raw: unknown
): ImportSourceReview {
  const r = raw as ImportSourceReview | undefined;
  if (
    !r ||
    Object.keys(r).sort().join(',') !== 'fields,format,original_identity,review_revision' ||
    r.format !== 'family.import-source-review.v1' ||
    r.review_revision !== revision ||
    r.original_identity !== identity(original) ||
    !Array.isArray(r.fields)
  )
    throw new Error('The retained source review changed or has an unsupported format. Nothing was removed.');
  return makeImportSourceReview(original, revision, r.fields);
}
