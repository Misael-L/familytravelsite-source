import { expect, it } from 'vitest';
import { prepareBookingReviewIntent } from './bookingReviewIntent';
import { bookingReviewWorkspaceView } from './bookingReviewWorkspaceContract';

it.skipIf(!process.env.FAMILY_CONVERSION_REVIEW_BRIDGE)(
  'produces actual local API booking review originals',
  async () => {
    const { readFileSync, writeFileSync } = await import('node:fs');
    const input = JSON.parse(readFileSync(process.env.FAMILY_CONVERSION_REVIEW_BRIDGE, 'utf8')) as {
      output: string;
      cases: { view: unknown; proposal_id: string; operation_id: string; accept: boolean; note: string | null }[];
    };
    const output = input.cases.map((item) => {
      const view = bookingReviewWorkspaceView.parse(item.view),
        q = view.proposals.find((q) => q.id === item.proposal_id);
      if (!q) throw Error('Missing actual proposed booking');
      return prepareBookingReviewIntent(q, view.scope, 'https://review.fixture.invalid', item.operation_id, {
        accept: item.accept,
        note: item.note,
      });
    });
    expect(output).toHaveLength(input.cases.length);
    writeFileSync(input.output, JSON.stringify(output));
  }
);
