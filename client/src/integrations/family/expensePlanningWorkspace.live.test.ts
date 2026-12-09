import 'fake-indexeddb/auto';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { request } from 'node:http';
import { expect, it, vi } from 'vitest';
import { familyImportFixture } from '../../../tests/helpers/familyImport';
import { installTestLocks } from '../../../tests/helpers/webLocks';
import { currentOfflineDatabase, detachOfflineDatabase, offlineDb, reopenForUser } from '../../db/offlineDb';
import { createAuthenticatedExpensePlanningWorkspace } from './authenticatedExpensePlanningWorkspace';
import { checkedExpensePlanningEntry } from './expensePlanningJournal';
const state = vi.hoisted(() => ({
  api: '',
  auth: async () => ({ user_id: '', session_id: '' }),
  client: {} as { rpc: (name: string, args: unknown) => Promise<any> },
}));
vi.mock('@family/backend/supabase/client', () => ({ getSupabaseBrowserClient: () => state.client }));
vi.mock('@family/backend/supabase/env', () => ({ getSupabaseUrl: () => state.api }));
vi.mock('@family/backend/supabase/stayRpc', async (load) => ({
  ...(await load<object>()),
  stayAuthIdentity: () => state.auth(),
}));
vi.mock('../../native/platform', () => ({ isNativeApp: () => false }));
it.skipIf(!process.env.FAMILY_EXPENSE_PLANNING_LIVE_CONFIG)(
  'cold planning-count recovery against nonce-owned GoTrue/PostgREST',
  async () => {
    const c = JSON.parse(readFileSync(process.env.FAMILY_EXPENSE_PLANNING_LIVE_CONFIG!, 'utf8'));
    state.api = c.api;
    let token = c.token;
    const api = async (path: string, body?: unknown) =>
      new Promise<{ status: number; data: any }>((resolve, reject) => {
        const u = new URL(path, state.api);
        expect(['127.0.0.1', 'localhost']).toContain(u.hostname);
        const payload = body === undefined ? undefined : JSON.stringify(body);
        const req = request(
          u,
          {
            method: body === undefined ? 'GET' : 'POST',
            headers: {
              apikey: c.anon,
              Authorization: 'Bearer ' + token,
              ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {}),
            },
          },
          (res) => {
            const chunks: Buffer[] = [];
            res.on('data', (b) => chunks.push(b));
            res.on('end', () => {
              const text = Buffer.concat(chunks).toString();
              resolve({ status: res.statusCode!, data: text ? JSON.parse(text) : null });
            });
          }
        );
        req.on('error', reject);
        if (payload) req.write(payload);
        req.end();
      });
    state.auth = async () => {
      const user = await api('/auth/v1/user');
      expect(user.status).toBe(200);
      const claims = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString());
      expect(user.data.id).toBe(c.user_id);
      return { user_id: user.data.id, session_id: claims.session_id };
    };
    let lose: 'save' | 'cancel' | undefined;
    const calls: string[] = [];
    state.client = {
      rpc: async (name, args: any) => {
        calls.push(name);
        const res = await api('/rest/v1/rpc/' + name, args);
        if (lose === 'save' && name === 'save_family_expense_planning_command_v1') {
          lose = undefined;
          expect(res.status, JSON.stringify(res.data)).toBe(200);
          throw Error('Lost committed planning response');
        }
        if (lose === 'cancel' && name === 'get_family_expense_planning_outcome_v1' && args.p_cancel) {
          lose = undefined;
          expect(res.status, JSON.stringify(res.data)).toBe(200);
          throw Error('Lost cancelled response');
        }
        return res.status === 200 ? { data: res.data, error: null } : { data: null, error: res.data };
      },
    };
    installTestLocks();
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
    for (const n of [
      'VITE_FAMILY_EXPENSE_COMMAND_QUALIFICATION',
      'VITE_FAMILY_EXPENSE_FX_RECOVERY_QUALIFICATION',
      'VITE_FAMILY_EXPENSE_PLANNING_QUALIFICATION',
    ])
      vi.stubEnv(n, 'local-original-v1');
    vi.stubEnv('VITE_FAMILY_EXPENSE_READ_QUALIFICATION', 'local-v5');
    const fixture = await familyImportFixture({
      format: 'family.native-owner.v1',
      source: state.api,
      native_user: 296401,
      user_id: c.user_id,
      person_id: c.person_id,
      family_id: c.family_id,
    });
    try {
      vi.spyOn(fixture.repo, 'tripHeader').mockImplementation(async (id) => {
        const res = await api('/rest/v1/trips?id=eq.' + String(id) + '&select=id,family_id');
        expect(res.status, JSON.stringify(res.data)).toBe(200);
        expect(res.data).toHaveLength(1);
        return res.data[0];
      });
      const env = { source: () => state.api, disposed: () => false, canDispatch: () => true },
        open = () => createAuthenticatedExpensePlanningWorkspace(fixture.repo, env, c.trip_id);
      const cold = async () => {
        currentOfflineDatabase().close();
        detachOfflineDatabase();
        await reopenForUser(296401);
        fixture.repo.clear();
        return open();
      };
      let workspace = await open();
      expect(calls).toEqual([]);
      const desired = (persons: number | null, days: number | null) => ({
        format: 'family.expense-planning-desired.v1' as const,
        person_count: persons,
        day_count: days,
      });
      const args = (persons: number | null, days: number | null) => ({
        operation_id: randomUUID(),
        expense_id: c.expense_id,
        desired: desired(persons, days),
      });
      const loaded = await workspace.readCurrent(c.expense_id);
      expect(loaded.planning.desired).toEqual(desired(null, null));
      let e = await workspace.prepare({ ...args(2, 3), expected_context: loaded });
      const before = structuredClone(e.row);
      lose = 'save';
      await expect(workspace.submit(e)).rejects.toThrow('Lost committed');
      workspace = await cold();
      e = (await workspace.entries())[0];
      expect(checkedExpensePlanningEntry(e).phase).toBe('attempted');
      const recovered = await workspace.inspect(e);
      expect(checkedExpensePlanningEntry(recovered).phase).toBe('committed');
      expect(recovered.row).toEqual(before);
      expect(calls.filter((n) => n === 'save_family_expense_planning_command_v1')).toHaveLength(1);
      const published = vi.fn();
      await workspace.confirm(recovered, published);
      expect(published).toHaveBeenCalledOnce();
      expect(published.mock.calls[0][0].planning.desired).toEqual(desired(2, 3));
      expect(published.mock.calls[0][0].money.state.total_minor).toBe('9007199254740993');
      const stop = await workspace.prepare(args(null, 4));
      lose = 'cancel';
      await expect(workspace.cancel(stop)).rejects.toThrow('Lost cancelled');
      workspace = await cold();
      const held = (await workspace.entries()).find((x) => x.id === stop.id)!;
      expect(checkedExpensePlanningEntry(held).phase).toBe('cancellation_pending');
      await expect(workspace.retry(held)).rejects.toThrow();
      expect(checkedExpensePlanningEntry(await workspace.inspect(held)).phase).toBe('cancelled');
      const old = await workspace.prepare(args(4, null));
      token = c.successor_token;
      workspace = await cold();
      const retained = (await workspace.entries()).find((x) => x.id === old.id)!;
      await expect(workspace.submit(retained)).rejects.toThrow();
      expect(checkedExpensePlanningEntry(await workspace.cancel(retained)).phase).toBe('cancelled');
      const stale = await workspace.prepare(args(5, 9));
      // An independently authenticated second caller changes the live observation.
      const q = { p_trip_id: c.trip_id, p_expense_id: c.expense_id, p_desired: desired(7, 8) };
      const fresh = await state.client.rpc('get_family_expense_planning_write_context_v1', q);
      expect(fresh.error).toBeNull();
      const concurrent = {
        format: 'family.expense-planning-command.v1',
        operation_id: randomUUID(),
        expense_id: c.expense_id,
        scope: fresh.data.context.money.scope,
        context: fresh.data.context,
      };
      const changed = await state.client.rpc('save_family_expense_planning_command_v1', { p_command: concurrent });
      expect(changed.error).toBeNull();
      const savedOriginal = structuredClone(stale.row);
      await expect(workspace.submit(stale)).rejects.toBeDefined();
      workspace = await cold();
      const pending = (await workspace.entries()).find((x) => x.id === stale.id)!;
      expect(pending.row).toEqual(savedOriginal);
      expect(checkedExpensePlanningEntry(pending).phase).toBe('attempted');
      expect(checkedExpensePlanningEntry(await workspace.inspect(pending)).phase).toBe('attempted');
      expect(checkedExpensePlanningEntry(await workspace.cancel(pending)).phase).toBe('cancelled');
      const historical = (await workspace.entries()).find((x) => x.id === recovered.id)!;
      const newest = vi.fn();
      await workspace.confirm(historical, newest);
      expect(newest.mock.calls[0][0].planning.desired).toEqual(desired(7, 8));
      expect(checkedExpensePlanningEntry(historical).outcome!.acknowledgement!.state_after.desired).toEqual(
        desired(2, 3)
      );
      expect(await offlineDb.mutationQueue.count()).toBe(0);
    } finally {
      vi.restoreAllMocks();
      await fixture.close();
      vi.unstubAllEnvs();
    }
  },
  90000
);
