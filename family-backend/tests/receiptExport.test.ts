import { expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import wire from './receiptPortabilitySqlFixture.json';
import {
  parseFamilyFinancialExport,
  readFamilyExportDocument,
} from '../src/data/supabase/familyExport';
const source = process.env.FAMILY_RECEIPT_PORTABILITY_FIXTURE
  ? JSON.parse(readFileSync(process.env.FAMILY_RECEIPT_PORTABILITY_FIXTURE, 'utf8'))
  : wire;
type Row = Record<string, any>;
const snapshot = (): Row => structuredClone(source.snapshot);
const receipt = (d: Row) =>
  d.tables.expense_command_intents_v1.find(
    (r: Row) =>
      r.command.format === 'family.expense-receipt-command.v1' && r.status === 'committed',
  );
const review = (d: Row) =>
  d.tables.expense_command_intents_v1.find((r: Row) => r.kind === 'review');
const counts = (d: Row) => {
  for (const [k, v] of Object.entries(d.tables)) d.row_counts[k] = (v as unknown[]).length;
};
it('reads the actual schema263 wire with exact money, current receipts and independent private history', () => {
  const d = snapshot(),
    r = parseFamilyFinancialExport(d);
  expect(r.schemaVersion).toBe(3);
  expect(r.expenses.some((e) => e.total_minor === '9007199254740993')).toBe(true);
  expect(r.receiptEvidence?.associations).toHaveLength(1);
  expect(r.receiptEvidence?.proposalHolds).toHaveLength(1);
  expect(r.snapshot).toEqual(d);
  expect(Object.isFrozen(r.receiptEvidence?.associations[0])).toBe(true);
  expect(readFamilyExportDocument(JSON.stringify(d))).toEqual(r);
  expect(r).not.toHaveProperty('submit');
  expect(r).not.toHaveProperty('replay');
});
it.each([
  'missing-receipts',
  'missing-holds',
  'wrong-version',
  'wrong-format',
  'duplicate-receipt',
  'foreign-expense',
  'foreign-file',
  'foreign-trip',
  'missing-file',
  'duplicate-file',
  'signed-url',
  'timestamp',
  'rolled-date',
  'duplicate-operation',
  'resolution-role',
  'count',
  'missing-hold',
  'duplicate-hold',
  'foreign-hold',
  'resolved-hold',
  'private-author',
  'changed-scope',
  'author-ack',
  'withdrawal-ack',
  'review-target',
  'review-decision',
  'missing-review-resolution',
  'missing-parent-reference',
  'parent-hash',
  'downgrade',
])('rejects %s without repairing or dropping receipt evidence', (kind) => {
  const d = snapshot(),
    t = d.tables,
    a = receipt(d),
    r = review(d);
  if (kind === 'missing-receipts') delete t.trip_expense_receipts;
  if (kind === 'missing-holds') delete t.receipt_proposal_file_holds_v1;
  if (kind === 'wrong-version') d.schema_version = 4;
  if (kind === 'wrong-format') d.financial_format = 'family.financial-export.v1';
  if (kind === 'duplicate-receipt') t.trip_expense_receipts.push({ ...t.trip_expense_receipts[0] });
  if (kind === 'foreign-expense') t.trip_expense_receipts[0].expense_id = crypto.randomUUID();
  if (kind === 'foreign-file') t.trip_expense_receipts[0].file_id = crypto.randomUUID();
  if (kind === 'foreign-trip') t.trip_expense_receipts[0].trip_id = crypto.randomUUID();
  if (kind === 'missing-file') d.file_inventory = [];
  if (kind === 'duplicate-file') d.file_inventory.push({ ...d.file_inventory[0] });
  if (kind === 'signed-url') d.file_inventory[0].signed_url = 'https://private.invalid/secret';
  if (kind === 'rolled-date') t.trip_expense_receipts[0].attached_at = '2026-02-31T00:00:00+00:00';
  if (kind === 'duplicate-operation') t.expense_command_intents_v1.push({...a,id:crypto.randomUUID()});
  if (kind === 'resolution-role') t.expense_command_resolutions_v1.find((x:Row)=>x.decision==='withdrawn').decision='approved';
  if (kind === 'timestamp') t.trip_expense_receipts[0].attached_at = 'not-a-date';
  if (kind === 'count') d.row_counts.trip_expense_receipts = 2;
  if (kind === 'missing-hold') t.receipt_proposal_file_holds_v1 = [];
  if (kind === 'duplicate-hold')
    t.receipt_proposal_file_holds_v1.push({ ...t.receipt_proposal_file_holds_v1[0] });
  if (kind === 'foreign-hold')
    t.receipt_proposal_file_holds_v1[0].proposal_id = crypto.randomUUID();
  if (kind === 'resolved-hold')
    t.receipt_proposal_file_holds_v1[0].proposal_id = t.expense_command_resolutions_v1.find(
      (x: Row) => x.decision === 'withdrawn',
    ).proposal_id;
  if (kind === 'private-author') a.actor_user_id = crypto.randomUUID();
  if (kind === 'changed-scope') a.command.scope.person_id = crypto.randomUUID();
  if (kind === 'author-ack') a.acknowledgement.file_id = crypto.randomUUID();
  if (kind === 'withdrawal-ack')
    t.expense_command_resolutions_v1.find(
      (x: Row) => x.decision === 'withdrawn',
    ).acknowledgement.action = 'detach';
  if (kind === 'review-target') r.acknowledgement.result.expense_id = crypto.randomUUID();
  if (kind === 'review-decision') r.acknowledgement.decision = 'approved';
  if (kind === 'missing-review-resolution')
    t.expense_command_resolutions_v1 = t.expense_command_resolutions_v1.filter(
      (x: Row) => x.review_intent_id !== r.id,
    );
  if (kind === 'missing-parent-reference') t.expense_proposal_references_v1 = [];
  if (kind === 'parent-hash') t.expense_proposal_references_v1[0].command_sha256 = '0'.repeat(64);
  if (kind === 'downgrade') {
    d.schema_version = 2;
    d.financial_format = 'family.financial-export.v1';
  }
  if (kind !== 'count') counts(d);
  expect(() => parseFamilyFinancialExport(d)).toThrow();
});
