import { expenseIdentity } from '@family/backend/lib/costs/expenseContract';
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import wire from '../../../../family-backend/tests/expensePlanningGovernanceSqlFixture.json';
import { familyImportFixture } from '../../../tests/helpers/familyImport';
import { act, cleanup, fireEvent, render, screen, waitFor } from '../../../tests/helpers/render';
import { installTestLocks } from '../../../tests/helpers/webLocks';
import { offlineDb } from '../../db/offlineDb';
import { notifyPrivateSessionEnd } from '../../db/privateSessionEvents';
import { _resetNetworkMode, setForcedOffline } from '../../sync/networkMode';
import { captureWriteSession } from '../../sync/writeSession';
import { createAuthenticatedPlanningGovernanceWorkspace } from './authenticatedPlanningGovernanceWorkspace';
import { FamilyPlanningGovernancePanel } from './FamilyPlanningGovernancePanel';
import { checkedPlanningGovernanceEntry, readPlanningGovernanceJournal } from './planningGovernanceJournal';
import { activateFamilyFrontend } from './runtime';
const service = vi.hoisted(() => ({
  source: 'http://127.0.0.1:58071',
  native: false,
  rpc: vi.fn(),
  auth: vi.fn(),
  client: {} as { rpc: ReturnType<typeof vi.fn> },
}));
vi.mock('@family/backend/supabase/client', () => ({ getSupabaseBrowserClient: () => service.client }));
vi.mock('@family/backend/supabase/env', () => ({ getSupabaseUrl: () => service.source }));
vi.mock('@family/backend/supabase/stayRpc', async (original) => ({
  ...(await original<object>()),
  stayAuthIdentity: () => service.auth(),
}));
vi.mock('../../native/platform', () => ({ isNativeApp: () => service.native }));
const r = wire.records as any,
  trip = r.proposal_context.scope.trip_id,
  expenseId = r.proposal_context.business.expense_id,
  other = 'fc294000-0000-4000-8000-000000000001';
let h: Awaited<ReturnType<typeof familyImportFixture>>,
  scope: any,
  baseline: any,
  native: number,
  sid: string,
  proposal: any,
  currentBusiness: any,
  seeded: boolean,
  denyContext: boolean;
const cohort = {},
  check = vi.fn(),
  outcomes = new Map<string, any>();
const original = async () => {
  const rows = (await readPlanningGovernanceJournal(captureWriteSession())).entries;
  return rows[rows.length - 1];
};
const phase = async () => checkedPlanningGovernanceEntry(await original()).phase;
const pendingList = () => ({
  format: 'family.expense-planning-proposals.v1',
  scope: { ...scope, session_id: sid },
  complete: true,
  pending:
    seeded && proposal.resolution === null
      ? [
          {
            proposal_id: proposal.proposal_id,
            expense_id: expenseId,
            author_person_id: proposal.author_person_id,
            command_sha256: proposal.command_sha256,
          },
        ]
      : [],
});
async function reply(n: string, a: any): Promise<any> {
  if (n === 'get_family_planning_proposal_context_v1') {
    if (denyContext) throw Error('Proposal authority denied');
    return {
      data: {
        format: 'family.expense-planning-proposal-context.v1',
        scope: { ...scope, session_id: sid },
        business: { ...structuredClone(currentBusiness), desired: structuredClone(a.p_desired) },
        admission: { commands: true, native_controls: false },
      },
      error: null,
    };
  }
  if (n === 'get_family_planning_proposals_v1') return { data: pendingList(), error: null };
  if (n === 'get_family_planning_proposal_v1')
    return {
      data: {
        ...structuredClone(proposal),
        scope: { ...scope, session_id: sid },
        can_review: proposal.resolution === null && proposal.author_person_id !== scope.person_id,
      },
      error: null,
    };
  const c = a.p_command;
  expect(await phase()).toBe(
    n === 'save_family_planning_governance_v1' ? 'attempted' : a.p_cancel ? 'cancellation_pending' : await phase()
  );
  let out = outcomes.get(c.operation_id);
  if (n === 'save_family_planning_governance_v1') {
    if (!out) {
      let result = null;
      const decision =
        c.kind === 'propose' ? 'proposed' : c.kind === 'withdraw' ? 'withdrawn' : c.accept ? 'approved' : 'rejected';
      if (c.kind === 'propose') {
        seeded = true;
        proposal = {
          ...structuredClone(r.review_proposal),
          scope: { ...scope, session_id: sid },
          original_business: structuredClone(c.context.business),
          author_person_id: scope.person_id,
          can_review: false,
          resolution: null,
          resolution_note: null,
          resolved_by_person_id: null,
          current_planning: structuredClone(currentBusiness.planning),
        };
      } else {
        if (c.accept) {
          const b = proposal.original_business,
            changed = expenseIdentity(b.planning.desired) !== expenseIdentity(b.desired);
          result = {
            format: 'family.expense-planning-governance-effect.v1',
            operation_id: c.operation_id,
            trip_id: trip,
            expense_id: expenseId,
            changed,
            state_before: structuredClone(b.planning),
            state_after: {
              ...structuredClone(b.planning),
              planning_revision: (BigInt(b.planning.planning_revision) + (changed ? 1n : 0n)).toString(),
              desired: structuredClone(b.desired),
            },
            trip_revision_after: b.financial.observation.trip_revision + (changed ? 1 : 0),
            business_sha256: 'a'.repeat(64),
            read_current_required: true,
          };
          currentBusiness.planning = structuredClone(result.state_after);
          proposal.current_planning = structuredClone(result.state_after);
        }
        proposal.resolution = decision;
        proposal.resolution_note = c.kind === 'review' ? c.note : null;
        proposal.resolved_by_person_id = scope.person_id;
        proposal.can_review = false;
      }
      const ack = {
        format: 'family.expense-planning-governance-ack.v1',
        operation_id: c.operation_id,
        kind: c.kind,
        trip_id: trip,
        expense_id: expenseId,
        proposal_id: proposal.proposal_id,
        decision,
        result,
        read_current_required: true,
      };
      out = { status: c.kind === 'propose' ? 'proposed' : 'committed', acknowledgement: ack };
      outcomes.set(c.operation_id, out);
    }
    return { data: structuredClone(out.acknowledgement), error: null };
  }
  if (n === 'get_family_planning_governance_outcome_v1') {
    if (!out && a.p_cancel) {
      out = { status: 'cancelled', acknowledgement: null };
      outcomes.set(c.operation_id, out);
    }
    out ??= {
      status: c.kind !== 'propose' && proposal.resolution !== null ? 'superseded' : 'unknown',
      acknowledgement: null,
    };
    return {
      data: {
        format: 'family.expense-planning-governance-outcome.v1',
        current_scope: { ...scope, session_id: sid },
        operation_id: c.operation_id,
        kind: c.kind,
        ...structuredClone(out),
      },
      error: null,
    };
  }
  throw Error('Unexpected UI route ' + n);
}
async function configure(reviewer = false) {
  if (h) await h.close();
  scope = structuredClone(reviewer ? r.review_proposal.scope : r.proposal_context.scope);
  sid = scope.session_id;
  currentBusiness = structuredClone(r.proposal_context.business);
  baseline = structuredClone(currentBusiness.financial.state);
  seeded = reviewer;
  proposal = structuredClone(r.review_proposal);
  proposal.scope = scope;
  h = await familyImportFixture({
    format: 'family.native-owner.v1',
    source: service.source,
    native_user: 299502,
    user_id: scope.user_id,
    person_id: scope.person_id,
    family_id: scope.family_id,
  });
  await h.repo.session();
  native = (await h.repo.views()).ids.register('trip', trip);
  vi.spyOn(h.repo, 'tripHeader').mockImplementation(
    async (id) => ({ id: String(id), family_id: scope.family_id }) as never
  );
  service.auth.mockReset().mockImplementation(async () => ({ user_id: scope.user_id, session_id: sid }));
  service.rpc.mockReset().mockImplementation(reply);
  service.client = { rpc: service.rpc };
}
const show = (extra: Record<string, unknown> = {}) =>
  render(
    <FamilyPlanningGovernancePanel
      repo={h.repo}
      tripId={native}
      expense={baseline}
      cohort={cohort}
      assertCurrent={check}
      personName={() => 'Family member'}
      {...extra}
    />
  );
const click = async (name: string) => {
  const b = await screen.findByRole('button', { name });
  await waitFor(() => expect(b).toBeEnabled());
  fireEvent.click(b);
};
const fill = async (persons = '2', days = '3') => {
  await click('Load proposal form');
  await waitFor(() => expect(screen.getByLabelText('Persons')).toBeEnabled());
  fireEvent.change(screen.getByLabelText('Persons'), { target: { value: persons } });
  fireEvent.change(screen.getByLabelText('Days'), { target: { value: days } });
};
const load = async () => {
  await click('Load pending proposals');
  await click('Open proposal');
  await screen.findByRole('region', { name: 'Proposal' });
  await waitFor(() => expect(screen.getByRole('button', { name: 'Load pending proposals' })).toBeEnabled());
};
const done = async () =>
  waitFor(() => expect(screen.getByRole('button', { name: 'Refresh proposal status' })).toBeEnabled());
beforeEach(async () => {
  activateFamilyFrontend();
  _resetNetworkMode();
  installTestLocks();
  check.mockReset();
  outcomes.clear();
  denyContext = false;
  service.source = 'http://127.0.0.1:58071';
  service.native = false;
  for (const n of [
    'VITE_FAMILY_EXPENSE_COMMAND_QUALIFICATION',
    'VITE_FAMILY_EXPENSE_FX_RECOVERY_QUALIFICATION',
    'VITE_FAMILY_EXPENSE_PLANNING_QUALIFICATION',
    'VITE_FAMILY_PLANNING_GOVERNANCE_QUALIFICATION',
  ])
    vi.stubEnv(n, 'local-original-v1');
  vi.stubEnv('VITE_FAMILY_EXPENSE_READ_QUALIFICATION', 'local-v5');
  await configure();
});
afterEach(async () => {
  cleanup();
  vi.restoreAllMocks();
  await h.close();
  h = undefined as never;
  vi.unstubAllEnvs();
  _resetNetworkMode();
});
it('opens with local history only and no Auth/context/list/save', async () => {
  show();
  await screen.findByRole('button', { name: 'Load proposal form' });
  expect(service.auth).not.toHaveBeenCalled();
  expect(service.rpc).not.toHaveBeenCalled();
});
it('submits only the explicit proposed counts and displays current status after detail/list confirmation', async () => {
  show();
  await fill();
  await click('Submit proposal');
  await done();
  expect(await phase()).toBe('proposed');
  expect(screen.getByText('Awaiting review')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Approve counts' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Withdraw proposal' })).toBeEnabled();
  expect(service.rpc.mock.calls.map((c) => c[0])).toEqual([
    'get_family_planning_proposal_context_v1',
    'get_family_planning_proposal_context_v1',
    'save_family_planning_governance_v1',
    'get_family_planning_proposal_v1',
    'get_family_planning_proposals_v1',
  ]);
  expect((checkedPlanningGovernanceEntry(await original()).original.command as any).context.business.desired).toEqual({
    ...r.proposal_context.business.desired,
    person_count: 2,
    day_count: 3,
  });
});
it.each(['0', '-1', '1.5', '1e3', '2147483648', 'abc'])('rejects invalid desired %s before any command', async (v) => {
  show();
  await fill(v);
  service.rpc.mockClear();
  await click('Submit proposal');
  expect(await screen.findByRole('alert')).toHaveTextContent('positive whole');
  expect(service.rpc).not.toHaveBeenCalled();
  expect(await offlineDb.mutationQueue.count()).toBe(0);
});
it('duplicate submit clicks produce one proposal operation', async () => {
  show();
  await fill();
  const b = screen.getByRole('button', { name: 'Submit proposal' });
  fireEvent.click(b);
  fireEvent.click(b);
  await done();
  expect(service.rpc.mock.calls.filter((c) => c[0] === 'save_family_planning_governance_v1')).toHaveLength(1);
});
it('recovers a lost submitted reply after unmount without resending', async () => {
  const view = show();
  await fill();
  service.rpc.mockImplementation(async (n, a) => {
    const out = await reply(n, a);
    if (n === 'save_family_planning_governance_v1') throw Error('Lost');
    return out;
  });
  await click('Submit proposal');
  await screen.findByRole('alert');
  expect(await phase()).toBe('attempted');
  view.unmount();
  service.rpc.mockClear().mockImplementation(reply);
  show();
  await screen.findByRole('button', { name: 'Check saved result' });
  expect(service.rpc).not.toHaveBeenCalled();
  await click('Check saved result');
  await done();
  expect(await phase()).toBe('proposed');
  expect(service.rpc.mock.calls.some((c) => c[0] === 'save_family_planning_governance_v1')).toBe(false);
});
it('unknown is neutral and exact retry never replaces its original', async () => {
  show();
  await fill();
  service.rpc.mockImplementation(async (n, a) => {
    if (n === 'save_family_planning_governance_v1') throw Error('Before delivery');
    return reply(n, a);
  });
  await click('Submit proposal');
  await screen.findByRole('alert');
  const e = await original();
  await click('Check saved result');
  await screen.findByText('No confirmed result is available. The saved change is unchanged.');
  expect(screen.queryByRole('alert')).toBeNull();
  expect(await original()).toEqual(e);
  service.rpc.mockClear().mockImplementation(reply);
  await click('Retry saved change');
  await done();
  expect(service.rpc.mock.calls[0]).toEqual([
    'save_family_planning_governance_v1',
    { p_command: checkedPlanningGovernanceEntry(e).original.command },
  ]);
});
it('unknown after a lost stop keeps resend blocked', async () => {
  show();
  await fill();
  service.rpc.mockImplementation(async (n, a) => {
    if (n === 'save_family_planning_governance_v1' || (n === 'get_family_planning_governance_outcome_v1' && a.p_cancel))
      throw Error('Before delivery');
    return reply(n, a);
  });
  await click('Submit proposal');
  await screen.findByRole('alert');
  await click('Stop saved change');
  await waitFor(async () => expect(await phase()).toBe('cancellation_pending'));
  await click('Check saved result');
  await screen.findByText('No confirmed result is available. The saved change is unchanged.');
  expect(screen.queryByRole('button', { name: 'Retry saved change' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Load proposal form' })).toBeDisabled();
});
it('stopping a lost but submitted proposal does not withdraw it', async () => {
  show();
  await fill();
  service.rpc.mockImplementation(async (n, a) => {
    const out = await reply(n, a);
    if (n === 'save_family_planning_governance_v1') throw Error('Lost');
    return out;
  });
  await click('Submit proposal');
  await screen.findByRole('alert');
  service.rpc.mockImplementation(reply);
  await click('Stop saved change');
  await done();
  expect(await phase()).toBe('proposed');
  expect(proposal.resolution).toBeNull();
  expect(screen.getByRole('button', { name: 'Withdraw proposal' })).toBeEnabled();
});
it('author withdrawal is a new explicit operation after submission', async () => {
  show();
  await fill();
  await click('Submit proposal');
  await done();
  const submitted = await original();
  await click('Withdraw proposal');
  await done();
  expect(await phase()).toBe('committed');
  expect(proposal.resolution).toBe('withdrawn');
  expect((await original()).id).not.toBe(submitted.id);
  expect((checkedPlanningGovernanceEntry(await original()).original.command as any).kind).toBe('withdraw');
  expect(screen.getByText('Withdrawn')).toBeInTheDocument();
});
it.each(['approve', 'reject'] as const)('independent reviewer may explicitly %s with a note', async (kind) => {
  await configure(true);
  show();
  await load();
  expect(screen.queryByRole('button', { name: 'Withdraw proposal' })).toBeNull();
  fireEvent.change(screen.getByLabelText('Review note (optional)'), { target: { value: '  Reviewed by family  ' } });
  await click(kind === 'approve' ? 'Approve counts' : 'Reject proposal');
  await done();
  expect(await phase()).toBe('committed');
  expect(proposal.resolution).toBe(kind === 'approve' ? 'approved' : 'rejected');
  expect((checkedPlanningGovernanceEntry(await original()).original.command as any).note).toBe('Reviewed by family');
  expect(screen.getByText(kind === 'approve' ? 'Approved' : 'Rejected')).toBeInTheDocument();
});
it('a superseded review shows the other decision without claiming our approval', async () => {
  await configure(true);
  show();
  await load();
  service.rpc.mockImplementation(async (n, a) => {
    if (n === 'save_family_planning_governance_v1') {
      proposal.resolution = 'rejected';
      proposal.resolved_by_person_id = other;
      proposal.resolution_note = 'Different decision';
      proposal.can_review = false;
      throw Error('Resolved by peer');
    }
    return reply(n, a);
  });
  await click('Approve counts');
  await screen.findByRole('alert');
  service.rpc.mockImplementation(reply);
  await click('Check saved result');
  await done();
  expect(await phase()).toBe('superseded');
  expect(screen.getByText('Another request resolved the proposal. This request did not apply.')).toBeInTheDocument();
  expect(screen.getByText('Rejected')).toBeInTheDocument();
  expect(checkedPlanningGovernanceEntry(await original()).outcome!.acknowledgement).toBeNull();
});
it('failed current confirmation offers refresh without another decision', async () => {
  await configure(true);
  show();
  await load();
  service.rpc.mockImplementation(async (n, a) => {
    if (n === 'get_family_planning_proposal_v1' && proposal.resolution !== null) throw Error('Read unavailable');
    return reply(n, a);
  });
  await click('Approve counts');
  await screen.findByRole('alert');
  expect(await phase()).toBe('committed');
  expect(screen.queryByText('Approved')).toBeNull();
  service.rpc.mockClear().mockImplementation(reply);
  await click('Refresh proposal status');
  await done();
  expect(screen.getByText('Approved')).toBeInTheDocument();
  expect(service.rpc.mock.calls.some((c) => c[0] === 'save_family_planning_governance_v1')).toBe(false);
});
it.each(['counts', 'financial', 'deleted'] as const)(
  'a %s change disables approval while retaining rejection',
  async (kind) => {
    await configure(true);
    if (kind === 'counts') proposal.current_planning = { ...proposal.current_planning, planning_revision: '2' };
    else if (kind === 'financial') proposal.original_business.financial.state.note = 'Old financial note';
    else proposal.current_planning = null;
    show();
    await load();
    expect(screen.getByRole('button', { name: 'Approve counts' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Reject proposal' })).toBeEnabled();
    await click('Reject proposal');
    await done();
    expect(proposal.resolution).toBe('rejected');
  }
);
it('a changed loaded business cannot silently become a new proposal', async () => {
  show();
  await fill();
  currentBusiness.observation.receipts_sha256 = 'f'.repeat(64);
  await click('Submit proposal');
  await screen.findByRole('alert');
  expect(await offlineDb.mutationQueue.count()).toBe(0);
  expect(service.rpc.mock.calls.some((c) => c[0] === 'save_family_planning_governance_v1')).toBe(false);
  await click('Load proposal form');
  await waitFor(() => expect(screen.getByLabelText('Persons')).toBeEnabled());
});
it('a read-only account never gets proposal submission by a fallback', async () => {
  denyContext = true;
  show();
  await click('Load proposal form');
  await screen.findByRole('alert');
  expect(screen.queryByRole('button', { name: 'Submit proposal' })).toBeNull();
  expect(service.rpc.mock.calls.map((c) => c[0])).toEqual(['get_family_planning_proposal_context_v1']);
});
it('private session end immediately hides proposal notes and retained requests', async () => {
  await configure(true);
  show();
  await load();
  act(() => notifyPrivateSessionEnd());
  await screen.findByText('This view ended. Reopen planning in the current Trip.');
  expect(screen.queryByLabelText('Review note (optional)')).toBeNull();
});
it('closing during a read cannot publish a late proposal', async () => {
  let release!: (v: any) => void;
  service.rpc.mockImplementation(() => new Promise((r) => (release = r)));
  const view = show();
  await click('Load proposal form');
  await waitFor(() => expect(service.rpc).toHaveBeenCalled());
  view.unmount();
  await act(async () => release({ data: { ...r.proposal_context, scope }, error: null }));
  expect(await offlineDb.mutationQueue.count()).toBe(0);
});
it('successor sign-in may stop a retained original but cannot resend it', async () => {
  show();
  await fill();
  service.rpc.mockImplementation(async (n, a) => {
    if (n === 'save_family_planning_governance_v1') throw Error('Before delivery');
    return reply(n, a);
  });
  await click('Submit proposal');
  await screen.findByRole('alert');
  sid = other;
  service.rpc.mockClear().mockImplementation(reply);
  await click('Retry saved change');
  await screen.findByRole('alert');
  expect(service.rpc).not.toHaveBeenCalled();
  await click('Stop saved change');
  await screen.findByText('Change stopped. Its history is preserved.');
  expect(await phase()).toBe('cancelled');
});
it('an unattempted saved request can be withdrawn offline without Auth', async () => {
  const w = await createAuthenticatedPlanningGovernanceWorkspace(
    h.repo,
    { source: () => service.source, disposed: () => false, canDispatch: () => true },
    trip
  );
  await w.prepareProposal({
    operation_id: crypto.randomUUID(),
    expense_id: expenseId,
    desired: r.proposal_context.business.desired,
  });
  show();
  await screen.findByRole('button', { name: 'Withdraw unsent request' });
  await act(async () => setForcedOffline(true));
  service.auth.mockClear();
  service.rpc.mockClear();
  await click('Withdraw unsent request');
  await screen.findByText('Change stopped. Its history is preserved.');
  expect(service.auth).not.toHaveBeenCalled();
  expect(service.rpc).not.toHaveBeenCalled();
});
it('refuses a changed financial row in the proposal form', async () => {
  show();
  currentBusiness.financial.state.note = 'Changed outside cohort';
  await click('Load proposal form');
  await screen.findByRole('alert');
  expect(screen.queryByRole('button', { name: 'Submit proposal' })).toBeNull();
});
it('an ended Costs cohort cannot submit a loaded draft', async () => {
  show();
  await fill();
  check.mockImplementation(() => {
    throw Error('Retired');
  });
  service.rpc.mockClear();
  await click('Submit proposal');
  expect(service.rpc).not.toHaveBeenCalled();
  expect(await offlineDb.mutationQueue.count()).toBe(0);
});
