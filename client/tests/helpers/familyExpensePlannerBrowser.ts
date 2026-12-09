/** Isolated browser qualification entry. Not imported by App or normal startup.
 * All RPCs, IndexedDB, Web Locks, repository readers and planner publishers are
 * real. The explicit fixture seed can commit an already-retained original while
 * normal editor admission remains false; it is not a replacement writer.
 */
import { getSupabaseBrowserClient } from '@family/backend/supabase/client';
import { stayAuthIdentity } from '@family/backend/supabase/stayRpc';
import { currentOfflineDatabase, offlineDb, reopenForUser, invalidateOfflineSession } from '../../src/db/offlineDb';
import { installSourcePolicy, sourceOwner, sourceOwnerName } from '../../src/db/sourceDatabase';
import { ORIGINAL_COMMAND_ARCHIVE_KEY, originalCommandDomains } from '../../src/db/originalCommandArchive';
import { useAuthStore } from '../../src/store/authStore';
import { useTripStore } from '../../src/store/tripStore';
import { setAuthed } from '../../src/sync/authGate';
import { captureWriteSession } from '../../src/sync/writeSession';
import { installFamilyCommandRetention } from '../../src/sync/retainedCommand';
import { currentPlannerBoundaryOwner } from '../../src/integrations/family/plannerBoundaryOwner';
import { createFamilyPlannerCohort } from '../../src/integrations/family/plannerCohort';
import { FamilyFrontendRepository, familyAuthStore, type FamilySession } from '../../src/integrations/family/repository';
import { expenseCommandQueue } from '../../src/integrations/family/expenseCommandOriginal';
import { expenseReviewQueue } from '../../src/integrations/family/expenseReviewOriginal';
import { expenseCommandQualificationEnabled } from '../../src/integrations/family/expenseReadQualification';
import { getSupabaseUrl } from '../../src/integrations/family/legacy/data/supabase/env';
import { acquireQueueLock } from '../../src/sync/queueLock';
import { parseExpenseReviewOriginal } from '@family/backend/lib/costs/expenseReviewClient';
import { createClient } from '@supabase/supabase-js';
import { getSupabaseAnonKey } from '@family/backend/supabase/env';
import { expenseArchiveSnapshot, preserveExpenseDecision } from '../../src/integrations/family/expenseCommandArchive';
import { exportExpenseRecovery, restoreExpenseRecovery } from '../../src/integrations/family/expenseRecovery';

let repo: FamilyFrontendRepository, cohort: ReturnType<typeof createFamilyPlannerCohort>;
let release = () => {}, releasePolicy = () => {}, releaseRetention = () => {};
let actor: FamilySession, source = getSupabaseUrl(), generation = 0;
let recovery: any, prepared: any, selected: string;
const sdk = getSupabaseBrowserClient();
const fixture = {
  async boot(a: any) {
    if (!expenseCommandQualificationEnabled() || source !== 'http://127.0.0.1:58071') throw Error('Owned expense profile required');
    if (a.login) {
      const login = await sdk.auth.signInWithPassword({ email: a.email, password: a.password });
      if (login.error) throw login.error;
      const mfa = await sdk.auth.mfa.challengeAndVerify({ factorId: a.factor, code: a.code });
      if (mfa.error) throw mfa.error;
    }
    const identity = await stayAuthIdentity();
    if (identity.user_id !== a.user) throw Error('Actual authenticated fixture owner required');
    actor = { userId: a.user, personId: a.person, familyId: a.family,
      user: { username: 'Owned browser actor', email: a.email, avatar_url: null, created_at: '2026-01-01' } };
    repo = new FamilyFrontendRepository(async () => actor, undefined,
      () => ({ userId: actor.userId, personId: actor.personId, familyId: actor.familyId, source }));
    await repo.session();
    const ids = (await repo.views()).ids, nativeUser = ids.register('person', actor.personId), opened = generation;
    const owner = sourceOwner({ format: 'family.native-owner.v1', source, user_id: a.user, family_id: a.family,
      person_id: a.person, native_user: nativeUser }), name = await sourceOwnerName(owner);
    const binding = { name, owner, current: () => generation === opened && actor.userId === a.user && source === owner.source,
      writable: () => generation === opened, initialize: () => generation === opened };
    releasePolicy = installSourcePolicy({ select: async () => binding, read: async () => binding });
    await reopenForUser(nativeUser); setAuthed(true);
    familyAuthStore.setState({ isAuthenticated: true, authUserId: a.user, familyId: a.family, personId: a.person,
      authGate: 'ok', authCheckFailed: false, user: { ...actor.user, id: nativeUser, role: 'user', maps_api_key: null } });
    useAuthStore.setState({ isAuthenticated: true, authCheckFailed: false, loggingOut: false,
      user: { id: nativeUser, username: 'Owned browser actor', email: a.email } as any });
    releaseRetention = installFamilyCommandRetention();
    cohort = createFamilyPlannerCohort(repo, { source: () => source, reportError: () => {}, expenseCommands: true,
      expenseBundles: a.bundles === true, receiptCommands: a.receipts === true, fileCommands: a.receipts === true, fileLifecycle: a.receipts === true,
      completePlanner: true, bookingAllocations: true, bookingUnits: true, nativeBookingControls: true,
      bookingReview: true, ordinaryBookings: true, timedBookingRead: true, timedBookings: true,
      hotelBookingRead: true, hotelBookings: true, bookingConversions: true, bookingLifecycle: true,
      bookingLifecycleControls: true, nativeLifecycle: true, stayManagement: true, transportForms: true });
    release = cohort.install(); selected = a.trip;
    return { user: identity.user_id, db: currentOfflineDatabase().name, session: identity.session_id };
  },
  async load(trip = selected) {
    selected = trip;
    try { await cohort.loadTrip(trip); return { ready: !!currentPlannerBoundaryOwner()?.get() }; }
    catch (error) { return { ready: false, error: String((error as Error).message), problem: !!currentPlannerBoundaryOwner()?.getProblem() }; }
  },
  async state() {
    const s = useTripStore.getState(), metadata = await offlineDb.syncMeta.get(ORIGINAL_COMMAND_ARCHIVE_KEY);
    const queue = await offlineDb.mutationQueue.toArray();
    return { ready: !!currentPlannerBoundaryOwner()?.get(), trip: s.trip?.id ?? null, days: s.days.length,
      budgets: s.budgetItems.map((r: any) => ({ name: r.name, total: r.total_price })),
      queue, domains: originalCommandDomains(metadata), problem: !!currentPlannerBoundaryOwner()?.getProblem() };
  },
  async prepare(total = '10.01', publication: 'direct' | 'propose' = 'direct') {
    const workspace = await cohort.expenseWorkspace!.open(selected), expense = crypto.randomUUID();
    const context = await workspace.observe({ expense_id: expense, currency_code: 'USD', reservation_id: null });
    const original = workspace.prepare(context, { action: 'create', publication, desired: {
      format: 'family.expense-aggregate.v1', name: 'Owned retained expense', category: 'food', currency_code: 'USD',
      total, expense_date: null, note: null, reservation_id: null, exchange_rate: '1', split_mode: 'equal',
      shares: [{ person_id: actor.personId, amount: null }], payers: [{ person_id: actor.personId, amount: total }], items: [] } });
    prepared = { original, context, workspace };
    return { operation: original.command.operation_id, expense, admission: context.admission };
  },
  async closedSubmit() {
    try { await prepared.workspace.submit(prepared.original); return false; }
    catch (error) { return String((error as Error).message).includes('not qualified'); }
  },
  async seed(commit = true) {
    // Fixture-only lost-reply seed: retain first; the real server supplies the
    // outcome. Never alter an admission response or replace the actual publisher.
    if (!prepared || !expenseCommandQualificationEnabled() || source !== 'http://127.0.0.1:58071') throw Error('Owned seed only');
    const original = prepared.original, native = (await repo.views()).ids.register('trip', selected);
    await expenseCommandQueue.retain(captureWriteSession(), original, native);
    if (commit) {
      const response = await sdk.rpc('save_family_expense_command_v1', { p_command: original.command });
      if (response.error) throw response.error;
      if (response.data.status !== (original.command.publication === 'direct' ? 'committed' : 'proposed')) throw Error('Fixture original did not settle');
    }
    return { operation: original.command.operation_id, original };
  },
  async armWithdrawal(operation: string) {
    const owner = captureWriteSession(), before = await expenseArchiveSnapshot(owner), entry = before.entries.find(e => e.id === operation);
    if (!entry || entry.state !== 'proposed') throw Error('Exact proposed original required');
    await preserveExpenseDecision(owner, before, entry.row, null);
  },
  async roundTrip() {
    const identity = await stayAuthIdentity(), owner = captureWriteSession(), raw = { source_url: source,
      native_trip: (await repo.views()).ids.register('trip', selected), scope: { version: 1 as const, layer: 'published' as const,
        trip_id: selected, family_id: actor.familyId, person_id: actor.personId, user_id: actor.userId, session_id: identity.session_id } };
    const exported = await exportExpenseRecovery(owner, raw, () => {}), before = JSON.stringify(await offlineDb.syncMeta.get(ORIGINAL_COMMAND_ARCHIVE_KEY));
    const restored = await restoreExpenseRecovery(owner, raw, exported.text, () => {});
    const corrupted = JSON.parse(exported.text); corrupted.sha256 = '0'.repeat(64);
    let refused = false;
    try { await restoreExpenseRecovery(owner, raw, JSON.stringify(corrupted), () => {}); } catch { refused = true; }
    return { ...restored, corrupted_refused: refused, unchanged: before === JSON.stringify(await offlineDb.syncMeta.get(ORIGINAL_COMMAND_ARCHIVE_KEY)) };
  },
  async seedReview(a: any) {
    // Propose against the current observation, after earlier scenario writes;
    // old proposals correctly cannot approve against a changed Trip revision.
    const author = createClient(source, getSupabaseAnonKey(), { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
    const signed = await author.auth.signInWithPassword({ email: a.email, password: a.password });
    if (signed.error) throw signed.error;
    const verified = await author.auth.mfa.challengeAndVerify({ factorId: a.factor, code: a.code });
    if (verified.error) throw verified.error;
    const expense = crypto.randomUUID(), observed = await author.rpc('get_family_expense_command_context_v1', {
      p_trip_id: selected, p_expense_id: expense, p_currency_code: 'USD', p_reservation_id: null });
    if (observed.error) throw observed.error;
    const context = observed.data, proposed = await author.rpc('save_family_expense_command_v1', { p_command: {
      format: 'family.expense-command.v1', operation_id: crypto.randomUUID(), expense_id: expense, scope: context.scope,
      observation: context.observation, targets: context.targets, action: 'create', publication: 'propose', desired: {
        format: 'family.expense-aggregate.v1', name: 'Owned reviewed expense', category: 'food', currency_code: 'USD',
        total: '3.01', expense_date: null, note: null, reservation_id: null, exchange_rate: '1', split_mode: 'equal',
        shares: [{ person_id: a.person, amount: null }], payers: [], items: [] } } });
    if (proposed.error) throw proposed.error;
    const proposal = proposed.data.proposal_id;
    await author.auth.signOut({ scope: 'local' });
    const workspace = await cohort.expenseWorkspace!.open(selected), detail = await workspace.reviews.detail(proposal);
    let nativeRefused = false;
    try { workspace.reviews.prepare(detail, { accept: true, note: null }); } catch { nativeRefused = true; }
    if (!nativeRefused || detail.native_controls) throw Error('Normal review must remain unqualified');
    const original = parseExpenseReviewOriginal({ format: 'family.expense-review-intent.v1', source_url: source,
      proposal: detail, command: { format: 'family.expense-review.v1', operation_id: crypto.randomUUID(),
        scope: detail.scope, proposal_id: proposal, command_sha256: detail.command_sha256, accept: true, note: null } });
    await expenseReviewQueue.retain(captureWriteSession(), original, (await repo.views()).ids.register('trip', selected));
    const response = await sdk.rpc('review_family_expense_command_v1', { p_command: original.command });
    if (response.error) throw response.error;
    if (response.data.decision !== 'approved') throw Error('Fixture review did not approve');
    return { operation: original.command.operation_id, nativeRefused };
  },
  async inspect() {
    const problem = currentPlannerBoundaryOwner()?.getProblem();
    if (!problem?.taskRecovery) throw Error('Actual planner recovery problem required');
    recovery = await problem.taskRecovery.inspect();
    return recovery && { name: recovery.name, label: recovery.checkLabel, retry: recovery.retryLabel };
  },
  async check() { return recovery.check(); },
  async cancel() { return (await recovery.creation.prepare()).cancel(); },
  change(kind: string) {
    if (kind === 'source') { source = 'http://127.0.0.1:58074'; repo.refreshContext(); }
    else if (kind === 'account') { actor = { ...actor, userId: crypto.randomUUID() }; repo.refreshContext(); }
    else if (kind === 'private-session') invalidateOfflineSession();
    else if (kind === 'trip') useTripStore.setState({ trip: { ...(useTripStore.getState().trip ?? {}), id: -1048576 } as any });
    else throw Error('Unsupported fixture change');
  },
  async reauthenticate(a: any) {
    const signed = await sdk.auth.signInWithPassword({ email: a.email, password: a.password });
    if (signed.error) throw signed.error;
    const verified = await sdk.auth.mfa.challengeAndVerify({ factorId: a.factor, code: a.code });
    if (verified.error) throw verified.error;
    if (a.user !== actor.userId) {
      actor = { ...actor, userId: a.user, personId: a.person, familyId: a.family };
      familyAuthStore.setState({ authUserId: a.user, personId: a.person, familyId: a.family });
      repo.refreshContext();
    }
    return stayAuthIdentity();
  },
  async originalCounts() {
    const r = await sdk.rpc('get_family_expense_snapshot_v1', { p_trip_id: selected });
    if (r.error) throw r.error;
    return r.data;
  },
  async holdQueue() {
    (globalThis as any).releaseOwnedQueue = await acquireQueueLock(captureWriteSession(), 'exclusive', true);
    return !!(globalThis as any).releaseOwnedQueue;
  },
  releaseQueue() { (globalThis as any).releaseOwnedQueue?.(); },
  async close() {
    release(); cohort.dispose(); releaseRetention(); releasePolicy(); generation++;
    await sdk.removeAllChannels(); currentOfflineDatabase().close();
  },
};
(globalThis as any).expensePlannerFixture = fixture;

/** Local harness composition only; no App import or hosted configuration. */
export const expensePlannerBrowser = fixture;
export const expensePlannerBrowserState = () => ({ repo, cohort, actor, source, selected, sdk });
