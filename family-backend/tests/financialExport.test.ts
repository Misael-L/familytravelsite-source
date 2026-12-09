import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import fixture from './financialExportFixture.json';
import { parseFamilyFinancialExport, readFamilyExportDocument } from '../src/data/supabase/familyExport';
type Row = Record<string, unknown>;
const wire = process.env.FAMILY_FINANCIAL_EXPORT_FIXTURE
  ? JSON.parse(readFileSync(process.env.FAMILY_FINANCIAL_EXPORT_FIXTURE, 'utf8'))
  : fixture;
const snapshot = () => structuredClone(wire.snapshot) as unknown as Row;
const tables = (d: Row) => d.tables as Record<string, Row[]>;
const header = (d: Row) => {
  const row = tables(d).trip_expenses.find((r) => r.total_minor === '9007199254740993');
  if (!row) throw Error('Large exact fixture missing');
  return row;
};
describe('managed exact Family financial export reader', () => {
  it('reads the actual SQL artifact without floating point conversion or currency catalog lookup', () => {
    const result = parseFamilyFinancialExport(snapshot());
    expect(result.schemaVersion).toBe(2);
    expect(result.exactFinancial).toBe(true);
    expect(result.expenses.find((e) => e.total_minor === '9007199254740993')?.currency_minor_unit).toBe(2);
    expect(result.expenses.find((e) => e.total_minor === '-3')?.total_minor).toBe('-3');
    expect(result.expenses.find((e) => e.split_mode === 'ticket')?.items[0].person_ids).toHaveLength(2);
    expect(result.financialTables.expense_copy_origins_v1).toHaveLength(3);
    expect(result.snapshot).not.toHaveProperty('currencies');
    expect(Object.isFrozen(result.expenses[0].shares)).toBe(true);
  });
  it('round trips all retained fields and exact provenance as read-only data', () => {
    const doc = snapshot(),
      result = readFamilyExportDocument(JSON.stringify(doc));
    expect(result.exactFinancial).toBe(true);
    expect(result.snapshot).toEqual(doc);
    expect(result).not.toHaveProperty('submit');
    expect(result).not.toHaveProperty('replay');
  });
  it('keeps version1 readable but never certifies its numeric money as exact', () => {
    const result = readFamilyExportDocument(JSON.stringify(wire.legacy));
    expect(result.schemaVersion).toBe(1);
    expect(result.exactFinancial).toBe(false);
    expect(() => parseFamilyFinancialExport(wire.legacy)).toThrow();
  });
  it.each([
    'number-major',
    'number-minor',
    'different-major',
    'wrong-unit',
    'unsafe-revision',
    'invalid-rate',
  ])('rejects %s without coercion or repair', (kind) => {
    const doc = snapshot(),
      row = header(doc);
    if (kind === 'number-major') row.total_amount = 90071992547409.93;
    if (kind === 'number-minor') row.total_minor = 9007199254740992;
    if (kind === 'different-major') row.total_amount = '90071992547409.94';
    if (kind === 'wrong-unit') row.currency_minor_unit = 3;
    if (kind === 'unsafe-revision') row.expense_revision = Number(row.expense_revision);
    if (kind === 'invalid-rate') row.exchange_rate = 1;
    expect(() => parseFamilyFinancialExport(doc)).toThrow();
  });
  it.each([
    'missing-table',
    'count',
    'scope',
    'duplicate-header',
    'orphan-share',
    'orphan-item-person',
    'unit-mismatch',
    'bad-null-share',
  ])('rejects incomplete or mixed relational data: %s', (kind) => {
    const doc = snapshot(),
      t = tables(doc),
      counts = doc.row_counts as Record<string, number>;
    if (kind === 'missing-table') {
      delete t.trip_expense_items;
      delete counts.trip_expense_items;
    }
    if (kind === 'count') counts.trip_expenses++;
    if (kind === 'scope') t.trips[0].family_id = crypto.randomUUID();
    if (kind === 'duplicate-header') {
      t.trip_expenses.push(structuredClone(t.trip_expenses[0]));
      counts.trip_expenses++;
    }
    if (kind === 'orphan-share') t.trip_expense_shares[0].expense_id = crypto.randomUUID();
    if (kind === 'orphan-item-person') t.trip_expense_item_participants[0].person_id = crypto.randomUUID();
    if (kind === 'unit-mismatch') t.trip_expense_items[0].currency_minor_unit = 3;
    if (kind === 'bad-null-share') t.trip_expense_shares[0].amount_minor = '1';
    expect(() => parseFamilyFinancialExport(doc)).toThrow();
  });
  it.each([
    'foreign-owner',
    'session-binding',
    'bad-receipt',
    'parent-hash',
    'foreign-withdrawal',
    'copy-hash',
    'copy-target',
    'copy-owner',
  ])('rejects mismatched or unauthorized historical provenance: %s', (kind) => {
    const doc = snapshot(),
      t = tables(doc);
    if (kind === 'foreign-owner') t.expense_command_intents_v1[0].actor_user_id = crypto.randomUUID();
    if (kind === 'session-binding') t.expense_command_intents_v1[0].original_session_id = crypto.randomUUID();
    if (kind === 'bad-receipt') t.expense_command_intents_v1[0].acknowledgement = {};
    if (kind === 'parent-hash') t.expense_proposal_references_v1[0].command_sha256 = 'a'.repeat(64);
    if (kind === 'foreign-withdrawal')
      t.expense_command_resolutions_v1[0].withdrawn_session_id = crypto.randomUUID();
    if (kind === 'copy-hash') t.expense_copy_origins_v1[0].source_state_sha256 = 'bad';
    if (kind === 'copy-target') t.expense_copy_origins_v1[0].destination_expense_id = crypto.randomUUID();
    if (kind === 'copy-owner') t.expense_copy_operations_v1[0].actor_user_id = crypto.randomUUID();
    expect(() => parseFamilyFinancialExport(doc)).toThrow();
  });
  it('does not infer import admission from a structurally valid export or future schema', () => {
    const doc = snapshot();
    doc.schema_version = 3;
    expect(() => readFamilyExportDocument(JSON.stringify(doc))).toThrow();
    expect(() => readFamilyExportDocument('x'.repeat(8 * 1024 * 1024 + 1))).toThrow();
  });
});
