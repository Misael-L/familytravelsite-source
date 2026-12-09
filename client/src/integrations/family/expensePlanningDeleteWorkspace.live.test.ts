import type { ExpenseFxSnapshot } from '@family/backend/lib/costs/expenseFxSnapshot';
import { stayAuthIdentity } from '@family/backend/supabase/stayRpc';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import 'fake-indexeddb/auto';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { request } from 'node:http';
import { expect, it, vi } from 'vitest';
import { familyImportFixture } from '../../../tests/helpers/familyImport';
import { installTestLocks } from '../../../tests/helpers/webLocks';
import { currentOfflineDatabase, detachOfflineDatabase, reopenForUser } from '../../db/offlineDb';
import { useTripStore } from '../../store/tripStore';
import { createAuthenticatedExpensePlanningDeleteWorkspace } from './authenticatedExpensePlanningDeleteWorkspace';
import { checkedExpensePlanningDeleteEntry } from './expensePlanningDeleteJournal';
const provider = vi.hoisted(() => ({ source: '', client: null as SupabaseClient | null }));
vi.mock('@family/backend/supabase/client', () => ({ getSupabaseBrowserClient: () => provider.client }));
vi.mock('@family/backend/supabase/env', () => ({ getSupabaseUrl: () => provider.source }));
type Tokens = { access_token: string; refresh_token: string };
type Actor = { id: string; person: string; native: number };
type Config = {
  api: string;
  anon: string;
  trip: string;
  family: string;
  expenses: string[];
  owner: Actor;
  reviewer: Actor;
  owner_session: Tokens;
  successor_session: Tokens;
  reviewer_session: Tokens;
};
const path = process.env.FAMILY_PLANNING_DELETE_WORKSPACE_LIVE_CONFIG;
it.skipIf(!path)(
  'qualified host retains real removals and review decisions, recovers cold, and publishes only a fresh scoped financial read',
  async () => {
    if (!path || !path.startsWith('/private/tmp/family-removal-workspace301-'))
      throw Error('Owned fixture configuration required');
    const c = JSON.parse(readFileSync(path, 'utf8')) as Config;
    expect(c.api).toBe('http://127.0.0.1:58071');
    provider.source = c.api;
    let sdk: SupabaseClient,
      actor: Actor,
      fixture: Awaited<ReturnType<typeof familyImportFixture>> | undefined,
      drop = '';
    const calls: string[] = [],
      published: ExpenseFxSnapshot[] = [];
    const http = async (input: RequestInfo | URL, opts: RequestInit = {}) => {
      const u = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
      expect(u.origin).toBe(c.api);
      expect(
        u.pathname.startsWith('/auth/v1/') || u.pathname.startsWith('/rest/v1/rpc/') || u.pathname === '/rest/v1/trips'
      ).toBe(true);
      if (opts.body != null && typeof opts.body !== 'string') throw Error('String SDK body required');
      const body = typeof opts.body === 'string' ? opts.body : undefined;
      const result = await new Promise<{ status: number; body: Buffer }>((resolve, reject) => {
        const q = request(
          u,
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
      calls.push(u.pathname);
      if (drop && u.pathname.endsWith('/' + drop)) {
        drop = '';
        expect(result.status).toBe(200);
        throw Error('Actual committed reply interrupted');
      }
      return new Response(result.body.length ? new Uint8Array(result.body).buffer : null, {
        status: result.status,
        headers: { 'content-type': 'application/json' },
      });
    };
    const accountSdk = (name: string) =>
      createClient(c.api, c.anon, {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
          detectSessionInUrl: false,
          storageKey: name + '-' + randomUUID(),
        },
        global: { fetch: http },
      });
    const repository = () => {
      if (!fixture) throw Error('Repository required');
      return fixture.repo;
    };
    const mount = async (tokens: Tokens, identity: Actor) => {
      sdk = accountSdk('removal-workspace');
      provider.client = sdk;
      expect((await sdk.auth.setSession(tokens)).error).toBeNull();
      expect((await stayAuthIdentity()).user_id).toBe(identity.id);
      actor = identity;
      const owner = {
        format: 'family.native-owner.v1' as const,
        source: c.api,
        native_user: identity.native,
        user_id: identity.id,
        person_id: identity.person,
        family_id: c.family,
      };
      if (fixture) await fixture.switchTo(owner);
      else fixture = await familyImportFixture(owner);
      repository().clear();
      const native = (await repository().views()).ids.register('trip', c.trip);
      useTripStore.setState({ trip: { id: native } as never });
      vi.spyOn(repository(), 'tripHeader').mockImplementation(async (id) => {
        const r = await sdk.from('trips').select('id,family_id').eq('id', String(id));
        if (r.error) throw r.error;
        if (!r.data || r.data.length !== 1) throw Error('One current Trip header required');
        expect(r.data[0].family_id).toBe(c.family);
        return r.data[0] as never;
      });
    };
    const open = (recover = false) => {
      let visible = true;
      return createAuthenticatedExpensePlanningDeleteWorkspace(
        repository(),
        {
          source: () => provider.source,
          disposed: () => !visible,
          recovery: recover ? { current: () => visible } : undefined,
          canDispatch: () => true,
          beforeRetain: async () => {
            expect((await stayAuthIdentity()).user_id).toBe(actor.id);
          },
          prepareCurrent: async (current, _outcome, guard) => {
            await guard.check();
            return {
              publish: () => {
                published.push(current);
              },
              complete: () => {
                if (recover) visible = false;
              },
              discard: async () => {
                published.pop();
              },
            };
          },
        },
        c.trip
      );
    };
    const cold = async () => {
      currentOfflineDatabase().close();
      detachOfflineDatabase();
      await reopenForUser(actor.native);
      repository().clear();
      (await repository().views()).ids.register('trip', c.trip);
      useTripStore.setState({ trip: null });
      return open(true);
    };
    const writeCalls = () =>
      calls.filter(
        (n) => n.endsWith('/save_family_expense_fx_delete_v2') || n.endsWith('/review_family_expense_fx_delete_v2')
      ).length;
    try {
      installTestLocks();
      Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
      vi.stubEnv('VITE_SUPABASE_URL', c.api);
      vi.stubEnv('VITE_FAMILY_EXPENSE_READ_QUALIFICATION', 'local-v5');
      for (const key of ['VITE_FAMILY_EXPENSE_COMMAND_QUALIFICATION', 'VITE_FAMILY_EXPENSE_FX_RECOVERY_QUALIFICATION'])
        vi.stubEnv(key, 'local-original-v1');
      vi.stubEnv('VITE_FAMILY_EXPENSE_PLANNING_DELETE_QUALIFICATION', 'local-journal-v2');
      vi.stubEnv('VITE_FAMILY_EXPENSE_PLANNING_DELETE_WORKSPACE_QUALIFICATION', 'local-workspace-v2');
      await mount(c.owner_session, c.owner);
      let work = await open();
      expect(await work.entries()).toEqual([]);
      const observed = await work.observe(c.expenses[0]);
      expect(observed.planning.desired).toEqual({
        format: 'family.expense-planning-desired.v1',
        person_count: 2,
        day_count: 3,
      });
      expect(observed.money.state?.total_minor).toBe('9007199254740993');
      const e = await work.prepareRemoval(observed, { operation_id: randomUUID(), publication: 'direct' }),
        original = structuredClone(e.row.body);
      drop = 'save_family_expense_fx_delete_v2';
      await expect(work.submit(e)).rejects.toBeDefined();
      work = await cold();
      const attempted = (await work.entries()).find((x) => x.id === e.id);
      if (!attempted) throw Error('Attempted original required');
      expect(checkedExpensePlanningDeleteEntry(attempted).phase).toBe('attempted');
      expect(attempted.row.body).toEqual(original);
      const done = await work.inspect(attempted);
      expect(done.state).toBe('committed');
      expect(writeCalls()).toBe(1);
      expect(published).toHaveLength(0);
      const confirmed = await work.confirm(done);
      expect(confirmed.current.entries.some((x) => x.state.id === c.expenses[0])).toBe(false);
      expect(published).toHaveLength(1);
      const selected = (await repository().views()).ids.register('trip', c.trip);
      useTripStore.setState({ trip: { id: selected } as never });
      work = await open();
      const propose = await work.prepareRemoval(await work.observe(c.expenses[1]), {
          operation_id: randomUUID(),
          publication: 'propose',
        }),
        proposed = await work.submit(propose),
        pp = checkedExpensePlanningDeleteEntry(proposed).outcome?.acknowledgement?.proposal_id;
      if (!pp) throw Error('Proposal required');
      await work.confirm(proposed);
      const own = await work.proposal(pp);
      expect(own.can_withdraw).toBe(true);
      const withdrawal = await work.prepareReview(own, {
          operation_id: randomUUID(),
          decision: 'withdraw',
          note: null,
        }),
        withdrawn = await work.submit(withdrawal);
      expect(checkedExpensePlanningDeleteEntry(withdrawn).outcome?.acknowledgement?.removed).toBe(false);
      await work.confirm(withdrawn);
      const another = await work.prepareRemoval(await work.observe(c.expenses[2]), {
          operation_id: randomUUID(),
          publication: 'propose',
        }),
        proposedOther = await work.submit(another),
        proposalId = checkedExpensePlanningDeleteEntry(proposedOther).outcome?.acknowledgement?.proposal_id;
      if (!proposalId) throw Error('Review proposal required');
      work.close();
      await mount(c.reviewer_session, c.reviewer);
      work = await open();
      expect((await work.proposals()).proposals.some((x) => x.proposal_id === proposalId)).toBe(true);
      const detail = await work.proposal(proposalId);
      expect(detail.can_review).toBe(true);
      expect(detail.context.planning.desired.day_count).toBe(3);
      const decision = await work.prepareReview(detail, {
        operation_id: randomUUID(),
        decision: 'approve',
        note: 'Synthetic approved original',
      });
      drop = 'review_family_expense_fx_delete_v2';
      await expect(work.submit(decision)).rejects.toBeDefined();
      work = await cold();
      const retained = (await work.entries()).find((x) => x.id === decision.id);
      if (!retained) throw Error('Retained decision required');
      const approved = await work.inspect(retained);
      expect(checkedExpensePlanningDeleteEntry(approved).outcome?.acknowledgement?.removed).toBe(true);
      await work.confirm(approved);
      await mount(c.owner_session, c.owner);
      work = await open();
      const stopped = await work.prepareRemoval(await work.observe(c.expenses[1]), {
        operation_id: randomUUID(),
        publication: 'direct',
      });
      work.close();
      await mount(c.successor_session, c.owner);
      work = await open();
      expect(await work.inspect(stopped)).toEqual(stopped);
      await expect(work.submit(stopped)).rejects.toBeDefined();
      const cancelled = await work.cancel(stopped);
      expect(cancelled.state).toBe('cancelled');
      await work.confirm(cancelled);
      expect(writeCalls()).toBe(5);
      const cache = await sdk.auth.getSession();
      expect(cache.data.session?.access_token).toBeTruthy();
      const revoker = accountSdk('separate-revoker');
      expect((await revoker.auth.setSession(c.owner_session)).error).toBeNull();
      expect((await revoker.auth.signOut({ scope: 'global' })).error).toBeNull();
      expect((await sdk.auth.getSession()).data.session?.access_token).toBe(cache.data.session?.access_token);
      await expect(work.proposals()).rejects.toBeDefined();
      expect((await work.entries()).some((x) => x.id === cancelled.id)).toBe(true);
      expect(writeCalls()).toBe(5);
    } finally {
      if (fixture) await fixture.close();
      useTripStore.setState({ trip: null });
      vi.unstubAllEnvs();
      vi.restoreAllMocks();
      provider.client = null;
    }
  },
  120000
);
