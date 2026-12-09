import {
  createExpensePlanningDeleteCommandClient,
  prepareExpensePlanningDeleteReviewOriginal,
} from '@family/backend/lib/costs/expensePlanningDeleteCommand';
import { prepareExpensePlanningDeleteOriginal } from '@family/backend/lib/costs/expensePlanningDeleteContext';
import {
  createExpensePlanningDeleteCommandRpc,
  expensePlanningDeleteCommandPort,
} from '@family/backend/supabase/expensePlanningDeleteCommandRpc';
import { stayAuthIdentity } from '@family/backend/supabase/stayRpc';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import 'fake-indexeddb/auto';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { request } from 'node:http';
import { expect, it, vi } from 'vitest';
import { familyImportFixture } from '../../../tests/helpers/familyImport';
import { installTestLocks } from '../../../tests/helpers/webLocks';
import { currentOfflineDatabase, detachOfflineDatabase, offlineDb, reopenForUser } from '../../db/offlineDb';
import { prepareOriginalWorkExport } from '../../sync/originalWorkExport';
import { captureWriteSession } from '../../sync/writeSession';
import { checkedExpensePlanningDeleteEntry, readExpensePlanningDeleteJournal } from './expensePlanningDeleteJournal';
import { createExpensePlanningDeleteRecovery } from './expensePlanningDeleteRecovery';
const provider = vi.hoisted(() => ({ source: '', client: null as any }));
vi.mock('@family/backend/supabase/client', () => ({ getSupabaseBrowserClient: () => provider.client }));
vi.mock('@family/backend/supabase/env', () => ({ getSupabaseUrl: () => provider.source }));
const configPath = process.env.FAMILY_PLANNING_DELETE_JOURNAL_LIVE_CONFIG;
it.skipIf(!configPath)(
  'recovers actual committed removals, reviews and cancellation from cold journals',
  async () => {
    expect(configPath!.startsWith('/private/tmp/family-planning-delete-journal296-')).toBe(true);
    const c = JSON.parse(readFileSync(configPath!, 'utf8'));
    expect(c.api).toBe('http://127.0.0.1:58071');
    provider.source = c.api;
    let sdk: SupabaseClient,
      scope: any,
      sourceOwner: any,
      fixture: Awaited<ReturnType<typeof familyImportFixture>> | undefined,
      work: ReturnType<typeof createExpensePlanningDeleteRecovery>,
      drop = '',
      active = true;
    const calls: string[] = [];
    const removalReplies: { status: number; body: string }[] = [];
    const http = async (url: any, opts: any = {}) => {
      const u = new URL(typeof url === 'string' ? url : url.url || String(url));
      expect(u.origin).toBe(c.api);
      expect(u.pathname.startsWith('/rest/v1/rpc/') || u.pathname === '/auth/v1/user').toBe(true);
      if (opts.body !== undefined) expect(typeof opts.body).toBe('string');
      const result = await new Promise<{ status: number; body: string }>((resolve, reject) => {
        const q = request(
          u,
          {
            method: opts.method || 'GET',
            headers: {
              ...Object.fromEntries(new Headers(opts.headers).entries()),
              ...(opts.body ? { 'content-length': String(Buffer.byteLength(opts.body)) } : {}),
            },
          },
          (r) => {
            const chunks: Buffer[] = [];
            r.on('data', (b) => chunks.push(b));
            r.on('end', () => resolve({ status: r.statusCode!, body: Buffer.concat(chunks).toString() }));
          }
        );
        q.on('error', reject);
        if (opts.body) q.write(opts.body);
        q.end();
      });
      const name = u.pathname.split('/').pop()!;
      calls.push(name);
      if (name === 'save_family_expense_fx_delete_v2') removalReplies.push(result);
      if (['save_family_expense_fx_delete_v2', 'review_family_expense_fx_delete_v2'].includes(name))
        expect(
          checkedExpensePlanningDeleteEntry(
            (await readExpensePlanningDeleteJournal(captureWriteSession())).entries.find(
              (e) => e.id === JSON.parse(opts.body).p_command.operation_id
            )!
          ).phase
        ).toBe('attempted');
      if (name === drop) {
        drop = '';
        expect(result.status).toBe(200);
        throw Error('Synthetic actual HTTP reply lost after commit');
      }
      return new Response(result.body || null, {
        status: result.status,
        headers: { 'content-type': 'application/json' },
      });
    };
    const rpc = async (name: string, args: any) => {
      const r = await sdk.rpc(name, args);
      if (r.error) throw r.error;
      return r.data as any;
    };
    const scopeFor = async (identity: any) => ({
      version: 1,
      layer: 'published',
      trip_id: c.trip,
      family_id: c.family,
      user_id: identity.id,
      person_id: identity.person,
      session_id: (await stayAuthIdentity()).session_id,
    });
    const mount = async (session: any, identity: any) => {
      sdk = createClient(c.api, c.anon, {
        auth: {
          autoRefreshToken: false,
          persistSession: false,
          detectSessionInUrl: false,
          storageKey: 'removal-journal-' + identity.id + '-' + randomUUID(),
        },
        global: { fetch: http },
      });
      provider.client = sdk;
      const r = await sdk.auth.setSession(session);
      expect(r.error).toBeNull();
      expect((await sdk.auth.getUser()).data.user!.id).toBe(identity.id);
      scope = await scopeFor(identity);
      sourceOwner = {
        format: 'family.native-owner.v1',
        source: c.api,
        native_user: 296410,
        user_id: identity.id,
        person_id: identity.person,
        family_id: c.family,
      };
      if (fixture) await fixture.switchTo(sourceOwner);
      else fixture = await familyImportFixture(sourceOwner);
      return open();
    };
    const open = () => {
      const typed = createExpensePlanningDeleteCommandClient(
        expensePlanningDeleteCommandPort(createExpensePlanningDeleteCommandRpc()),
        {
          source: () => c.api,
          scope: () => scope,
          surface: 'web',
          assertCurrent() {
            expect(active).toBe(true);
          },
        }
      );
      const opening = { ...scope };
      return createExpensePlanningDeleteRecovery(captureWriteSession(), opening, 48, typed, {
        assertCurrent() {
          expect(active).toBe(true);
        },
        canDispatch: () => true,
        fence: async () => {
          expect(await stayAuthIdentity()).toEqual({ user_id: opening.user_id, session_id: opening.session_id });
        },
        beforeSend: async () => {
          expect((await sdk.auth.getUser()).data.user!.id).toBe(opening.user_id);
        },
      });
    };
    const cold = async () => {
      currentOfflineDatabase().close();
      detachOfflineDatabase();
      await reopenForUser(sourceOwner.native_user);
      return open();
    };
    const prepare = async (eid: string, publication: 'direct' | 'propose' = 'direct') =>
      prepareExpensePlanningDeleteOriginal({
        source_url: c.api,
        operation_id: randomUUID(),
        publication,
        context: await rpc('get_family_expense_fx_delete_context_v2', { p_trip_id: c.trip, p_expense_id: eid }),
      });
    const currentEntry = async (id: string) =>
      (await readExpensePlanningDeleteJournal(captureWriteSession())).entries.find((e) => e.id === id)!;
    installTestLocks();
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
    vi.stubEnv('VITE_SUPABASE_URL', c.api);
    vi.stubEnv('VITE_FAMILY_EXPENSE_READ_QUALIFICATION', 'local-v5');
    for (const n of ['VITE_FAMILY_EXPENSE_COMMAND_QUALIFICATION', 'VITE_FAMILY_EXPENSE_FX_RECOVERY_QUALIFICATION'])
      vi.stubEnv(n, 'local-original-v1');
    vi.stubEnv('VITE_FAMILY_EXPENSE_PLANNING_DELETE_QUALIFICATION', 'local-journal-v2');
    try {
      work = await mount(c.owner_session, c.owner);
      const p = await prepare(c.expenses[0]),
        e = await work.retain(p),
        bytes = JSON.stringify(e.row.body);
      drop = 'save_family_expense_fx_delete_v2';
      await expect(work.submit(e)).rejects.toThrow();
      let saved = await currentEntry(e.id);
      expect(checkedExpensePlanningDeleteEntry(saved).phase).toBe('attempted');
      work = await cold();
      work = await mount(c.successor_session, c.owner);
      expect(JSON.stringify((await currentEntry(e.id)).row.body)).toBe(bytes);
      const sent = calls.filter((n) => n === 'save_family_expense_fx_delete_v2').length;
      await expect(work.submit(saved)).rejects.toThrow();
      expect(calls.filter((n) => n === 'save_family_expense_fx_delete_v2')).toHaveLength(sent);
      const recovered = await work.inspect(saved);
      expect(recovered.state).toBe('committed');
      expect(await offlineDb.mutationQueue.count()).toBe(0);
      const stopped = await work.retain(await prepare(c.expenses[1]));
      drop = 'get_family_expense_fx_delete_outcome_v2';
      await expect(work.cancel(stopped)).rejects.toThrow();
      saved = await currentEntry(stopped.id);
      expect(checkedExpensePlanningDeleteEntry(saved).phase).toBe('cancellation_pending');
      work = await cold();
      expect((await work.inspect(saved)).state).toBe('cancelled');
      const proposed = await work.retain(await prepare(c.expenses[2], 'propose')),
        proposal = await work.submit(proposed),
        proposalId = (checkedExpensePlanningDeleteEntry(proposal).outcome!.acknowledgement as any).proposal_id;
      expect(proposal.state).toBe('proposed');
      work = await mount(c.reviewer_session, c.reviewer);
      const read = createExpensePlanningDeleteCommandClient(
        expensePlanningDeleteCommandPort(createExpensePlanningDeleteCommandRpc()),
        { source: () => c.api, scope: () => scope, surface: 'web', assertCurrent() {} }
      );
      const detail = await read.proposal({ trip_id: c.trip, proposal_id: proposalId });
      const review = prepareExpensePlanningDeleteReviewOriginal({
          source_url: c.api,
          operation_id: randomUUID(),
          proposal: detail,
          decision: 'approve',
          note: null,
        }),
        decision = await work.retain(review);
      drop = 'review_family_expense_fx_delete_v2';
      await expect(work.submit(decision)).rejects.toThrow();
      work = await cold();
      expect((await work.inspect(await currentEntry(decision.id))).state).toBe('committed');
      const exported = await prepareOriginalWorkExport();
      try {
        expect(await exported.blob.text()).toContain('family.original-command-archive.v23');
      } finally {
        exported.dispose();
      }
      work = await mount(c.successor_session, c.owner);
      const stale = await work.retain(await prepare(c.expenses[3])),
        old = JSON.stringify(stale.row.body),
        desired = { format: 'family.expense-planning-desired.v1', person_count: 4, day_count: 5 };
      const context = (
        await rpc('get_family_expense_planning_write_context_v1', {
          p_trip_id: c.trip,
          p_expense_id: c.expenses[3],
          p_desired: desired,
        })
      ).context;
      await rpc('save_family_expense_planning_command_v1', {
        p_command: {
          format: 'family.expense-planning-command.v1',
          operation_id: randomUUID(),
          expense_id: c.expenses[3],
          scope: context.money.scope,
          context,
        },
      });
      await expect(work.submit(stale)).rejects.toThrow();
      saved = await currentEntry(stale.id);
      expect(JSON.stringify(saved.row.body)).toBe(old);
      expect(checkedExpensePlanningDeleteEntry(await work.inspect(saved)).phase).toBe('attempted');
      expect((await work.cancel(saved)).state).toBe('cancelled');
      expect(calls.filter((n) => n === 'save_family_expense_fx_delete_v2')).toHaveLength(3);
      expect(removalReplies.map((r) => r.status)).toEqual([200, 200, 409]);
      expect(JSON.parse(removalReplies[2].body).code).toBe('PT409');
      expect(calls.filter((n) => n === 'review_family_expense_fx_delete_v2')).toHaveLength(1);
      expect(await offlineDb.mutationQueue.count()).toBe(0);
    } finally {
      active = false;
      if (fixture) await fixture.close();
      vi.unstubAllEnvs();
    }
  },
  120000
);
