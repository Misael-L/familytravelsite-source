import { expenseIdentity, parseExactExpenseDesired } from '@family/backend/lib/costs/expenseContract';
import { parseExpenseFxSelection, type ExpenseFxSelection } from '@family/backend/lib/costs/expenseFxObservation';
import { sameExpenseFxRate } from '@family/backend/lib/costs/expenseFxSnapshot';
import type { createAuthenticatedExpenseFxWorkspace } from './authenticatedExpenseFxWorkspace';
import { expenseFxFailure } from './expenseFxOriginal';
import { expenseFxRecoveryQualificationEnabled } from './expenseFxQualification';
import {
  sameSelectedExpenseFormInput,
  snapshotSelectedExpenseFormInput,
  type SelectedExpenseFormInput,
} from './selectedNewExpenseFormSession';

type Workspace = Awaited<ReturnType<typeof createAuthenticatedExpenseFxWorkspace>>;
export type SelectedFxExpenseFormInput = SelectedExpenseFormInput & { selection: ExpenseFxSelection };
export type SelectedFxExpenseFormResult = Awaited<ReturnType<Workspace['command']>>;
type Controls = {
  trip: string;
  beforeRetain: () => Promise<void>;
  ready: () => unknown;
  check: () => void;
  submit: <T extends { status: string }>(work: () => Promise<T>) => Promise<T>;
};
export function snapshotSelectedFxExpenseFormInput(raw: SelectedFxExpenseFormInput): SelectedFxExpenseFormInput {
  if (!raw || Object.keys(raw).sort().join(',') !== 'desired,expense_id,file_ids,files,publication,selection')
    throw expenseFxFailure();
  const { selection: value, ...base } = raw;
  const input = snapshotSelectedExpenseFormInput(base),
    selection = parseExpenseFxSelection(value);
  if (
    selection.mode !== 'replace' ||
    input.file_ids.length > 128 ||
    input.files.length > 64 ||
    input.files.some((file) => !file.size) ||
    (input.files.length && input.file_ids.length)
  )
    throw expenseFxFailure();
  const desired = parseExactExpenseDesired(input.desired, selection.source.minor_unit);
  if (
    desired.currency_code !== selection.source.currency_code ||
    !sameExpenseFxRate(desired.exchange_rate, selection.rate)
  )
    throw expenseFxFailure();
  return { ...input, desired, selection };
}
export function sameSelectedFxExpenseFormInput(a: SelectedFxExpenseFormInput, b: SelectedFxExpenseFormInput) {
  const { selection: x, ...left } = a,
    { selection: y, ...right } = b;
  return sameSelectedExpenseFormInput(left, right) && expenseIdentity(x) === expenseIdentity(y);
}
/** One mounted draft owns one observation/retained original. A failed attempt cannot rebuild or resend it. */
export function createSelectedFxExpenseFormSession(workspace: Workspace, controls: Controls) {
  const check = () => {
    controls.check();
    if (!expenseFxRecoveryQualificationEnabled()) throw expenseFxFailure();
  };
  check();
  controls.ready();
  const operation = crypto.randomUUID();
  let original: SelectedFxExpenseFormInput | undefined, promise: Promise<SelectedFxExpenseFormResult> | undefined;
  let state: 'idle' | 'sending' | 'held' | 'complete' = 'idle';
  const run = async (input: SelectedFxExpenseFormInput) => {
    try {
      const result = await controls.submit(async () => {
        check();
        if (input.files.length) {
          await controls.beforeRetain();
          check();
          await workspace.retainedUploads.retain({
            selection_id: operation,
            query: {
              trip_id: controls.trip,
              expense_id: input.expense_id,
              currency_code: input.desired.currency_code,
              reservation_id: input.desired.reservation_id,
              publication: input.publication,
            },
            desired: input.desired,
            fx_selection: input.selection,
            files: input.files,
          });
          check();
          await workspace.retainedUploads.register(operation);
          check();
          await workspace.retainedUploads.prepare(operation);
          check();
          return workspace.retainedUploads.submit(operation);
        }
        const observed = await workspace.observe({
          expense_id: input.expense_id,
          desired: input.desired,
          selection: input.selection,
          file_ids: input.file_ids,
        });
        check();
        if (observed.payload.money.state !== null) throw expenseFxFailure();
        const command = workspace.prepare(observed, { operation_id: operation, publication: input.publication });
        return workspace.command(command, 'submit');
      });
      check();
      state = result.status === 'committed' || result.status === 'proposed' ? 'complete' : 'held';
      return result;
    } catch (error) {
      state = 'held';
      throw error;
    }
  };
  return {
    state: () => state,
    submit(raw: SelectedFxExpenseFormInput) {
      try {
        check();
        const input = snapshotSelectedFxExpenseFormInput(raw);
        if (original) {
          if (!sameSelectedFxExpenseFormInput(input, original) || !promise) throw expenseFxFailure();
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
