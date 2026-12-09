import { parseExpenseFxReviewerOutcome, type ExpenseFxReviewOriginal } from '@family/backend/lib/costs/expenseFxReview';
import { createExpenseFxReviewClient } from '@family/backend/lib/costs/expenseFxReviewClient';
import { vi } from 'vitest';
import recordsFixture from '../../../family-backend/tests/expenseFxReviewSqlFixture.json';
import type { PlannerExpenseWorkspace } from '../../src/integrations/family/plannerExpenseWorkspacePort';

/** Real SDK parsers with synthetic SQL outputs; transport and durable command host are test doubles. */
export function fxReviewFixture(label: 'approved' | 'rejected' = 'approved') {
  const records: Record<string, any> = recordsFixture.records;
  let live = true;
  function dialect(deletion: boolean) {
    const prefix = `${deletion ? 'delete' : 'save'}_${label}`;
    const access = structuredClone(records[`${prefix}_detail`]);
    const remote = {
      list: vi.fn().mockResolvedValue(records[`${prefix}_list`]),
      detail: vi.fn().mockImplementation(async () => access),
      review: vi.fn(),
      outcome: vi.fn(),
    };
    const client = createExpenseFxReviewClient(
      remote,
      {
        scope: () => access.payload.scope,
        source: () => 'http://127.0.0.1:58071',
        surface: 'web',
        assertCurrent: () => {
          if (!live) throw Error('Review lifetime ended');
        },
      },
      deletion
    );
    const port = {
      list: vi.fn(() => client.list(access.payload.scope.trip_id)),
      detail: vi.fn((proposal: string) => client.detail(access.payload.scope.trip_id, proposal)),
      prepare: vi.fn((observed, args) =>
        client.prepare(observed, { ...args, operation_id: records[`${prefix}_review`].operation_id })
      ),
      command: vi.fn(async (original: ExpenseFxReviewOriginal, _mode: string) => {
        const outcome = parseExpenseFxReviewerOutcome(
          records[`${prefix}_outcome`],
          original.command,
          original.proposal
        );
        return { status: outcome.status, outcome };
      }),
    };
    return { port, access, remote, records, prefix };
  }
  const changes = dialect(false),
    removals = dialect(true),
    close = vi.fn(() => {
      live = false;
    });
  const workspace = {
    current: () => live,
    close,
    fx: { reviews: changes.port, deletionReviews: removals.port },
  } as unknown as PlannerExpenseWorkspace;
  return {
    workspace,
    changes,
    removals,
    close,
    retire: () => {
      live = false;
    },
    scope: changes.access.payload.scope,
  };
}
