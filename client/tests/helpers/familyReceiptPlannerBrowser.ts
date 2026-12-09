import { createClient } from '@supabase/supabase-js';
import { parseReceiptReviewOriginal } from '@family/backend/lib/costs/receiptCommands';
import { offlineDb } from '../../src/db/offlineDb';
import { useTripStore } from '../../src/store/tripStore';
import { captureWriteSession } from '../../src/sync/writeSession';
import { preserveReceiptDecision, receiptArchiveSnapshot } from '../../src/integrations/family/receiptArchive';
import { receiptQueue } from '../../src/integrations/family/receiptOriginal';
import { getSupabaseAnonKey } from '../../src/integrations/family/legacy/data/supabase/env';
import { expensePlannerBrowser as base, expensePlannerBrowserState as current } from './familyExpensePlannerBrowser';

let selection: { expense: string; file: string }, prepared: any;
const boot = base.boot.bind(base);
Object.assign(base, {
  async boot(a: any) { selection = { expense: a.expense, file: a.file }; return boot({ ...a, receipts: true }); },
  async receiptState() {
    const s = await base.state();
    return { ...s, budgets: useTripStore.getState().budgetItems.map(r => ({ name: r.name, total: r.total_price, receipts: r.receipts })) };
  },
  async prepareReceipt(action: 'attach' | 'detach' = 'attach', publication: 'direct' | 'propose' = 'direct') {
    const { cohort, selected } = current(), workspace = await cohort.expenseWorkspace!.open(selected), receipts = workspace.receipts;
    if (!receipts) throw Error('Selected receipt workspace required');
    const context = await receipts.observe({ expense_id: selection.expense, file_id: selection.file });
    const original = receipts.prepare(context, { action, publication }); prepared = { original, context, workspace: receipts };
    return { operation: original.command.operation_id, admission: context.admission };
  },
  async closedReceiptSubmit() {
    try { await prepared.workspace.submit(prepared.original); return false; }
    catch (error) { return (error as { code: string }).code === 'receipt_commands_unqualified'; }
  },
  async seedReceipt(commit = true) {
    // Explicit fixture-only lost-reply seed. Closed admission is never modified.
    const { source, selected, repo, sdk } = current();
    if (source !== 'http://127.0.0.1:58071') throw Error('Owned fixture required');
    const original = prepared.original;
    await receiptQueue.retain(captureWriteSession(), original, (await repo.views()).ids.register('trip', selected));
    const response = commit ? await sdk.rpc('save_family_receipt_link_command_v1', { p_command: original.command }) : null;
    if (response?.error) throw response.error;
    return { operation: original.command.operation_id, proposal: response?.data.proposal_id };
  },
  async receiptCounts() {
    const { sdk, selected } = current(), r = await sdk.rpc('get_family_expense_snapshot_v2', { p_trip_id: selected });
    if (r.error) throw r.error; return r.data;
  },
  async armReceiptWithdrawal(operation: string) {
    const owner = captureWriteSession(), before = await receiptArchiveSnapshot(owner), entry = before.entries.find(e => e.id === operation);
    if (!entry || entry.state !== 'proposed') throw Error('Exact receipt proposal required');
    await preserveReceiptDecision(owner, before, entry.row, null);
  },
  async seedReceiptReview(a: any, accept = true, commit = true) {
    const { source, selected } = current();
    const author = createClient(source, getSupabaseAnonKey(), { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
    const signed = await author.auth.signInWithPassword({ email: a.email, password: a.password }); if (signed.error) throw signed.error;
    const verified = await author.auth.mfa.challengeAndVerify({ factorId: a.factor, code: a.code }); if (verified.error) throw verified.error;
    const r = await author.rpc('get_family_receipt_link_context_v1', { p_trip_id: selected, p_expense_id: selection.expense, p_file_id: selection.file }); if (r.error) throw r.error;
    const c = r.data, command = { format: 'family.expense-receipt-command.v1', operation_id: crypto.randomUUID(), scope: c.scope,
      expense_id: selection.expense, file_id: selection.file, action: 'attach', publication: 'propose', observation: c.observation };
    const saved = await author.rpc('save_family_receipt_link_command_v1', { p_command: command }); if (saved.error) throw saved.error;
    await author.auth.signOut({ scope: 'local' });
    return retainReceiptReview(saved.data.proposal_id, accept, commit);
  },
  async resolveReceiptProposal(proposal: string) { return retainReceiptReview(proposal, false, true); },
  async receiptProposalList() { const { cohort, selected } = current(); return (await cohort.expenseWorkspace!.open(selected)).receipts!.reviews.list(); },
  async receiptRows() { return offlineDb.mutationQueue.toArray(); },
});

async function retainReceiptReview(proposal: string, accept: boolean, commit: boolean) {
    const { source, selected, repo, cohort, sdk } = current();
    const workspace = (await cohort.expenseWorkspace!.open(selected)).receipts!;
    const detail = await workspace.reviews.detail(proposal);
    if (detail.admission.dispatch || detail.native_controls) throw Error('Receipt review admission must remain closed');
    const original = parseReceiptReviewOriginal({ format: 'family.expense-receipt-review-intent.v1', source_url: source, proposal: detail,
      command: { format: 'family.expense-receipt-review.v1', operation_id: crypto.randomUUID(), scope: detail.scope,
        proposal_id: detail.proposal_id, command_sha256: detail.command_sha256, accept, note: null } });
    await receiptQueue.retain(captureWriteSession(), original, (await repo.views()).ids.register('trip', selected));
    const reviewed = commit ? await sdk.rpc('review_family_receipt_link_command_v1', { p_command: original.command }) : null; if (reviewed?.error) throw reviewed.error;
    return { operation: original.command.operation_id, proposal: detail.proposal_id };
}
