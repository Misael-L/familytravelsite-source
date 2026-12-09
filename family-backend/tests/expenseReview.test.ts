import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  parseExpenseProposal,
  parseExpenseProposalList,
  parseExpenseReview,
  parseExpenseReviewReceipt,
  parseExpenseReviewOutcome,
} from '../src/lib/costs/expenseReview';
const fixture = JSON.parse(
  readFileSync(
    process.env.FAMILY_EXPENSE_CALLERS_FIXTURE ?? resolve(import.meta.dirname, 'expenseReviewFixture.json'),
    'utf8'
  )
);
const id = 'fc257000-0000-4000-8000-000000000001';
const clone = (value: any) => structuredClone(value);
describe('actual SQL expense review contracts', () => {
  it('requires synthetic SQL provenance', () => {
    expect(fixture.format).toBe('family.expense-callers257-sql.v1');
    expect(fixture.passed).toBe(true);
    expect(fixture.checks).toBeGreaterThanOrEqual(19);
  });
  it('keeps the business original without pretending the reviewer is its author', () => {
    const p = parseExpenseProposal(fixture.detail);
    expect(p.original).not.toHaveProperty('scope');
    expect(p.scope.person_id).not.toBe(p.author_person_id);
    expect(p.original.operation_id).not.toBe(p.proposal_id);
  });
  it('parses a complete pending proposal list', () => {
    expect(parseExpenseProposalList(fixture.list).proposals).toHaveLength(1);
  });
  it('binds the exact review receipt to reviewer, business original and proposal', () => {
    expect(parseExpenseReviewReceipt(fixture.receipt, fixture.review, fixture.detail)).toEqual(
      fixture.receipt
    );
  });
  it('accepts the committed outcome and successor-session inspection', () => {
    const next = clone(fixture.outcome);
    next.current_scope.session_id = id;
    expect(parseExpenseReviewOutcome(next, fixture.review, fixture.detail).acknowledgement).toEqual(
      fixture.receipt
    );
  });
  for (const field of ['user_id', 'person_id', 'trip_id', 'family_id'])
    it(`rejects an outcome for another ${field}`, () => {
      const next = clone(fixture.outcome);
      next.current_scope[field] = id;
      expect(() => parseExpenseReviewOutcome(next, fixture.review, fixture.detail)).toThrow();
    });
  for (const field of ['operation_id', 'proposal_id', 'decision'])
    it(`rejects a receipt with a different ${field}`, () => {
      const r = clone(fixture.receipt);
      r[field] = field === 'decision' ? 'rejected' : id;
      expect(() => parseExpenseReviewReceipt(r, fixture.review, fixture.detail)).toThrow();
    });
  for (const field of [
    'operation_id',
    'expense_id',
    'trip_id',
    'proposal_id',
    'trip_revision_before',
    'expense_revision_before',
  ])
    it(`rejects a nested receipt with a different ${field}`, () => {
      const r = clone(fixture.receipt);
      r.result[field] =
        field === 'trip_revision_before' ? 999 : field === 'expense_revision_before' ? '999' : id;
      expect(() => parseExpenseReviewReceipt(r, fixture.review, fixture.detail)).toThrow();
    });
  it('rejects a scope embedded in the business original', () => {
    const p = clone(fixture.detail);
    p.original.scope = p.scope;
    expect(() => parseExpenseProposal(p)).toThrow();
  });
  it('rejects a different checked proposal hash', () => {
    const p = clone(fixture.detail);
    p.command_sha256 = '0'.repeat(64);
    expect(() => parseExpenseReviewReceipt(fixture.receipt, fixture.review, p)).toThrow();
  });
  it('rejects a later detail from a different reviewer sign-in', () => {
    const p = clone(fixture.detail);
    p.scope.session_id = id;
    expect(() => parseExpenseReviewReceipt(fixture.receipt, fixture.review, p)).toThrow();
  });
  it('rejects duplicate proposal entries and missing fields', () => {
    const p = clone(fixture.list);
    p.proposals.push(p.proposals[0]);
    expect(() => parseExpenseProposalList(p)).toThrow();
    delete p.native_controls;
    expect(() => parseExpenseProposalList(p)).toThrow();
  });
  it('rejects number-valued money and excessive review notes', () => {
    const p = clone(fixture.detail);
    p.original.desired.total = 10.01;
    expect(() => parseExpenseProposal(p)).toThrow();
    expect(() => parseExpenseReview({ ...fixture.review, note: 'é'.repeat(10001) })).toThrow();
  });
  it('refuses unknown outcomes with a fabricated acknowledgement and committed without one', () => {
    expect(() =>
      parseExpenseReviewOutcome({ ...fixture.outcome, status: 'unknown' }, fixture.review, fixture.detail)
    ).toThrow();
    expect(() =>
      parseExpenseReviewOutcome({ ...fixture.outcome, acknowledgement: null }, fixture.review, fixture.detail)
    ).toThrow();
  });
  it('returns detached data', () => {
    const p = parseExpenseProposal(fixture.detail);
    p.original.desired!.name = 'local edit';
    expect(fixture.detail.original.desired.name).not.toBe('local edit');
  });
});
