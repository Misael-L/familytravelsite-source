import 'fake-indexeddb/auto';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { request } from 'node:http';
import { expect, it, vi } from 'vitest';
import { familyImportFixture } from '../../../tests/helpers/familyImport';
import { installTestLocks } from '../../../tests/helpers/webLocks';
import { currentOfflineDatabase, detachOfflineDatabase, offlineDb, reopenForUser } from '../../db/offlineDb';
import { createAuthenticatedPlanningGovernanceWorkspace } from './authenticatedPlanningGovernanceWorkspace';
import { checkedPlanningGovernanceEntry } from './planningGovernanceJournal';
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
it.skipIf(!process.env.FAMILY_PLANNING_GOVERNANCE_LIVE_CONFIG)(
  'cold author/reviewer planning recovery against nonce-owned GoTrue/PostgREST',
  async () => {
    const c = JSON.parse(readFileSync(process.env.FAMILY_PLANNING_GOVERNANCE_LIVE_CONFIG!, 'utf8'));
    state.api = c.api;
    let actor = c.author,
      token = actor.token;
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
      expect(user.data.id).toBe(actor.user_id);
      return { user_id: user.data.id, session_id: claims.session_id };
    };
    let lose: 'save' | 'cancel' | undefined;
    const calls: string[] = [];
    state.client = {
      rpc: async (name, args: any) => {
        calls.push(name);
        const res = await api('/rest/v1/rpc/' + name, args);
        if (lose === 'save' && name === 'save_family_planning_governance_v1') {
          lose = undefined;
          expect(res.status, JSON.stringify(res.data)).toBe(200);
          throw Error('Lost committed planning response');
        }
        if (lose === 'cancel' && name === 'get_family_planning_governance_outcome_v1' && args.p_cancel) {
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
      'VITE_FAMILY_PLANNING_GOVERNANCE_QUALIFICATION',
    ])
      vi.stubEnv(n, 'local-original-v1');
    vi.stubEnv('VITE_FAMILY_EXPENSE_READ_QUALIFICATION', 'local-v5');
    const owner = () => ({
      format: 'family.native-owner.v1' as const,
      source: state.api,
      native_user: actor.native_user,
      user_id: actor.user_id,
      person_id: actor.person_id,
      family_id: c.family_id,
    });
    const fixture = await familyImportFixture(owner());
    try {
      vi.spyOn(fixture.repo, 'tripHeader').mockImplementation(async (id) => {
        const res = await api('/rest/v1/trips?id=eq.' + String(id) + '&select=id,family_id');
        expect(res.status, JSON.stringify(res.data)).toBe(200);
        expect(res.data).toHaveLength(1);
        return res.data[0];
      });
      const env = { source: () => state.api, disposed: () => false, canDispatch: () => true },
        open = () => createAuthenticatedPlanningGovernanceWorkspace(fixture.repo, env, c.trip_id);
      const cold = async () => {
        currentOfflineDatabase().close();
        detachOfflineDatabase();
        await reopenForUser(actor.native_user);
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
      const activate = async (next: typeof actor) => {
        actor = next;
        token = next.token;
        await fixture.switchTo(owner());
        fixture.repo.clear();
        return open();
      };
      const held = async (id: string) => (await workspace.entries()).find((e) => e.id === id)!;
      const prepareProposal = async (persons: number, days: number) => workspace.prepareProposal(args(persons, days));
      const observed = await workspace.context(c.expense_id, desired(2, 3));
      expect(observed.business.financial.state.total_minor).toBe('9007199254740993');
      const first = await workspace.prepareProposal({ ...args(2, 3), expected_business: observed.business });
      lose = 'save';
      await expect(workspace.submit(first)).rejects.toThrow('Lost committed');
      workspace = await cold();
      const submitted = await workspace.inspect(await held(first.id));
      expect(checkedPlanningGovernanceEntry(submitted).phase).toBe('proposed');
      const ack = checkedPlanningGovernanceEntry(submitted).outcome!.acknowledgement!;
      expect(checkedPlanningGovernanceEntry(await workspace.cancel(submitted)).phase).toBe('proposed');
      const publish = vi.fn();
      await workspace.confirm(submitted, publish);
      expect(publish.mock.calls[0][0].proposal.resolution).toBeNull();
      workspace = await activate(c.reviewer);
      const reviewDetail = await workspace.detail(ack.proposal_id);
      expect(reviewDetail.can_review).toBe(true);
      expect(JSON.stringify(reviewDetail)).not.toContain(c.author.user_id);
      expect(JSON.stringify(reviewDetail)).not.toContain(
        JSON.parse(Buffer.from(c.author.token.split('.')[1], 'base64url').toString()).session_id
      );
      const review = await workspace.prepareReview({
        operation_id: randomUUID(),
        proposal: reviewDetail,
        accept: true,
        note: 'Independent exact review',
      });
      workspace = await activate(c.peer);
      const peer = await workspace.prepareReview({
        operation_id: randomUUID(),
        proposal: await workspace.detail(ack.proposal_id),
        accept: true,
        note: 'Competing exact review',
      });
      workspace = await activate(c.reviewer);
      lose = 'save';
      await expect(workspace.submit(await held(review.id))).rejects.toThrow('Lost committed');
      workspace = await cold();
      const approved = await workspace.inspect(await held(review.id));
      expect(checkedPlanningGovernanceEntry(approved).phase).toBe('committed');
      publish.mockClear();
      await workspace.confirm(approved, publish);
      expect(publish.mock.calls[0][0].proposal.resolution).toBe('approved');
      expect(publish.mock.calls[0][0].proposal.current_planning.desired).toEqual(desired(2, 3));
      workspace = await activate(c.peer);
      await expect(workspace.submit(await held(peer.id))).rejects.toBeDefined();
      const losing = await workspace.inspect(await held(peer.id));
      expect(checkedPlanningGovernanceEntry(losing).phase).toBe('superseded');
      expect(checkedPlanningGovernanceEntry(losing).outcome!.acknowledgement).toBeNull();
      publish.mockClear();
      await workspace.confirm(losing, publish);
      expect(publish.mock.calls[0][0].proposal.resolved_by_person_id).toBe(c.reviewer.person_id);
      workspace = await activate(c.author);
      const second = await workspace.submit(await prepareProposal(5, 6)),
        secondId = checkedPlanningGovernanceEntry(second).outcome!.acknowledgement!.proposal_id;
      const withdrawal = await workspace.prepareWithdrawal({
        operation_id: randomUUID(),
        proposal: await workspace.detail(secondId),
      });
      lose = 'save';
      await expect(workspace.submit(withdrawal)).rejects.toThrow('Lost committed');
      workspace = await cold();
      const withdrawn = await workspace.inspect(await held(withdrawal.id));
      publish.mockClear();
      await workspace.confirm(withdrawn, publish);
      expect(publish.mock.calls[0][0].proposal.resolution).toBe('withdrawn');
      const third = await workspace.submit(await prepareProposal(7, 8)),
        thirdId = checkedPlanningGovernanceEntry(third).outcome!.acknowledgement!.proposal_id;
      workspace = await activate(c.reviewer);
      const reject = await workspace.prepareReview({
          operation_id: randomUUID(),
          proposal: await workspace.detail(thirdId),
          accept: false,
          note: 'Choose different counts later',
        }),
        rejected = await workspace.submit(reject);
      publish.mockClear();
      await workspace.confirm(rejected, publish);
      expect(publish.mock.calls[0][0].proposal.resolution).toBe('rejected');
      expect(checkedPlanningGovernanceEntry(rejected).outcome!.acknowledgement!.result).toBeNull();
      workspace = await activate(c.author);
      const stop = await prepareProposal(9, 9);
      lose = 'cancel';
      await expect(workspace.cancel(stop)).rejects.toThrow('Lost cancelled');
      workspace = await cold();
      const stopped = await held(stop.id);
      expect(checkedPlanningGovernanceEntry(stopped).phase).toBe('cancellation_pending');
      await expect(workspace.retry(stopped)).rejects.toThrow();
      expect(checkedPlanningGovernanceEntry(await workspace.inspect(stopped)).phase).toBe('cancelled');
      const old = await prepareProposal(10, 11);
      token = c.author.successor_token;
      workspace = await cold();
      await expect(workspace.submit(await held(old.id))).rejects.toThrow();
      expect(checkedPlanningGovernanceEntry(await workspace.cancel(await held(old.id))).phase).toBe('cancelled');
      const unsent = await prepareProposal(12, 13);
      expect(checkedPlanningGovernanceEntry(await workspace.withdraw(unsent)).phase).toBe('withdrawn');
      expect(await offlineDb.mutationQueue.count()).toBe(0);
      expect((await workspace.list()).pending).toEqual([]);
      expect((await workspace.context(c.expense_id, desired(2, 3))).business.financial.state.total_minor).toBe(
        '9007199254740993'
      );
    } finally {
      await fixture.close();
      vi.restoreAllMocks();
      vi.unstubAllEnvs();
    }
  },
  120000
);
