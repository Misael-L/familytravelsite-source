import { expenseId, expenseIdentity, type ExactExpenseDesired } from '@family/backend/lib/costs/expenseContract';
import type { createAuthenticatedExpenseBundleWorkspace } from './authenticatedExpenseBundleWorkspace';
import type { createAuthenticatedExpenseWorkspace } from './authenticatedExpenseWorkspace';
import { expenseBundleFailure } from './expenseBundleOriginal';
import type { ExpenseCommandResult } from './expenseCommandSession';

type Bundle = ReturnType<typeof createAuthenticatedExpenseBundleWorkspace>;
export type SelectedExpenseFormResult = Awaited<ReturnType<Bundle['command']>> | ExpenseCommandResult;
type Result = SelectedExpenseFormResult;
export type SelectedExpenseFormInput = {
  expense_id: string;
  publication: 'direct' | 'propose';
  desired: ExactExpenseDesired;
  file_ids: string[];
  files: File[];
};
type Controls = {
  plain: Pick<Awaited<ReturnType<typeof createAuthenticatedExpenseWorkspace>>, 'observe' | 'prepare' | 'command'>;
  trip: string;
  check: () => void;
  ready: () => unknown;
  beforeRetain: () => Promise<void>;
  submit: <T extends { status: string }>(work: () => Promise<T>) => Promise<T>;
};
/** One mounted new-expense form owns one immutable save attempt. Failed/uncertain attempts
 * stay held for ordinary recovery; another click never rebuilds or replays them. */
export function createSelectedNewExpenseFormSession(bundle: Bundle, controls: Controls) {
  controls.ready();
  const operation = crypto.randomUUID();
  let original: SelectedExpenseFormInput | undefined, promise: Promise<Result> | undefined;
  let state: 'idle' | 'sending' | 'held' | 'complete' = 'idle';
  const run = async (input: SelectedExpenseFormInput): Promise<Result> => {
    try {
      const result = await controls.submit(async () => {
        controls.check();
        if (!input.files.length && !input.file_ids.length) {
          const context = await controls.plain.observe({
            expense_id: input.expense_id,
            currency_code: input.desired.currency_code,
            reservation_id: input.desired.reservation_id,
          });
          controls.check();
          if (context.state !== null) throw expenseBundleFailure();
          const command = controls.plain.prepare(context, {
            operation_id: operation,
            action: 'create',
            publication: input.publication,
            desired: input.desired,
          });
          return controls.plain.command(command, 'submit');
        }
        if (input.files.length) {
          if (input.file_ids.length) throw expenseBundleFailure();
          await controls.beforeRetain();
          await bundle.retainedUploads.retain({
            selection_id: operation,
            query: {
              trip_id: controls.trip,
              expense_id: input.expense_id,
              currency_code: input.desired.currency_code,
              reservation_id: input.desired.reservation_id,
              publication: input.publication,
            },
            desired: input.desired,
            files: input.files,
          });
          await bundle.retainedUploads.register(operation);
          await bundle.retainedUploads.prepare(operation);
          return bundle.retainedUploads.submit(operation);
        }
        const context = await bundle.observe({
          expense_id: input.expense_id,
          currency_code: input.desired.currency_code,
          reservation_id: input.desired.reservation_id,
          file_ids: input.file_ids,
        });
        controls.check();
        if (context.state !== null) throw expenseBundleFailure(); // Never overwrite an existing expense.
        const command = bundle.prepare(context, {
          operation_id: operation,
          publication: input.publication,
          desired: input.desired,
        });
        return bundle.command(command, 'submit');
      });
      controls.check();
      state = result.status === 'committed' || result.status === 'proposed' ? 'complete' : 'held';
      return result;
    } catch (error) {
      state = 'held';
      throw error;
    }
  };
  return {
    state: () => state,
    submit(raw: SelectedExpenseFormInput) {
      try {
        controls.check();
        const input = snapshotSelectedExpenseFormInput(raw);
        if (original) {
          if (!sameSelectedExpenseFormInput(input, original) || promise === undefined) throw expenseBundleFailure();
          return promise;
        }
        original = input;
        state = 'sending';
        promise = Promise.resolve().then(() => run(input));
        return promise;
      } catch (error) {
        return Promise.reject(error);
      }
    },
  };
}
export function snapshotSelectedExpenseFormInput(raw: SelectedExpenseFormInput): SelectedExpenseFormInput {
  if (
    !raw ||
    Object.keys(raw).sort().join(',') !== 'desired,expense_id,file_ids,files,publication' ||
    !['direct', 'propose'].includes(raw.publication) ||
    !Array.isArray(raw.files) ||
    !raw.files.every((file) => file instanceof File) ||
    !Array.isArray(raw.file_ids)
  )
    throw expenseBundleFailure();
  expenseId(raw.expense_id);
  const file_ids = raw.file_ids.map(expenseId).sort();
  if (new Set(file_ids).size !== file_ids.length) throw expenseBundleFailure();
  return {
    expense_id: raw.expense_id,
    publication: raw.publication,
    desired: structuredClone(raw.desired),
    file_ids,
    files: [...raw.files],
  };
}
export function sameSelectedExpenseFormInput(a: SelectedExpenseFormInput, b: SelectedExpenseFormInput) {
  return (
    expenseIdentity({ ...a, files: [] }) === expenseIdentity({ ...b, files: [] }) &&
    a.files.length === b.files.length &&
    a.files.every((file, index) => file === b.files[index])
  );
}
