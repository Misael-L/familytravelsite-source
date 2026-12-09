import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  parseExpenseCommand,
  parseExpenseContext,
  parseExpenseOutcome,
  parseExpenseReceipt,
  parseExactExpenseState,
} from '../src/lib/costs/expenseContract';
import { createExpenseCommandClient } from '../src/lib/costs/expenseCommandClient';

// The checked-in reference contains synthetic records only. The offline bridge
// substitutes a fresh PostgreSQL capture through this explicit input.
const path =
  process.env.FAMILY_EXPENSE_WIRE_FIXTURE ?? resolve(import.meta.dirname, 'expenseSqlFixture.json');
const fixture = JSON.parse(readFileSync(path, 'utf8'));
describe('actual closed PostgreSQL expense wire contract', () => {
  it('requires modeled synthetic schema255 provenance and all 87 predecessor SQL checks', () => {
    expect(fixture.format).toBe('family.expense-sdk-wire-fixture.v1');
    expect(fixture.synthetic_only).toBe(true);
    expect(fixture.database_schema).toBe(255);
    expect(fixture.predecessor_checks).toBe(87);
  });
  it('parses the original, acceptance and outcome after its actual expense deletion', () => {
    const c = parseExpenseCommand(fixture.records.original),
      r = parseExpenseReceipt(fixture.records.receipt),
      o = parseExpenseOutcome(fixture.records.outcome);
    expect(r.operation_id).toBe(c.operation_id);
    expect(o.acknowledgement).toEqual(r);
    expect(o.status).toBe('committed');
  });
  it('preserves normalized refund ticket items, exact effective shares and independent revision', () => {
    const c = parseExpenseContext(fixture.records.ticket_context),
      s = parseExactExpenseState(c.state);
    expect(s.split_mode).toBe('ticket');
    expect(s.total_minor).toBe('-3');
    expect(s.items).toHaveLength(1);
    expect(s.shares.reduce((n, r) => n + BigInt(r.effective_minor), 0n)).toBe(-3n);
    expect(s.expense_revision).toBe(c.observation.expense_revision);
    expect(s.allocation_version).toBe(2);
    expect(c.admission).toEqual({ dispatch: false, native_controls: false });
  });
  it('recovers through the shared client without a default transport or replay', async () => {
    const command = parseExpenseCommand(fixture.records.original),
      scope = fixture.records.outcome.current_scope;
    const client = createExpenseCommandClient(
      {
        context: async () => {
          throw Error('No refresh');
        },
        save: async () => {
          throw Error('No replay');
        },
        outcome: async () => fixture.records.outcome,
      },
      {
        source: () => 'https://fixture.invalid',
        scope: () => scope,
        assertCurrent: () => {},
        surface: 'native',
      }
    );
    const result = await client.outcome({
      format: 'family.expense-intent.v1',
      source_url: 'https://fixture.invalid',
      command,
    });
    expect(result.acknowledgement).toEqual(fixture.records.receipt);
  });
  it('keeps actual unknown-operation cancellation terminal without an invented receipt', () => {
    const outcome = parseExpenseOutcome(fixture.records.cancelled);
    expect(outcome.status).toBe('cancelled');
    expect(outcome.acknowledgement).toBe(null);
  });
});
