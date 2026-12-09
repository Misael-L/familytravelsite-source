import 'fake-indexeddb/auto';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { request } from 'node:http';
import { expect, it, vi } from 'vitest';
import { familyImportFixture } from '../../../tests/helpers/familyImport';
import { cleanup, fireEvent, render, screen, waitFor } from '../../../tests/helpers/render';
import { installTestLocks } from '../../../tests/helpers/webLocks';
import { currentOfflineDatabase, detachOfflineDatabase, offlineDb, reopenForUser } from '../../db/offlineDb';
import { createAuthenticatedPlanningGovernanceWorkspace } from './authenticatedPlanningGovernanceWorkspace';
import { FamilyPlanningGovernancePanel } from './FamilyPlanningGovernancePanel';
import { checkedPlanningGovernanceEntry } from './planningGovernanceJournal';
import { activateFamilyFrontend } from './runtime';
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
it.skipIf(!process.env.FAMILY_PLANNING_GOVERNANCE_UI_LIVE_CONFIG)(
  'website author/reviewer planning recovery against nonce-owned GoTrue/PostgREST',
  async () => {
    const c = JSON.parse(readFileSync(process.env.FAMILY_PLANNING_GOVERNANCE_UI_LIVE_CONFIG!, 'utf8'));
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
    let lose: 'save' | 'cancel' | 'before' | undefined;
    const calls: string[] = [];
    state.client = {
      rpc: async (name, args: any) => {
        calls.push(name);
        if (lose === 'before' && name === 'save_family_planning_governance_v1') {
          lose = undefined;
          throw Error('Before delivery');
        }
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
      activateFamilyFrontend();
      const initial = await workspace.context(c.expense_id, desired(2, 3)),
        baseline = initial.business.financial.state,
        cohort = {};
      let view: ReturnType<typeof render> | undefined;
      const show = async () => {
        await fixture.repo.session();
        const native = (await fixture.repo.views()).ids.register('trip', c.trip_id);
        view = render(
          <FamilyPlanningGovernancePanel
            repo={fixture.repo}
            tripId={native}
            expense={baseline}
            cohort={cohort}
            assertCurrent={() => {}}
            personName={() => 'Synthetic Family member'}
          />
        );
        await screen.findByRole('button', { name: 'Load proposal form' });
      };
      const unmount = () => {
        view?.unmount();
        view = undefined;
        cleanup();
      };
      const click = async (name: string) => {
        const button = await screen.findByRole('button', { name });
        await waitFor(() => expect(button).toBeEnabled());
        fireEvent.click(button);
      };
      const finished = () =>
        waitFor(() => expect(screen.getByRole('button', { name: 'Refresh proposal status' })).toBeEnabled());
      const latest = async () => {
        const rows = await workspace.entries();
        return rows[rows.length - 1];
      };
      const form = async (persons: string, days: string) => {
        await click('Load proposal form');
        await waitFor(() => expect(screen.getByLabelText('Persons')).toBeEnabled());
        fireEvent.change(screen.getByLabelText('Persons'), { target: { value: persons } });
        fireEvent.change(screen.getByLabelText('Days'), { target: { value: days } });
      };
      const openPending = async () => {
        await click('Load pending proposals');
        await click('Open proposal');
        await screen.findByRole('region', { name: 'Proposal' });
        await waitFor(() => expect(screen.getByRole('button', { name: 'Load pending proposals' })).toBeEnabled());
      };
      const noAuto = calls.length;
      await show();
      expect(calls).toHaveLength(noAuto);
      await form('2', '3');
      lose = 'save';
      await click('Submit proposal');
      await screen.findByRole('alert');
      const first = await latest();
      expect(checkedPlanningGovernanceEntry(first).phase).toBe('attempted');
      unmount();
      workspace = await cold();
      await show();
      await click('Check saved result');
      await finished();
      expect(await offlineDb.mutationQueue.count()).toBe(0);
      expect(screen.getByText('Awaiting review')).toBeInTheDocument();
      const proposed = await latest(),
        pid = checkedPlanningGovernanceEntry(proposed).outcome!.acknowledgement!.proposal_id;
      unmount();
      workspace = await activate(c.peer);
      const peer = await workspace.prepareReview({
        operation_id: randomUUID(),
        proposal: await workspace.detail(pid),
        accept: true,
        note: 'Competing UI saved request',
      });
      workspace = await activate(c.reviewer);
      await show();
      await openPending();
      expect(screen.queryByRole('button', { name: 'Withdraw proposal' })).toBeNull();
      fireEvent.change(screen.getByLabelText('Review note (optional)'), { target: { value: 'Independent UI review' } });
      lose = 'save';
      await click('Approve counts');
      await screen.findByRole('alert');
      unmount();
      workspace = await cold();
      await show();
      await click('Check saved result');
      await finished();
      expect(screen.getByText('Approved')).toBeInTheDocument();
      unmount();
      workspace = await activate(c.peer);
      await show();
      await click('Send saved request');
      await screen.findByRole('alert');
      await click('Check saved result');
      await finished();
      expect(
        screen.getByText('Another request resolved the proposal. This request did not apply.')
      ).toBeInTheDocument();
      expect(
        checkedPlanningGovernanceEntry((await workspace.entries()).find((e) => e.id === peer.id)!).outcome!
          .acknowledgement
      ).toBeNull();
      unmount();
      workspace = await activate(c.author);
      await show();
      await form('5', '6');
      await click('Submit proposal');
      await finished();
      lose = 'save';
      await click('Withdraw proposal');
      await screen.findByRole('alert');
      unmount();
      workspace = await cold();
      await show();
      await click('Check saved result');
      await finished();
      expect(screen.getByText('Withdrawn')).toBeInTheDocument();
      await form('7', '8');
      await click('Submit proposal');
      await finished();
      unmount();
      workspace = await activate(c.reviewer);
      await show();
      await openPending();
      await click('Reject proposal');
      await finished();
      expect(screen.getByText('Rejected')).toBeInTheDocument();
      unmount();
      workspace = await activate(c.author);
      await show();
      await form('9', '9');
      lose = 'before';
      await click('Submit proposal');
      await screen.findByRole('alert');
      lose = 'cancel';
      await click('Stop saved change');
      await screen.findByRole('alert');
      unmount();
      workspace = await cold();
      await show();
      await click('Check saved result');
      await screen.findByText('Change stopped. Its history is preserved.');
      await form('10', '11');
      lose = 'before';
      await click('Submit proposal');
      await screen.findByRole('alert');
      unmount();
      token = c.author.successor_token;
      workspace = await cold();
      await show();
      await click('Retry saved change');
      await screen.findByRole('alert');
      await click('Stop saved change');
      await screen.findByText('Change stopped. Its history is preserved.');
      unmount();
      const unsent = await workspace.prepareProposal(args(12, 13));
      await show();
      await click('Withdraw unsent request');
      await screen.findByText('Change stopped. Its history is preserved.');
      expect(checkedPlanningGovernanceEntry((await workspace.entries()).find((e) => e.id === unsent.id)!).phase).toBe(
        'withdrawn'
      );
      expect(await offlineDb.mutationQueue.count()).toBe(0);
      expect((await workspace.list()).pending).toEqual([]);
      expect((await workspace.context(c.expense_id, desired(2, 3))).business.planning.desired).toEqual(desired(2, 3));
      unmount();
    } finally {
      cleanup();
      await fixture.close();
      vi.restoreAllMocks();
      vi.unstubAllEnvs();
    }
  },
  120000
);
