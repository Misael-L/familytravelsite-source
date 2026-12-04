import { expect, it } from 'vitest';
import {
  decodeFixtureGraph,
  lifecycleJournal,
  lifecycleRow,
} from '../../../tests/browser/booking-lifecycle-compatibility/seed.mjs';
import {
  lifecycleTestIntent,
  lifecycleTestOutcome,
  lifecycleTestReview,
} from '../../../tests/helpers/bookingLifecycle';
import type { QueuedMutation } from '../../db/offlineDb';
import { originalCommandDomains, originalCommandMetadata } from '../../db/originalCommandArchive';
import { encodeOriginalWork } from '../../sync/originalWorkArchive';
import { parseBookingLifecycleRow } from './bookingLifecycleQueue';
import { packingDependencyHash } from './packingBagDependencyContract';

it.each(['command', 'review'] as const)(
  'compatibility %s seeds match the actual original grammar and canonical hash',
  async (kind) => {
    const p = kind === 'review' ? lifecycleTestReview() : lifecycleTestIntent('propose');
    const row = lifecycleRow(p.command, p.source_url, 42, 'proposal' in p ? p.proposal : undefined) as QueuedMutation;
    const parsed = parseBookingLifecycleRow(row);
    expect(parsed.command).toEqual(p.command);
    const proof = lifecycleTestOutcome(parsed, kind === 'review' ? 'committed' : 'proposed');
    const seeded = lifecycleJournal(row, 'committed', proof);
    const entry = originalCommandDomains(seeded)?.booking_lifecycle[0];
    if (!entry) throw new Error('Expected the exact lifecycle journal entry');
    expect(entry.row_sha256).toBe(await packingDependencyHash(row, true));
    expect(seeded).toEqual(originalCommandMetadata(undefined, 'booking_lifecycle', [entry]));
  }
);

it('the compatibility reader preserves fixture rows and v10 journals in the actual typed export graph', async () => {
  const p = lifecycleTestIntent('propose');
  const row = lifecycleRow(p.command, p.source_url, 42);
  const journal = lifecycleJournal(row, 'committed', lifecycleTestOutcome(p, 'proposed'));
  const data = { queue: [{ key: row.id, row }], imports: [], booking_creation_terminal_originals: journal };
  expect(decodeFixtureGraph(await encodeOriginalWork(data, () => {}))).toEqual(data);
});
