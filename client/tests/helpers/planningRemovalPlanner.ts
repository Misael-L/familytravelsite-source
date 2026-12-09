/** Actual local SDK/complete planner test harness. No hosted credentials or alternate publisher. */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { randomUUID } from 'node:crypto';
import { request } from 'node:http';
import { expect, vi } from 'vitest';
import { currentOfflineDatabase, detachOfflineDatabase, reopenForUser } from '../../src/db/offlineDb';
import { checkedExpenseEditBaseline } from '../../src/integrations/family/existingExpenseForm';
import { currentPlannerBoundaryOwner } from '../../src/integrations/family/plannerBoundaryOwner';
import { createFamilyPlannerCohort } from '../../src/integrations/family/plannerCohort';
import { familyAuthStore } from '../../src/integrations/family/repository';
import { useTripStore } from '../../src/store/tripStore';
import { familyImportFixture } from './familyImport';
export type PlannerTokens = { access_token: string; refresh_token: string };
export type PlannerActor = { id: string; person: string; native: number };
export type RemovalPlannerConfig = {
  api: string;
  anon: string;
  trip: string;
  family: string;
  expenses: string[];
  owner: PlannerActor;
  reviewer: PlannerActor;
  owner_session: PlannerTokens;
  successor_session: PlannerTokens;
  reviewer_session: PlannerTokens;
};
export function needPlanner<T>(value: T | null | undefined): T {
  if (value == null) throw Error('Expected current planner observation');
  return value;
}
export class ActualPlannerTransport {
  readonly calls: string[] = [];
  drop = '';
  failRead = '';
  afterRead: { rpc: string; run(): Promise<void> } | undefined;
  constructor(readonly api: string) {
    expect(api).toBe('http://127.0.0.1:58071');
  }
  writes() {
    return this.calls.filter(
      (p) => p.endsWith('/save_family_expense_fx_delete_v2') || p.endsWith('/review_family_expense_fx_delete_v2')
    ).length;
  }
  fetch = async (input: RequestInfo | URL, opts: RequestInit = {}) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    expect(url.origin).toBe(this.api);
    expect(url.pathname.startsWith('/auth/v1/') || url.pathname.startsWith('/rest/v1/')).toBe(true);
    if (opts.body != null && typeof opts.body !== 'string') throw Error('String SDK body required');
    const body = typeof opts.body === 'string' ? opts.body : undefined;
    const result = await new Promise<{ status: number; body: Buffer }>((resolve, reject) => {
      const q = request(
        url,
        {
          method: opts.method || 'GET',
          headers: {
            ...Object.fromEntries(new Headers(opts.headers).entries()),
            ...(body ? { 'content-length': String(Buffer.byteLength(body)) } : {}),
          },
        },
        (r) => {
          const status = r.statusCode;
          if (typeof status !== 'number') return reject(Error('HTTP status required'));
          const chunks: Buffer[] = [];
          r.on('data', (b) => chunks.push(b));
          r.on('end', () => resolve({ status, body: Buffer.concat(chunks) }));
        }
      );
      q.on('error', reject);
      if (body) q.write(body);
      q.end();
    });
    this.calls.push(url.pathname);
    if (this.afterRead && url.pathname.endsWith('/' + this.afterRead.rpc)) {
      const action = this.afterRead;
      this.afterRead = undefined;
      await action.run();
    }
    if (this.failRead && url.pathname.endsWith('/' + this.failRead)) {
      this.failRead = '';
      throw Error('Interrupted complete planner read');
    }
    if (this.drop && url.pathname.endsWith('/' + this.drop)) {
      this.drop = '';
      expect(result.status).toBe(200);
      throw Error('Actual committed reply interrupted');
    }
    return new Response(result.body.length ? new Uint8Array(result.body).buffer : null, {
      status: result.status,
      headers: { 'content-type': 'application/json' },
    });
  };
}
export class CompleteRemovalPlannerHarness {
  fixture: Awaited<ReturnType<typeof familyImportFixture>> | undefined;
  cohort: ReturnType<typeof createFamilyPlannerCohort> | undefined;
  actor: PlannerActor | undefined;
  sdk: SupabaseClient | undefined;
  release: (() => void) | undefined;
  readonly previousFamily = familyAuthStore.getState();
  constructor(
    readonly config: RemovalPlannerConfig,
    readonly provider: { source: string; client: SupabaseClient | null },
    readonly transport: ActualPlannerTransport
  ) {
    provider.source = config.api;
  }
  repo() {
    return needPlanner(this.fixture).repo;
  }
  state() {
    return useTripStore.getState();
  }
  head() {
    return needPlanner(this.state().familyCosts).snapshot;
  }
  writes() {
    return this.transport.writes();
  }
  closeCohort() {
    this.release?.();
    this.release = undefined;
    this.cohort?.dispose();
    this.cohort = undefined;
  }
  start() {
    this.cohort = createFamilyPlannerCohort(this.repo(), {
      source: () => this.provider.source,
      reportError: () => {},
      expenseCommands: true,
      expenseBundles: true,
      expenseFx: true,
      receiptCommands: true,
      payments: true,
      fileCommands: true,
      fileLifecycle: true,
      completePlanner: true,
      bookingAllocations: true,
      bookingUnits: true,
      bookingReview: true,
      ordinaryBookings: true,
      timedBookingRead: true,
      timedBookings: true,
      hotelBookingRead: true,
      hotelBookings: true,
      bookingConversions: true,
      bookingLifecycle: true,
      bookingLifecycleControls: true,
      nativeLifecycle: true,
      nativeBookingControls: true,
    });
    this.release = this.cohort.install();
    return this.cohort;
  }
  async mount(tokens: PlannerTokens, actor: PlannerActor) {
    this.closeCohort();
    const c = this.config;
    this.sdk = createClient(c.api, c.anon, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
        storageKey: 'complete-removal-planner-' + randomUUID(),
      },
      global: { fetch: this.transport.fetch },
    });
    this.provider.client = this.sdk;
    expect((await this.sdk.auth.setSession(tokens)).error).toBeNull();
    this.actor = actor;
    const owner = {
      format: 'family.native-owner.v1' as const,
      source: c.api,
      native_user: actor.native,
      user_id: actor.id,
      person_id: actor.person,
      family_id: c.family,
    };
    if (this.fixture) await this.fixture.switchTo(owner);
    else {
      this.fixture = await familyImportFixture(owner);
      vi.mocked(this.fixture.repo.core).mockRestore();
    }
    this.repo().clear();
    await this.repo().session();
    await this.repo().views();
    familyAuthStore.setState({
      isAuthenticated: true,
      isLoading: false,
      authCheckFailed: false,
      authGate: 'ok',
      authUserId: actor.id,
      personId: actor.person,
      familyId: c.family,
      user: {
        id: actor.native,
        username: 'Synthetic complete planner',
        email: 'planner@fixture.invalid',
        created_at: '2026-01-01T00:00:00Z',
        role: 'user',
        mfa_enabled: true,
      } as never,
    });
    this.state().resetTrip();
    await this.start().loadTrip(c.trip);
    expect(currentPlannerBoundaryOwner()?.get()?.trip).toBe(c.trip);
  }
  async port() {
    return needPlanner((await needPlanner(this.cohort).expenseWorkspace?.open(this.config.trip))?.planningRemoval);
  }
  async removal(index: number) {
    const port = await this.port(),
      context = await port.observe(this.config.expenses[index]),
      baseline = checkedExpenseEditBaseline({
        snapshot: this.head().expenses,
        expense_id: this.config.expenses[index],
      });
    return { port, context, draft: port.deleteForm(baseline, context) };
  }
  async cold() {
    this.closeCohort();
    currentOfflineDatabase().close();
    detachOfflineDatabase();
    await reopenForUser(needPlanner(this.actor).native);
    this.repo().clear();
    await this.repo().views();
    this.state().resetTrip();
    await expect(this.start().loadTrip(this.config.trip)).rejects.toBeDefined();
    expect(this.state().trip).toBeNull();
    return needPlanner(await needPlanner(currentPlannerBoundaryOwner()?.getProblem()?.taskRecovery).inspect());
  }
  async close() {
    this.closeCohort();
    familyAuthStore.setState(this.previousFamily, true);
    await this.fixture?.close();
    this.state().resetTrip();
    this.provider.client = null;
  }
}
