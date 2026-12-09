import { parseSettlementSnapshot, type SettlementSnapshot } from '@family/backend/lib/costs/settlementSnapshot';
import wire from '../../../family-backend/tests/settlementBatchesSqlFixture.json';
import { exactCostsReadModel } from '../../src/components/Budget/exactCostsReadModel';
import { FamilyIdentityRegistry } from '../../src/integrations/family/identity';
import type { ReceiptFile } from '../../src/integrations/family/receiptCurrentPublication';
import { prepareFamilyCosts } from '../../src/integrations/family/settlementPublication';
import { FamilyViews } from '../../src/integrations/family/views';
export type CostsReadSample = keyof typeof wire.cohorts;
/** Synthetic captured financial cohort with optional modeled receipt metadata, never remote file admission. */
export function costsReadFixture(
  sample: CostsReadSample = 'after_quick',
  options: { receipts?: boolean; raw?: SettlementSnapshot; files?: readonly ReceiptFile[] } = {},
  registry?: FamilyViews
) {
  const raw = structuredClone(options.raw ?? wire.cohorts[sample].snapshot) as SettlementSnapshot;
  const views = registry ?? new FamilyViews(new FamilyIdentityRegistry(raw.scope.family_id)),
    id = views.ids.register('trip', raw.scope.trip_id),
    files: ReceiptFile[] = [...(options.files ?? [])];
  if (options.receipts) {
    const file = 'f04e6000-0000-4000-8000-000000000001',
      native = views.ids.register('file', file);
    raw.expenses.receipts = [
      { expense_id: raw.expenses.entries[0].state.id, file_id: file, attached_at: '2026-01-01T00:00:00.000000Z' },
    ];
    raw.expenses.counts.receipts = 1;
    files.push({
      id: native,
      trip_id: id,
      filename: 'receipt.pdf',
      original_name: 'Dinner receipt.pdf',
      mime_type: 'application/pdf',
      file_size: 12,
      url: `/api/family/files/${native}/open`,
    });
  }
  const snapshot = parseSettlementSnapshot(raw),
    people = [
      ...new Set([
        snapshot.scope.person_id,
        ...snapshot.expenses.entries.flatMap((e) => [...e.state.shares, ...e.state.payers].map((p) => p.person_id)),
        ...snapshot.payments.flatMap((p) => [p.from_person_id, p.to_person_id]),
      ]),
    ],
    members = people.map((person, i) => ({
      id: views.ids.register('person', person),
      username: 'Traveler ' + (i + 1),
    })),
    publication = prepareFamilyCosts(snapshot, views, members),
    model = exactCostsReadModel(publication, views, files);
  return { snapshot, views, id, files, publication, model };
}
