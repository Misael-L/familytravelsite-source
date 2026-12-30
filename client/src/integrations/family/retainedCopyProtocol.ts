import type { ExpenseScope } from '@family/backend/lib/costs/expenseContract';
import type { QueuedMutation } from '../../db/offlineDb';
import type { OriginalCommandDomain } from '../../db/originalCommandArchive';
import type { OriginalStayOwner } from './originalStayIntentQueue';
export type CopyOriginal = {
  source_url: string;
  command: { operation_id: string; source_trip_id: string; scope: ExpenseScope; title: string };
};
export type CopyAck = { operation_id: string; destination_trip_id: string };
export type CopyOutcome<A extends CopyAck> = {
  operation_id: string;
  current_scope: ExpenseScope;
  status: 'unknown' | 'committed' | 'cancelled';
  acknowledgement: A | null;
};
/** Protocol-specific parsing and proof markers stay explicit; the state machine only handles checked values. */
export type RetainedCopyProtocol<O extends CopyOriginal, A extends CopyAck, R extends CopyOutcome<A>> = {
  domain: OriginalCommandDomain;
  path: RegExp;
  outcomeFormat: string;
  markers: { attempt: string; proof: string; withdrawal: string; cancellation: string };
  parseOriginal(raw: unknown): O;
  originalUrl(original: O): string;
  matches(row: QueuedMutation, original: O, native: number): boolean;
  assertOwner(owner: OriginalStayOwner, raw: unknown, native: number): O;
  parseOutcome(raw: unknown, original: O, current?: ExpenseScope): R;
  sameOutcome(a: R, b: R): boolean;
  failure(): Error;
};
