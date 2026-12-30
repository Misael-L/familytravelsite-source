import type { QueuedMutation, SyncMeta } from './offlineDb';
/** Reuse the established preservation key so older clients retain unknown v2 journals. */
export const ORIGINAL_COMMAND_ARCHIVE_KEY = -4;
export const ORIGINAL_COMMAND_ARCHIVE_MAX_ROWS = 1000;
export const ORIGINAL_COMMAND_ARCHIVE_MAX_BYTES = 24 * 1024 * 1024;
export type OriginalCommandEntry = {
  id: string;
  row: QueuedMutation;
  row_sha256: string;
  state: 'pending' | 'committed' | 'cancelled' | 'proposed' | 'rejected' | 'superseded';
  proof: unknown;
};
export type OriginalCommandDomain =
  | 'booking_creation'
  | 'transport_route'
  | 'transport_document'
  | 'transport_conversion'
  | 'stay_management'
  | 'booking_units'
  | 'booking_unit_reviews'
  | 'booking_lifecycle'
  | 'plan_governance'
  | 'file_selection'
  | 'expense_commands'
  | 'expense_reviews'
  | 'receipt_commands'
  | 'receipt_reviews'
  | 'expense_bundles'
  | 'expense_bundle_reviews'
  | 'expense_fx_commands'
  | 'expense_fx_reviews'
  | 'expense_fx_deletions'
  | 'expense_fx_delete_reviews'
  | 'planning_governance'
  | 'expense_planning_commands'
  | 'expense_planning_deletions'
  | 'expense_planning_delete_reviews'
  | 'trip_lifecycle'
  | 'trip_people'
  | 'trip_metadata'
  | 'trip_sharing'
  | 'guest_copies'
  | 'removal_copies'
  | 'trip_planning_copies'
  | 'trip_fx_copies'
  | 'payment_commands'
  | 'settlement_batches'
  | 'payment_governance'
  | 'settlement_governance';
type Domains = Record<OriginalCommandDomain, OriginalCommandEntry[]>;
const emptyDomains = (): Domains => ({
  booking_creation: [],
  transport_route: [],
  transport_document: [],
  transport_conversion: [],
  stay_management: [],
  booking_units: [],
  booking_unit_reviews: [],
  booking_lifecycle: [],
  plan_governance: [],
  file_selection: [],
  expense_commands: [],
  expense_reviews: [],
  receipt_commands: [],
  receipt_reviews: [],
  expense_bundles: [],
  expense_bundle_reviews: [],
  expense_fx_commands: [],
  expense_fx_reviews: [],
  expense_fx_deletions: [],
  expense_fx_delete_reviews: [],
  planning_governance: [],
  expense_planning_commands: [],
  expense_planning_deletions: [],
  expense_planning_delete_reviews: [],
  trip_lifecycle: [],
  trip_people: [],
  guest_copies: [],
  trip_metadata: [],
  trip_sharing: [],
  removal_copies: [],
  trip_planning_copies: [],
  trip_fx_copies: [],
  payment_commands: [],
  settlement_batches: [],
  payment_governance: [],
  settlement_governance: [],
});
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
function pendingProof(
  proof: unknown,
  lifecycle: boolean,
  expense: boolean,
  receipt: boolean | 'bundle' | 'fx' | 'fx-delete',
  copy:
    | boolean
    | 'planning'
    | 'counts'
    | 'planning-governance'
    | 'planning-delete'
    | 'planning-delete-review'
    | 'removal'
    | 'trip-lifecycle'
    | 'trip-people'
    | 'trip-metadata'
    | 'trip-sharing'
    | 'guest-copy' = false
) {
  if (proof === null) return true;
  if (copy === 'trip-sharing')
    return (
      object(proof) &&
      Object.keys(proof).join(',') === 'format' &&
      ['family.trip-sharing-attempt.v1', 'family.trip-sharing-cancellation-pending.v1'].includes(String(proof.format))
    );
  if (copy === 'trip-metadata')
    return (
      object(proof) &&
      Object.keys(proof).join(',') === 'format' &&
      ['family.trip-metadata-attempt.v1', 'family.trip-metadata-cancellation-pending.v1'].includes(String(proof.format))
    );
  if (copy === 'guest-copy')
    return (
      object(proof) &&
      Object.keys(proof).join(',') === 'format' &&
      ['family.trip-planning-copy-attempt.v3', 'family.trip-planning-copy-cancellation-pending.v3'].includes(
        String(proof.format)
      )
    );
  if (copy === 'trip-people')
    return (
      object(proof) &&
      Object.keys(proof).join(',') === 'format' &&
      ['family.trip-people-attempt.v1', 'family.trip-people-cancellation-pending.v1'].includes(String(proof.format))
    );
  if (copy === 'trip-lifecycle')
    return (
      object(proof) &&
      Object.keys(proof).join(',') === 'format' &&
      ['family.trip-lifecycle-attempt.v1', 'family.trip-lifecycle-cancellation-pending.v1'].includes(
        String(proof.format)
      )
    );
  if (copy === 'removal')
    return (
      object(proof) &&
      Object.keys(proof).join(',') === 'format' &&
      ['family.trip-planning-copy-attempt.v2', 'family.trip-planning-copy-cancellation-pending.v2'].includes(
        String(proof.format)
      )
    );
  if (copy === 'planning-delete' || copy === 'planning-delete-review')
    return (
      object(proof) &&
      Object.keys(proof).join(',') === 'format' &&
      ['family.expense-planning-delete-attempt.v2', 'family.expense-planning-delete-cancellation-pending.v2'].includes(
        String(proof.format)
      )
    );
  if (copy === 'planning-governance')
    return (
      object(proof) &&
      Object.keys(proof).join(',') === 'format' &&
      ['family.planning-governance-attempt.v1', 'family.planning-governance-cancellation-pending.v1'].includes(
        String(proof.format)
      )
    );
  if (copy === 'counts')
    return (
      object(proof) &&
      Object.keys(proof).join(',') === 'format' &&
      ['family.expense-planning-attempt.v1', 'family.expense-planning-cancellation-pending.v1'].includes(
        String(proof.format)
      )
    );
  if (copy === 'planning')
    return (
      object(proof) &&
      Object.keys(proof).join(',') === 'format' &&
      ['family.trip-planning-copy-attempt.v1', 'family.trip-planning-copy-cancellation-pending.v1'].includes(
        String(proof.format)
      )
    );
  if (copy)
    return (
      object(proof) && Object.keys(proof).join(',') === 'format' && proof.format === 'family.trip-fx-copy-attempt.v1'
    );
  return (
    object(proof) &&
    Object.keys(proof).sort().join(',') === 'format,previous_outcome' &&
    object(proof.previous_outcome) &&
    ((lifecycle && proof.format === 'family.booking-lifecycle-cancellation.v1') ||
      (expense &&
        proof.format ===
          (receipt === 'fx'
            ? 'family.expense-fx-cancellation.v1'
            : receipt === 'fx-delete'
              ? 'family.expense-fx-delete-cancellation.v1'
              : receipt === 'bundle'
                ? 'family.expense-bundle-cancellation.v1'
                : receipt
                  ? 'family.receipt-cancellation.v1'
                  : 'family.expense-cancellation.v1')))
  );
}
function validEntries(
  value: unknown,
  lifecycle = false,
  expense = false,
  review = false,
  receipt: boolean | 'bundle' | 'fx' | 'fx-delete' = false,
  copy:
    | boolean
    | 'planning'
    | 'counts'
    | 'planning-governance'
    | 'planning-delete'
    | 'planning-delete-review'
    | 'removal'
    | 'trip-lifecycle'
    | 'trip-people'
    | 'trip-metadata'
    | 'trip-sharing'
    | 'guest-copy' = false,
  payment: false | 'direct' | 'governance' = false
): value is OriginalCommandEntry[] {
  return (
    Array.isArray(value) &&
    value.length <= ORIGINAL_COMMAND_ARCHIVE_MAX_ROWS &&
    Object.keys(value).length === value.length &&
    value.every(
      (e: unknown) =>
        object(e) &&
        Object.keys(e).sort().join(',') === 'id,proof,row,row_sha256,state' &&
        typeof e.id === 'string' &&
        typeof e.row_sha256 === 'string' &&
        /^[a-f0-9]{64}$/.test(e.row_sha256) &&
        object(e.row) &&
        e.row.id === e.id &&
        (copy === 'planning-delete'
          ? ['pending', 'committed', 'cancelled', 'proposed']
          : copy === 'planning-delete-review'
            ? ['pending', 'committed', 'cancelled']
            : copy === 'planning-governance'
              ? ['pending', 'committed', 'cancelled', 'proposed', 'superseded']
              : payment
                ? payment === 'governance'
                  ? ['pending', 'committed', 'cancelled', 'proposed', 'superseded']
                  : ['pending', 'committed', 'cancelled']
                : review
                  ? ['pending', 'committed', 'cancelled', 'superseded']
                  : expense
                    ? ['pending', 'committed', 'cancelled', 'proposed', 'rejected']
                    : ['pending', 'committed', 'cancelled']
        ).includes(String(e.state)) &&
        (e.state === 'pending'
          ? review || payment
            ? e.proof === null
            : pendingProof(e.proof, lifecycle, expense, receipt, copy)
          : object(e.proof))
    )
  );
}
const archiveFields = new Map<string, readonly OriginalCommandDomain[]>([
  ['family.original-command-archive.v2', ['booking_creation', 'transport_route']],
  ['family.original-command-archive.v3', ['booking_creation', 'transport_route', 'transport_document']],
  [
    'family.original-command-archive.v4',
    ['booking_creation', 'transport_route', 'transport_document', 'transport_conversion'],
  ],
  [
    'family.original-command-archive.v5',
    ['booking_creation', 'transport_route', 'transport_document', 'transport_conversion', 'stay_management'],
  ],
  [
    'family.original-command-archive.v6',
    [
      'booking_creation',
      'transport_route',
      'transport_document',
      'transport_conversion',
      'stay_management',
      'booking_units',
    ],
  ],
  [
    'family.original-command-archive.v7',
    [
      'booking_creation',
      'transport_route',
      'transport_document',
      'transport_conversion',
      'stay_management',
      'booking_units',
      'booking_unit_reviews',
    ],
  ],
]);
const bookingArchiveFields: readonly OriginalCommandDomain[] = [
  'booking_creation',
  'transport_route',
  'transport_document',
  'transport_conversion',
  'stay_management',
  'booking_units',
  'booking_unit_reviews',
];
archiveFields.set('family.original-command-archive.v8', bookingArchiveFields);
archiveFields.set('family.original-command-archive.v9', bookingArchiveFields);
archiveFields.set('family.original-command-archive.v10', [...bookingArchiveFields, 'booking_lifecycle']);
archiveFields.set('family.original-command-archive.v11', [
  ...bookingArchiveFields,
  'booking_lifecycle',
  'plan_governance',
]);
archiveFields.set('family.original-command-archive.v12', [
  ...bookingArchiveFields,
  'booking_lifecycle',
  'plan_governance',
  'file_selection',
]);
const expenseArchiveFields: readonly OriginalCommandDomain[] = [
  ...bookingArchiveFields,
  'booking_lifecycle',
  'plan_governance',
  'file_selection',
  'expense_commands',
];
archiveFields.set('family.original-command-archive.v13', expenseArchiveFields);
archiveFields.set('family.original-command-archive.v14', [...expenseArchiveFields, 'expense_reviews']);
archiveFields.set('family.original-command-archive.v15', [
  ...expenseArchiveFields,
  'expense_reviews',
  'receipt_commands',
  'receipt_reviews',
]);
archiveFields.set('family.original-command-archive.v16', [
  ...archiveFields.get('family.original-command-archive.v15')!,
  'expense_bundles',
  'expense_bundle_reviews',
]);
const fxDomains = [
  'expense_fx_commands',
  'expense_fx_reviews',
  'expense_fx_deletions',
  'expense_fx_delete_reviews',
] as const;
archiveFields.set('family.original-command-archive.v17', [
  ...archiveFields.get('family.original-command-archive.v16')!,
  ...fxDomains,
]);
archiveFields.set('family.original-command-archive.v18', [
  ...archiveFields.get('family.original-command-archive.v17')!,
  'trip_fx_copies',
]);
export const paymentArchiveDomains = [
  'payment_commands',
  'settlement_batches',
  'payment_governance',
  'settlement_governance',
] as const;
archiveFields.set('family.original-command-archive.v19', [
  ...archiveFields.get('family.original-command-archive.v18')!,
  ...paymentArchiveDomains,
]);
archiveFields.set('family.original-command-archive.v20', [
  ...archiveFields.get('family.original-command-archive.v19')!,
  'trip_planning_copies',
]);
archiveFields.set('family.original-command-archive.v21', [
  ...archiveFields.get('family.original-command-archive.v20')!,
  'expense_planning_commands',
]);
archiveFields.set('family.original-command-archive.v22', [
  ...archiveFields.get('family.original-command-archive.v21')!,
  'planning_governance',
]);
export const expensePlanningDeleteArchiveDomains = [
  'expense_planning_deletions',
  'expense_planning_delete_reviews',
] as const;
archiveFields.set('family.original-command-archive.v23', [
  ...archiveFields.get('family.original-command-archive.v22')!,
  ...expensePlanningDeleteArchiveDomains,
]);
function requiredArchiveFields(format: string) {
  const fields = archiveFields.get(format);
  if (!fields) throw new Error('Original command archive predecessor is unavailable.');
  return fields;
}
archiveFields.set('family.original-command-archive.v24', [
  ...requiredArchiveFields('family.original-command-archive.v23'),
  'removal_copies',
]);
archiveFields.set('family.original-command-archive.v25', [
  ...requiredArchiveFields('family.original-command-archive.v24'),
  'trip_lifecycle',
]);
archiveFields.set('family.original-command-archive.v26', [
  ...requiredArchiveFields('family.original-command-archive.v25'),
  'trip_people',
]);
archiveFields.set('family.original-command-archive.v27', [
  ...requiredArchiveFields('family.original-command-archive.v26'),
  'guest_copies',
]);
archiveFields.set('family.original-command-archive.v28', [
  ...requiredArchiveFields('family.original-command-archive.v27'),
  'trip_metadata',
]);
archiveFields.set('family.original-command-archive.v29', [
  ...requiredArchiveFields('family.original-command-archive.v28'),
]);
archiveFields.set('family.original-command-archive.v30', [
  ...requiredArchiveFields('family.original-command-archive.v29'),
  'trip_sharing',
]);
function withoutPayments<T extends Partial<Domains>>(domains: T) {
  const {
    trip_lifecycle: _tripLifecycle,
    trip_people: _tripPeople,
    trip_metadata: _tripMetadata,
    guest_copies: _guestCopies,
    removal_copies: _removalCopies,
    expense_planning_deletions: _planningDeletes,
    expense_planning_delete_reviews: _planningDeleteReviews,
    planning_governance: _planningGovernance,
    expense_planning_commands: _planningCommands,
    trip_planning_copies: _planningCopies,
    payment_commands: _payments,
    settlement_batches: _batches,
    payment_governance: _paymentGovernance,
    settlement_governance: _settlementGovernance,
    ...older
  } = domains;
  return older;
}
function withoutCopies<T extends Partial<Domains>>(domains: T) {
  const { trip_fx_copies: _copies, ...older } = domains;
  return withoutPayments(older);
}
function withoutFx<T extends Partial<Domains>>(domains: T) {
  const {
    trip_fx_copies: _copies,
    expense_fx_commands: _commands,
    expense_fx_reviews: _reviews,
    expense_fx_deletions: _deletions,
    expense_fx_delete_reviews: _deleteReviews,
    ...legacy
  } = domains;
  return withoutPayments(legacy);
}
function receiptDomains(domains: Domains) {
  const { expense_bundles: _bundles, expense_bundle_reviews: _bundleReviews, ...legacy } = domains;
  return withoutFx(legacy);
}
function expenseReviewDomains(domains: Domains) {
  const {
    expense_bundles: _bundles,
    expense_bundle_reviews: _bundleReviews,
    receipt_commands: _receipts,
    receipt_reviews: _receiptReviews,
    ...legacy
  } = domains;
  return withoutFx(legacy);
}
function expenseDomains(domains: Domains) {
  const {
    expense_bundles: _bundles,
    expense_bundle_reviews: _bundleReviews,
    receipt_commands: _receipts,
    receipt_reviews: _receiptReviews,
    expense_reviews: _reviews,
    ...legacy
  } = domains;
  return withoutFx(legacy);
}
function fileDomains(domains: Domains) {
  const {
    expense_bundles: _bundles,
    expense_bundle_reviews: _bundleReviews,
    receipt_commands: _receipts,
    receipt_reviews: _receiptReviews,
    expense_reviews: _reviews,
    expense_commands: _expenses,
    ...legacy
  } = domains;
  return withoutFx(legacy);
}
function governanceDomains(domains: Domains) {
  const {
    expense_bundles: _bundles,
    expense_bundle_reviews: _bundleReviews,
    receipt_commands: _receipts,
    receipt_reviews: _receiptReviews,
    expense_reviews: _reviews,
    file_selection: _files,
    expense_commands: _expenses,
    ...legacy
  } = domains;
  return withoutFx(legacy);
}
function lifecycleDomains(domains: Domains) {
  const {
    expense_bundles: _bundles,
    expense_bundle_reviews: _bundleReviews,
    receipt_commands: _receipts,
    receipt_reviews: _receiptReviews,
    plan_governance: _governance,
    file_selection: _files,
    expense_commands: _expenses,
    expense_reviews: _reviews,
    ...legacy
  } = domains;
  return withoutFx(legacy);
}
function legacyDomains(domains: Domains) {
  const {
    expense_bundles: _bundles,
    expense_bundle_reviews: _bundleReviews,
    receipt_commands: _receipts,
    receipt_reviews: _receiptReviews,
    booking_lifecycle: _lifecycle,
    plan_governance: _governance,
    file_selection: _files,
    expense_commands: _expenses,
    expense_reviews: _reviews,
    ...legacy
  } = domains;
  return withoutFx(legacy);
}
function archiveDomains(a: Record<string, unknown>): Domains | null {
  if (a.format === 'family.booking-creation-archive.v1') {
    return Object.keys(a).sort().join(',') === 'entries,format' && validEntries(a.entries)
      ? { ...emptyDomains(), booking_creation: a.entries }
      : null;
  }
  const fields = archiveFields.get(typeof a.format === 'string' ? a.format : '');
  if (
    !fields ||
    Object.keys(a).sort().join(',') !== ['format', ...fields].sort().join(',') ||
    !fields.every((key) =>
      validEntries(
        a[key],
        [
          'family.original-command-archive.v10',
          'family.original-command-archive.v11',
          'family.original-command-archive.v12',
          'family.original-command-archive.v13',
          'family.original-command-archive.v14',
          'family.original-command-archive.v15',
          'family.original-command-archive.v16',
          'family.original-command-archive.v17',
          'family.original-command-archive.v18',
          'family.original-command-archive.v19',
          'family.original-command-archive.v20',
          'family.original-command-archive.v21',
          'family.original-command-archive.v22',
          'family.original-command-archive.v23',
          'family.original-command-archive.v24',
          'family.original-command-archive.v25',
          'family.original-command-archive.v26',
          'family.original-command-archive.v27',
          'family.original-command-archive.v28',
          'family.original-command-archive.v29',
          'family.original-command-archive.v30',
        ].includes(String(a.format)) && key === 'booking_lifecycle',
        [
          'expense_commands',
          'receipt_commands',
          'expense_bundles',
          'expense_fx_commands',
          'expense_fx_deletions',
        ].includes(key),
        [
          'expense_reviews',
          'receipt_reviews',
          'expense_bundle_reviews',
          'expense_fx_reviews',
          'expense_fx_delete_reviews',
        ].includes(key),
        key === 'expense_fx_commands'
          ? 'fx'
          : key === 'expense_fx_deletions'
            ? 'fx-delete'
            : key === 'expense_bundles'
              ? 'bundle'
              : key === 'receipt_commands',
        key === 'trip_sharing'
          ? 'trip-sharing'
          : key === 'trip_metadata'
            ? 'trip-metadata'
            : key === 'guest_copies'
              ? 'guest-copy'
              : key === 'trip_people'
                ? 'trip-people'
                : key === 'trip_lifecycle'
                  ? 'trip-lifecycle'
                  : key === 'removal_copies'
                    ? 'removal'
                    : key === 'expense_planning_deletions'
                      ? 'planning-delete'
                      : key === 'expense_planning_delete_reviews'
                        ? 'planning-delete-review'
                        : key === 'planning_governance'
                          ? 'planning-governance'
                          : key === 'expense_planning_commands'
                            ? 'counts'
                            : key === 'trip_planning_copies'
                              ? 'planning'
                              : key === 'trip_fx_copies',
        paymentArchiveDomains.includes(key as (typeof paymentArchiveDomains)[number])
          ? key === 'payment_governance' || key === 'settlement_governance'
            ? 'governance'
            : 'direct'
          : false
      )
    )
  )
    return null;
  if (
    !['family.original-command-archive.v29', 'family.original-command-archive.v30'].includes(String(a.format)) &&
    Array.isArray(a.trip_metadata) &&
    a.trip_metadata.some(
      (e) =>
        object(e) && object(e.row) && object(e.row.body) && e.row.body.format === 'family.trip-metadata-original.v2'
    )
  )
    return null;
  const result = emptyDomains();
  for (const key of fields) result[key] = a[key] as OriginalCommandEntry[];
  return result;
}
/** Each protocol additionally verifies its own body, terminal proof and lossless row hash. */
export function originalCommandDomains(meta: unknown): Domains | null {
  if (meta === undefined) return emptyDomains();
  if (!metadataHeader(meta)) return null;
  const a = meta.familyBookingCreationArchive;
  if (!object(a)) return null;
  const result = archiveDomains(a);
  if (!result) return null;
  const rows = Object.values(result).flat();
  if (rows.length > ORIGINAL_COMMAND_ARCHIVE_MAX_ROWS || new Set(rows.map((e) => e.id)).size !== rows.length)
    return null;
  try {
    if (new TextEncoder().encode(JSON.stringify(meta)).length > ORIGINAL_COMMAND_ARCHIVE_MAX_BYTES) return null;
  } catch {
    return null;
  }
  return result;
}
export function originalCommandPending(meta: unknown): boolean {
  const domains = originalCommandDomains(meta);
  return domains === null || Object.values(domains).some((entries) => entries.some((e) => e.state === 'pending'));
}
export function originalCommandBlocks(meta: unknown, operation: string): boolean {
  const domains = originalCommandDomains(meta);
  return (
    domains === null ||
    Object.values(domains).some((entries) => entries.some((e) => e.state === 'pending' || e.id === operation))
  );
}
export function originalCommandCount(meta: unknown, rows: readonly QueuedMutation[] = []): number {
  const domains = originalCommandDomains(meta);
  return domains === null
    ? 1
    : Object.values(domains)
        .flat()
        .filter((e) => !rows.some((r) => r.id === e.id)).length;
}
function priorArchiveFormat(meta: unknown) {
  return object(meta) && object(meta.familyBookingCreationArchive)
    ? meta.familyBookingCreationArchive.format
    : undefined;
}
function ordinaryArchiveRequired(domains: Domains, prior: unknown) {
  return (
    prior === 'family.original-command-archive.v8' ||
    [...domains.booking_units, ...domains.booking_unit_reviews].some((e) => (e.row.schemaVersion ?? 0) >= 9)
  );
}
function legacyArchive(
  domains: Domains,
  prior: unknown,
  domain: OriginalCommandDomain,
  entries: OriginalCommandEntry[]
) {
  return domain === 'booking_unit_reviews' ||
    domains.booking_unit_reviews.length > 0 ||
    prior === 'family.original-command-archive.v7'
    ? { format: 'family.original-command-archive.v7', ...legacyDomains(domains) }
    : domain === 'booking_units' || domains.booking_units.length > 0 || prior === 'family.original-command-archive.v6'
      ? {
          format: 'family.original-command-archive.v6',
          booking_creation: domains.booking_creation,
          transport_route: domains.transport_route,
          transport_document: domains.transport_document,
          transport_conversion: domains.transport_conversion,
          stay_management: domains.stay_management,
          booking_units: domains.booking_units,
        }
      : domain === 'stay_management' ||
          domains.stay_management.length > 0 ||
          prior === 'family.original-command-archive.v5'
        ? {
            format: 'family.original-command-archive.v5',
            booking_creation: domains.booking_creation,
            transport_route: domains.transport_route,
            transport_document: domains.transport_document,
            transport_conversion: domains.transport_conversion,
            stay_management: domains.stay_management,
          }
        : domain === 'transport_conversion' ||
            prior === 'family.original-command-archive.v4' ||
            domains.transport_conversion.length > 0
          ? {
              format: 'family.original-command-archive.v4',
              booking_creation: domains.booking_creation,
              transport_route: domains.transport_route,
              transport_document: domains.transport_document,
              transport_conversion: domains.transport_conversion,
            }
          : domain === 'transport_document' ||
              prior === 'family.original-command-archive.v3' ||
              domains.transport_document.length > 0
            ? {
                format: 'family.original-command-archive.v3',
                booking_creation: domains.booking_creation,
                transport_route: domains.transport_route,
                transport_document: domains.transport_document,
              }
            : domain === 'booking_creation' && domains.transport_route.length === 0
              ? { format: 'family.booking-creation-archive.v1', entries }
              : {
                  format: 'family.original-command-archive.v2',
                  booking_creation: domains.booking_creation,
                  transport_route: domains.transport_route,
                };
}
function expenseReviewArchiveRequired(domain: OriginalCommandDomain, prior: unknown, domains: Domains) {
  return (
    domain === 'expense_reviews' ||
    prior === 'family.original-command-archive.v14' ||
    domains.expense_reviews.length > 0
  );
}
function receiptArchiveRequired(domain: OriginalCommandDomain, prior: unknown, domains: Domains) {
  return (
    ['receipt_commands', 'receipt_reviews'].includes(domain) ||
    prior === 'family.original-command-archive.v15' ||
    domains.receipt_commands.length > 0 ||
    domains.receipt_reviews.length > 0
  );
}
function tripLifecycleArchiveRequired(domain: OriginalCommandDomain, prior: unknown, domains: Domains) {
  return (
    domain === 'trip_lifecycle' || prior === 'family.original-command-archive.v25' || domains.trip_lifecycle.length > 0
  );
}
/** Merge one domain without normalizing or rewriting another protocol's original. */
export function originalCommandMetadata(
  meta: unknown,
  domain: OriginalCommandDomain,
  entries: OriginalCommandEntry[]
): SyncMeta {
  const domains = originalCommandDomains(meta);
  if (!domains) throw new Error('Original command preservation journal is unsupported. Nothing was removed.');
  domains[domain] = entries;
  const prior = priorArchiveFormat(meta);
  if (domain === 'trip_sharing' || prior === 'family.original-command-archive.v30' || domains.trip_sharing.length > 0)
    return checkedOriginalCommandMetadata({ format: 'family.original-command-archive.v30', ...domains });
  const conversion =
    prior === 'family.original-command-archive.v9' ||
    [...domains.booking_units, ...domains.booking_unit_reviews].some((e) => (e.row.schemaVersion ?? 0) >= 17);
  const lifecycle =
    domain === 'booking_lifecycle' ||
    prior === 'family.original-command-archive.v10' ||
    domains.booking_lifecycle.length > 0;
  const governance =
    domain === 'plan_governance' ||
    prior === 'family.original-command-archive.v11' ||
    domains.plan_governance.length > 0;
  const files =
    domain === 'file_selection' || prior === 'family.original-command-archive.v12' || domains.file_selection.length > 0;
  const expenses =
    domain === 'expense_commands' ||
    prior === 'family.original-command-archive.v13' ||
    domains.expense_commands.length > 0;
  const reviews = expenseReviewArchiveRequired(domain, prior, domains);
  const receipts = receiptArchiveRequired(domain, prior, domains);
  const bundles =
    ['expense_bundles', 'expense_bundle_reviews'].includes(domain) ||
    prior === 'family.original-command-archive.v16' ||
    domains.expense_bundles.length > 0 ||
    domains.expense_bundle_reviews.length > 0;
  const fx =
    fxDomains.includes(domain as (typeof fxDomains)[number]) ||
    prior === 'family.original-command-archive.v17' ||
    fxDomains.some((d) => domains[d].length > 0);
  const copies =
    domain === 'trip_fx_copies' || prior === 'family.original-command-archive.v18' || domains.trip_fx_copies.length > 0;
  const payments =
    paymentArchiveDomains.includes(domain as (typeof paymentArchiveDomains)[number]) ||
    prior === 'family.original-command-archive.v19' ||
    paymentArchiveDomains.some((d) => domains[d].length > 0);
  const planningCopies =
    domain === 'trip_planning_copies' ||
    prior === 'family.original-command-archive.v20' ||
    domains.trip_planning_copies.length > 0;
  const planningCommands =
    domain === 'expense_planning_commands' ||
    prior === 'family.original-command-archive.v21' ||
    domains.expense_planning_commands.length > 0;
  const planningGovernance =
    domain === 'planning_governance' ||
    prior === 'family.original-command-archive.v22' ||
    domains.planning_governance.length > 0;
  const planningDeletes =
    expensePlanningDeleteArchiveDomains.includes(domain as (typeof expensePlanningDeleteArchiveDomains)[number]) ||
    prior === 'family.original-command-archive.v23' ||
    expensePlanningDeleteArchiveDomains.some((d) => domains[d].length > 0);
  const removalCopies =
    domain === 'removal_copies' || prior === 'family.original-command-archive.v24' || domains.removal_copies.length > 0;
  const tripLifecycle = tripLifecycleArchiveRequired(domain, prior, domains);
  const tripPeople =
    domain === 'trip_people' || prior === 'family.original-command-archive.v26' || domains.trip_people.length > 0;
  const guestCopies =
    domain === 'guest_copies' || prior === 'family.original-command-archive.v27' || domains.guest_copies.length > 0;
  const coverV2 =
    prior === 'family.original-command-archive.v29' ||
    domains.trip_metadata.some((e) => object(e.row.body) && e.row.body.format === 'family.trip-metadata-original.v2');
  const metadata =
    domain === 'trip_metadata' ||
    prior === 'family.original-command-archive.v28' ||
    coverV2 ||
    domains.trip_metadata.length > 0;
  const { trip_metadata: _tripMetadata, ...preMetadata } = domains;
  const { guest_copies: _guestCopies, ...preGuests } = preMetadata;
  const { trip_people: _tripPeople, ...prePeople } = preGuests;
  const { trip_lifecycle: _tripLifecycle, ...preTripLifecycle } = prePeople;
  const { removal_copies: _removalCopies, ...preRemovalCopies } = preTripLifecycle;
  const {
    expense_planning_deletions: _deletions,
    expense_planning_delete_reviews: _deleteReviews,
    ...preDeletes
  } = preRemovalCopies;
  const { planning_governance: _planningGovernance, ...preGovernance } = preDeletes;
  const { expense_planning_commands: _planningCommands, ...preCounts } = preGovernance;
  const { trip_planning_copies: _planningCopies, ...prePlanning } = preCounts;
  const archive = metadata
    ? { format: coverV2 ? 'family.original-command-archive.v29' : 'family.original-command-archive.v28', ...domains }
    : guestCopies
      ? { format: 'family.original-command-archive.v27', ...preMetadata }
      : tripPeople
        ? { format: 'family.original-command-archive.v26', ...preGuests }
        : tripLifecycle
          ? { format: 'family.original-command-archive.v25', ...prePeople }
          : removalCopies
            ? { format: 'family.original-command-archive.v24', ...preTripLifecycle }
            : planningDeletes
              ? { format: 'family.original-command-archive.v23', ...preRemovalCopies }
              : planningGovernance
                ? { format: 'family.original-command-archive.v22', ...preDeletes }
                : planningCommands
                  ? { format: 'family.original-command-archive.v21', ...preGovernance }
                  : planningCopies
                    ? { format: 'family.original-command-archive.v20', ...preCounts }
                    : payments
                      ? { format: 'family.original-command-archive.v19', ...prePlanning }
                      : copies
                        ? { format: 'family.original-command-archive.v18', ...withoutPayments(domains) }
                        : fx
                          ? { format: 'family.original-command-archive.v17', ...withoutCopies(domains) }
                          : bundles
                            ? { format: 'family.original-command-archive.v16', ...withoutFx(domains) }
                            : receipts
                              ? { format: 'family.original-command-archive.v15', ...receiptDomains(domains) }
                              : reviews
                                ? { format: 'family.original-command-archive.v14', ...expenseReviewDomains(domains) }
                                : expenses
                                  ? { format: 'family.original-command-archive.v13', ...expenseDomains(domains) }
                                  : files
                                    ? { format: 'family.original-command-archive.v12', ...fileDomains(domains) }
                                    : governance
                                      ? { format: 'family.original-command-archive.v11', ...governanceDomains(domains) }
                                      : lifecycle
                                        ? {
                                            format: 'family.original-command-archive.v10',
                                            ...lifecycleDomains(domains),
                                          }
                                        : conversion
                                          ? { format: 'family.original-command-archive.v9', ...legacyDomains(domains) }
                                          : ordinaryArchiveRequired(domains, prior)
                                            ? {
                                                format: 'family.original-command-archive.v8',
                                                ...legacyDomains(domains),
                                              }
                                            : legacyArchive(domains, prior, domain, entries);
  const { trip_sharing: _tripSharing, ...olderArchive } = archive as Record<string, unknown>;
  return checkedOriginalCommandMetadata(olderArchive);
}
function checkedOriginalCommandMetadata(archive: unknown): SyncMeta {
  const result: SyncMeta = {
    tripId: ORIGINAL_COMMAND_ARCHIVE_KEY,
    status: 'idle',
    lastSyncedAt: null,
    tilesBbox: null,
    filesCachedCount: 0,
    familyBookingCreationArchive: archive,
  };
  if (!originalCommandDomains(result))
    throw new Error('Original command preservation journal exceeds its bound. Nothing was removed.');
  return result;
}

function metadataHeader(meta: unknown): meta is Record<string, unknown> {
  return !(
    !object(meta) ||
    Object.keys(meta).sort().join(',') !==
      'familyBookingCreationArchive,filesCachedCount,lastSyncedAt,status,tilesBbox,tripId' ||
    meta.tripId !== ORIGINAL_COMMAND_ARCHIVE_KEY ||
    meta.lastSyncedAt !== null ||
    meta.status !== 'idle' ||
    meta.tilesBbox !== null ||
    meta.filesCachedCount !== 0
  );
}
