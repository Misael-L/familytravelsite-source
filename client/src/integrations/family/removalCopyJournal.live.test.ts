import type { ExpenseScope } from '@family/backend/lib/costs/expenseContract';
import { createRemovalCopyClient, prepareRemovalCopyOriginal } from '@family/backend/lib/costs/removalCopy';
import { createRemovalCopyCancellationClient } from '@family/backend/lib/costs/removalCopyCancellation';
import {
  createRemovalCopyCancellationRpc,
  removalCopyCancellationPort,
} from '@family/backend/supabase/removalCopyCancellationRpc';
import { createRemovalCopyRpc, removalCopyPort } from '@family/backend/supabase/removalCopyRpc';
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
import { checkedRemovalCopyEntry, readRemovalCopyJournal } from './removalCopyJournal';
import { createRemovalCopyRecovery } from './removalCopyRecovery';
const provider = vi.hoisted(() => ({ source: '', client: null as SupabaseClient | null }));
vi.mock('@family/backend/supabase/client', () => ({ getSupabaseBrowserClient: () => provider.client }));
vi.mock('@family/backend/supabase/env', () => ({ getSupabaseUrl: () => provider.source }));
type Tokens = { access_token: string; refresh_token: string };
type Config = {
  api: string;
  anon: string;
  trip: string;
  family: string;
  person: string;
  owner_session: Tokens;
  successor_session: Tokens;
};
const configPath = process.env.FAMILY_REMOVAL_COPY_JOURNAL_LIVE_CONFIG;
it.skipIf(!configPath)(
  'recovers actual copy and cancellation originals through cold journal reopening',
  async () => {
    if (!configPath) throw Error('Owned local configuration required');
    expect(configPath.startsWith('/private/tmp/family-removal-copy-journal301-')).toBe(true);
    const c = JSON.parse(readFileSync(configPath, 'utf8')) as Config;
    expect(c.api).toBe('http://127.0.0.1:58071');
    provider.source = c.api;
    let scope: ExpenseScope,
      drop = false,
      dropCancel = false,
      dropBeforeSend = false;
    const calls: string[] = [];
    const http = async (input: RequestInfo | URL, opts: RequestInit = {}) => {
      const u = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
      expect(u.origin).toBe(c.api);
      expect(u.pathname.startsWith('/rest/v1/rpc/') || u.pathname.startsWith('/auth/v1/')).toBe(true);
      if (opts.body != null && typeof opts.body !== 'string') throw Error('Only string SDK bodies admitted');
      const body = typeof opts.body === 'string' ? opts.body : undefined;
      if (dropBeforeSend && u.pathname.endsWith('/copy_family_trip_with_removal_history_v2')) {
        dropBeforeSend = false;
        throw Error('Transport interrupted before server');
      }
      const r = await new Promise<{ status: number; body: Buffer }>((resolve, reject) => {
        const q = request(
          u,
          {
            method: opts.method || 'GET',
            headers: {
              ...Object.fromEntries(new Headers(opts.headers).entries()),
              ...(body ? { 'content-length': String(Buffer.byteLength(body)) } : {}),
            },
          },
          (res) => {
            const status = res.statusCode;
            if (typeof status !== 'number') return reject(Error('HTTP status required'));
            const chunks: Buffer[] = [];
            res.on('data', (b) => chunks.push(b));
            res.on('end', () => resolve({ status, body: Buffer.concat(chunks) }));
          }
        );
        q.on('error', reject);
        if (body) q.write(body);
        q.end();
      });
      calls.push(u.pathname);
      if (drop && u.pathname.endsWith('/copy_family_trip_with_removal_history_v2')) {
        drop = false;
        expect(r.status).toBe(200);
        throw Error('Synthetic reply loss after actual copy commit');
      }
      if (
        dropCancel &&
        u.pathname.endsWith('/get_family_trip_removal_copy_outcome_v3') &&
        body &&
        JSON.parse(body).p_cancel === true
      ) {
        dropCancel = false;
        expect(r.status).toBe(200);
        expect(JSON.parse(r.body.toString()).status).toBe('cancelled');
        throw Error('Lost actual cancellation reply');
      }
      return new Response(r.body.length ? new Uint8Array(r.body).buffer : null, {
        status: r.status,
        headers: { 'content-type': 'application/json' },
      });
    };
    const mount = async (tokens: Tokens) => {
      const sdk = createClient(c.api, c.anon, {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
          detectSessionInUrl: false,
          storageKey: 'removal-copy301-' + randomUUID(),
        },
        global: { fetch: http },
      });
      provider.client = sdk;
      expect((await sdk.auth.setSession(tokens)).error).toBeNull();
      const auth = await stayAuthIdentity();
      scope = {
        version: 1,
        layer: 'published',
        trip_id: c.trip,
        family_id: c.family,
        user_id: auth.user_id,
        person_id: c.person,
        session_id: auth.session_id,
      };
      return sdk;
    };
    await mount(c.owner_session);
    const owner = {
      surface: 'web' as const,
      source: () => provider.source,
      scope: () => scope,
      assertCurrent() {
        expect(provider.source).toBe(c.api);
      },
    };
    const client = createRemovalCopyClient(removalCopyPort(createRemovalCopyRpc()), owner),
      recovery = createRemovalCopyCancellationClient(
        removalCopyCancellationPort(createRemovalCopyCancellationRpc()),
        owner
      );
    let fixture: Awaited<ReturnType<typeof familyImportFixture>> | undefined;
    const native = 39;
    const sourceOwner = {
      format: 'family.native-owner.v1' as const,
      source: c.api,
      native_user: 301210,
      user_id: scope.user_id,
      person_id: scope.person_id,
      family_id: scope.family_id,
    };
    const assertCurrent = () => {
      expect(provider.source).toBe(c.api);
    };
    const fence = async () => {
      const auth = await stayAuthIdentity();
      expect(auth.user_id).toBe(scope.user_id);
      expect(auth.session_id).toBe(scope.session_id);
    };
    const open = () =>
      createRemovalCopyRecovery(
        captureWriteSession(),
        scope,
        native,
        { save: client.save, ...recovery },
        {
          assertCurrent,
          currentScope: () => scope,
          canDispatch: () => true,
          fence,
          beforeSend: async () => {
            expect((await client.writeContext(c.trip)).context.scope).toEqual(scope);
          },
        }
      );
    const cold = async () => {
      currentOfflineDatabase().close();
      detachOfflineDatabase();
      await reopenForUser(sourceOwner.native_user);
      return open();
    };
    const fresh = async (title: string) =>
      prepareRemovalCopyOriginal({
        source_url: c.api,
        operation_id: randomUUID(),
        title,
        write_context: await client.writeContext(c.trip),
      });
    const entry = async (id: string) => {
      const e = (await readRemovalCopyJournal(captureWriteSession())).entries.find((e) => e.id === id);
      if (!e) throw Error('Journal missing');
      return e;
    };
    const copies = () => calls.filter((n) => n.endsWith('/copy_family_trip_with_removal_history_v2')).length;
    try {
      installTestLocks();
      Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
      vi.stubEnv('VITE_SUPABASE_URL', c.api);
      vi.stubEnv('VITE_FAMILY_EXPENSE_READ_QUALIFICATION', 'local-v5');
      for (const name of ['VITE_FAMILY_EXPENSE_COMMAND_QUALIFICATION', 'VITE_FAMILY_EXPENSE_FX_RECOVERY_QUALIFICATION'])
        vi.stubEnv(name, 'local-original-v1');
      vi.stubEnv('VITE_FAMILY_REMOVAL_COPY_JOURNAL_QUALIFICATION', 'local-journal-v2');
      fixture = await familyImportFixture(sourceOwner);
      let work = open();
      const original = await fresh('Actual durable lost reply'),
        before = JSON.stringify(original),
        prepared = await work.retain(original);
      drop = true;
      await expect(work.submit(prepared)).rejects.toBeDefined();
      expect(checkedRemovalCopyEntry(await entry(prepared.id)).phase).toBe('attempted');
      expect(copies()).toBe(1);
      work = await cold();
      const observed = calls.length;
      expect((await work.entries())[0].row.body).toEqual(original);
      expect(calls).toHaveLength(observed);
      const committed = await work.inspect(await entry(prepared.id));
      expect(committed.state).toBe('committed');
      expect(copies()).toBe(1);
      expect(JSON.stringify(original)).toBe(before);
      await expect(work.submit(committed)).rejects.toBeDefined();
      const unsent = await fresh('Actual durable lost cancellation'),
        stop = await work.retain(unsent);
      dropCancel = true;
      await expect(work.cancel(stop)).rejects.toBeDefined();
      expect(checkedRemovalCopyEntry(await entry(stop.id)).phase).toBe('cancellation_pending');
      work = await cold();
      const stopping = await entry(stop.id);
      await expect(work.submit(stopping)).rejects.toBeDefined();
      expect((await work.inspect(stopping)).state).toBe('cancelled');
      expect(copies()).toBe(1);
      const uncertain = await fresh('Actual unknown operation retained'),
        pending = await work.retain(uncertain);
      dropBeforeSend = true;
      await expect(work.submit(pending)).rejects.toBeDefined();
      work = await cold();
      const attempted = await entry(pending.id);
      expect(await work.inspect(attempted)).toEqual(attempted);
      await expect(work.submit(attempted)).rejects.toBeDefined();
      expect((await work.cancel(attempted)).state).toBe('cancelled');
      expect(copies()).toBe(1);
      const old = await fresh('Actual successor cancellation'),
        oldEntry = await work.retain(old);
      await mount(c.successor_session);
      expect(scope.session_id).not.toBe(old.command.scope.session_id);
      work = await cold();
      expect(await work.inspect(oldEntry)).toEqual(oldEntry);
      await expect(work.submit(oldEntry)).rejects.toBeDefined();
      expect((await work.cancel(oldEntry)).state).toBe('cancelled');
      expect(copies()).toBe(1);
      expect(await offlineDb.mutationQueue.count()).toBe(0);
      work = await cold();
      expect((await work.entries()).map((e) => e.state).sort()).toEqual([
        'cancelled',
        'cancelled',
        'cancelled',
        'committed',
      ]);
      const archived = await prepareOriginalWorkExport();
      try {
        expect(await archived.blob.text()).toContain('family.original-command-archive.v24');
      } finally {
        archived.dispose();
      }
      expect(copies()).toBe(1);
    } finally {
      if (fixture) await fixture.close();
      vi.unstubAllEnvs();
      vi.restoreAllMocks();
      provider.client = null;
    }
  },
  120000
);
