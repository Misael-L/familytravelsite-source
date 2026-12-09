import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import wire from '../../../../family-backend/tests/expensePlanningCommandSqlFixture.json';
import { familyImportFixture } from '../../../tests/helpers/familyImport';
import { act, cleanup, fireEvent, render, screen, waitFor } from '../../../tests/helpers/render';
import { installTestLocks } from '../../../tests/helpers/webLocks';
import { offlineDb } from '../../db/offlineDb';
import { notifyPrivateSessionEnd } from '../../db/privateSessionEvents';
import { _resetNetworkMode, setForcedOffline } from '../../sync/networkMode';
import { captureWriteSession } from '../../sync/writeSession';
import { createAuthenticatedExpensePlanningWorkspace } from './authenticatedExpensePlanningWorkspace';
import { checkedExpensePlanningEntry, readExpensePlanningJournal } from './expensePlanningJournal';
import { FamilyExpensePlanningEditor } from './FamilyExpensePlanningEditor';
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
const records = wire.records as any,
  p = records.command,
  source = p.scope.trip_id;
let h: Awaited<ReturnType<typeof familyImportFixture>>,
  native: number,
  operation: string,
  committed: boolean,
  cancelled: boolean,
  sid: string,
  order: string[];
const copied = vi.fn(),
  closed = vi.fn();
const original = async () => (await readExpensePlanningJournal(captureWriteSession())).entries[0];
const phase = async () => checkedExpensePlanningEntry(await original()).phase;
const args = () => ({
  operation_id: p.operation_id,
  expense_id: p.expense_id,
  desired: structuredClone(p.context.desired),
});
const deferred = <T,>() => {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
};
let currentDesired: any, readOnly: boolean, rejectRead: boolean, stale: boolean;
const baseline = p.context.money.state;
const cohort = {};
const check = vi.fn();
const outcome = () => {
  const ack = { ...structuredClone(records.ack), operation_id: operation };
  return {
    format: 'family.expense-planning-outcome.v1',
    operation_id: operation,
    expense_id: p.expense_id,
    current_scope: { ...p.scope, session_id: sid },
    status: committed ? 'committed' : cancelled ? 'cancelled' : 'unknown',
    acknowledgement: committed ? ack : null,
  };
};
async function reply(name: string, raw: Record<string, any>) {
  order.push(name);
  if (name === 'get_family_expense_planning_context_v1') {
    if (rejectRead) throw Error('Read unavailable');
    const c = structuredClone(p.context);
    c.money.scope.session_id = sid;
    c.desired = structuredClone(raw.p_desired);
    c.planning.desired = structuredClone(currentDesired);
    if (committed) c.planning.planning_revision = '1';
    if (readOnly) c.money.authority.direct = false;
    return { data: c, error: null };
  }
  if (name === 'get_family_expense_planning_write_context_v1') {
    const c = structuredClone(p.context);
    c.desired = structuredClone(raw.p_desired);
    c.planning.desired = structuredClone(currentDesired);
    if (stale)
      c.observation.expense_collection_revision = (BigInt(c.observation.expense_collection_revision) + 1n).toString();
    return {
      data: {
        format: 'family.expense-planning-write-context.v1',
        context: c,
        admission: { commands: true, native_controls: false },
      },
      error: null,
    };
  }
  operation = raw.p_command.operation_id;
  if (name === 'save_family_expense_planning_command_v1') {
    expect(await phase()).toBe('attempted');
    committed = true;
    currentDesired = structuredClone(raw.p_command.context.desired);
    return { data: outcome().acknowledgement, error: null };
  }
  if (name === 'get_family_expense_planning_outcome_v1') {
    if (raw.p_cancel && !committed) {
      expect(await phase()).toBe('cancellation_pending');
      cancelled = true;
    }
    return { data: outcome(), error: null };
  }
  throw Error('Unexpected planning request ' + name);
}
function show(extra: Record<string, unknown> = {}) {
  return render(
    <FamilyExpensePlanningEditor
      repo={h.repo}
      tripId={native}
      expense={baseline}
      cohort={cohort}
      assertCurrent={check}
      {...extra}
    />
  );
}
const ready = () => screen.findByRole('button', { name: 'Load current counts' });
const click = async (name: string) => {
  const button = await screen.findByRole('button', { name });
  await waitFor(() => expect(button).toBeEnabled());
  fireEvent.click(button);
};
beforeEach(async () => {
  activateFamilyFrontend();
  check.mockReset();
  currentDesired = structuredClone(p.context.planning.desired);
  readOnly = false;
  rejectRead = false;
  stale = false;
  _resetNetworkMode();
  installTestLocks();
  service.source = 'http://127.0.0.1:58071';
  service.native = false;
  operation = p.operation_id;
  committed = false;
  cancelled = false;
  sid = p.scope.session_id;
  order = [];
  copied.mockReset().mockImplementation(() => {
    order.push('publish');
  });
  closed.mockReset();
  vi.stubEnv('VITE_FAMILY_EXPENSE_READ_QUALIFICATION', 'local-v5');
  vi.stubEnv('VITE_FAMILY_EXPENSE_COMMAND_QUALIFICATION', 'local-original-v1');
  vi.stubEnv('VITE_FAMILY_EXPENSE_FX_RECOVERY_QUALIFICATION', 'local-original-v1');
  vi.stubEnv('VITE_FAMILY_EXPENSE_PLANNING_QUALIFICATION', 'local-original-v1');
  const s = p.scope;
  h = await familyImportFixture({
    format: 'family.native-owner.v1',
    source: service.source,
    native_user: 298302,
    user_id: s.user_id,
    person_id: s.person_id,
    family_id: s.family_id,
  });
  await h.repo.session();
  native = (await h.repo.views()).ids.register('trip', source);
  vi.spyOn(h.repo, 'tripHeader').mockImplementation(
    async (id) => ({ id: String(id), family_id: p.scope.family_id }) as never
  );
  service.auth.mockReset().mockImplementation(async () => ({ user_id: s.user_id, session_id: sid }));
  service.rpc.mockReset().mockImplementation(reply);
  service.client = { rpc: service.rpc };
});
afterEach(async () => {
  cleanup();
  vi.restoreAllMocks();
  await h.close();
  vi.unstubAllEnvs();
  _resetNetworkMode();
});

const fill = async (persons = '2', days = '3') => {
  await click('Load current counts');
  await waitFor(() => expect(screen.getByLabelText('Persons')).toBeEnabled());
  fireEvent.change(screen.getByLabelText('Persons'), { target: { value: persons } });
  fireEvent.change(screen.getByLabelText('Days'), { target: { value: days } });
};
it('opens with only local journal reads and no Auth or automatic context/save', async () => {
  show();
  await ready();
  expect(service.auth).not.toHaveBeenCalled();
  expect(service.rpc).not.toHaveBeenCalled();
  expect(screen.getByLabelText('Persons')).toBeDisabled();
});
it('loads unknown counts as empty without inventing roster or calendar assumptions', async () => {
  show();
  await click('Load current counts');
  await waitFor(() => expect(screen.getByLabelText('Persons')).toBeEnabled());
  expect(screen.getByLabelText('Persons')).toHaveValue('');
  expect(screen.getByLabelText('Days')).toHaveValue('');
  expect(service.rpc).toHaveBeenCalledExactlyOnceWith('get_family_expense_planning_context_v1', expect.anything());
});
it('previews exact derived estimates without a write or changing financial state', async () => {
  show();
  await fill();
  expect(screen.getByText('Unsaved estimates')).toBeInTheDocument();
  expect(screen.getAllByRole('definition')).toHaveLength(3);
  expect(service.rpc).toHaveBeenCalledOnce();
  expect(await offlineDb.mutationQueue.count()).toBe(0);
});
it('saves against the loaded observation and refreshes current counts only after commitment', async () => {
  show();
  await fill();
  await click('Save counts');
  await waitFor(() => expect(screen.getByRole('button', { name: 'New planning change' })).toBeEnabled());
  expect(await phase()).toBe('committed');
  expect(order).toEqual([
    'get_family_expense_planning_context_v1',
    'get_family_expense_planning_write_context_v1',
    'save_family_expense_planning_command_v1',
    'get_family_expense_planning_context_v1',
  ]);
  expect(screen.getByLabelText('Persons')).toHaveValue('2');
  expect(screen.getByLabelText('Persons')).toBeDisabled();
});
it.each(['0', '-1', '1.5', '1e3', '2147483648', 'abc'])(
  'invalid count %s is rejected before preparation',
  async (value) => {
    show();
    await fill(value);
    service.rpc.mockClear();
    await click('Save counts');
    expect(await screen.findByRole('alert')).toHaveTextContent('positive whole');
    expect(service.rpc).not.toHaveBeenCalled();
    expect(await offlineDb.mutationQueue.count()).toBe(0);
  }
);
it('stale money/planning observation cannot silently become a newly prepared change', async () => {
  show();
  await fill();
  stale = true;
  await click('Save counts');
  await screen.findByRole('alert');
  expect(service.rpc.mock.calls.map(([n]) => n)).toEqual([
    'get_family_expense_planning_context_v1',
    'get_family_expense_planning_write_context_v1',
  ]);
  expect(await offlineDb.mutationQueue.count()).toBe(0);
});
it('duplicate Save clicks still issue one context and one command', async () => {
  show();
  await fill();
  const save = screen.getByRole('button', { name: 'Save counts' });
  fireEvent.click(save);
  fireEvent.click(save);
  await waitFor(() => expect(screen.getByRole('button', { name: 'New planning change' })).toBeEnabled());
  expect(order.filter((n) => n === 'save_family_expense_planning_command_v1')).toHaveLength(1);
});
it('a lost committed reply survives unmount and explicit inspection without another send', async () => {
  const view = show();
  await fill();
  service.rpc.mockImplementation(async (n, a) => {
    const result = await reply(n, a);
    if (n === 'save_family_expense_planning_command_v1') throw Error('Lost reply');
    return result;
  });
  await click('Save counts');
  await screen.findByRole('alert');
  expect(await phase()).toBe('attempted');
  view.unmount();
  service.rpc.mockClear().mockImplementation(reply);
  show();
  await screen.findByRole('button', { name: 'Check saved result' });
  expect(service.rpc).not.toHaveBeenCalled();
  await click('Check saved result');
  await waitFor(() => expect(screen.getByRole('button', { name: 'New planning change' })).toBeEnabled());
  expect(service.rpc.mock.calls.map(([n]) => n)).toEqual([
    'get_family_expense_planning_outcome_v1',
    'get_family_expense_planning_context_v1',
  ]);
});
it('unknown inspection preserves original and gives neutral status, then exact retry is explicit', async () => {
  show();
  await fill();
  service.rpc.mockImplementation(async (n, a) => {
    if (n === 'save_family_expense_planning_command_v1') throw Error('Before delivery');
    return reply(n, a);
  });
  await click('Save counts');
  await screen.findByRole('alert');
  const before = await original();
  await click('Check saved result');
  await screen.findByText('No confirmed result is available. The saved change is unchanged.');
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(await original()).toEqual(before);
  service.rpc.mockClear().mockImplementation(reply);
  await click('Retry saved change');
  await waitFor(() => expect(screen.getByRole('button', { name: 'New planning change' })).toBeEnabled());
  expect(service.rpc.mock.calls[0]).toEqual([
    'save_family_expense_planning_command_v1',
    { p_command: (before.row.body as any).command },
  ]);
});
it('an undelivered stop keeps sending blocked even after unknown inspection', async () => {
  show();
  await fill();
  service.rpc.mockImplementation(async (n, a) => {
    if (
      n === 'save_family_expense_planning_command_v1' ||
      (n === 'get_family_expense_planning_outcome_v1' && a.p_cancel)
    )
      throw Error('Before delivery');
    return reply(n, a);
  });
  await click('Save counts');
  await screen.findByRole('alert');
  await click('Stop saved change');
  await waitFor(async () => expect(await phase()).toBe('cancellation_pending'));
  await click('Check saved result');
  await screen.findByText('No confirmed result is available. The saved change is unchanged.');
  expect(screen.queryByRole('button', { name: 'Retry saved change' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'New planning change' })).not.toBeInTheDocument();
});
it('a lost stop response is recovered after reopening and cannot be mistaken for a save', async () => {
  const w = await createAuthenticatedExpensePlanningWorkspace(
    h.repo,
    { source: () => service.source, disposed: () => false, canDispatch: () => true },
    source
  );
  await w.prepare(args());
  const view = show();
  await screen.findByRole('button', { name: 'Withdraw unsubmitted change' });
  service.rpc.mockImplementation(async (n, a) => {
    const out = await reply(n, a);
    if (n === 'get_family_expense_planning_outcome_v1' && a.p_cancel) throw Error('Lost stop');
    return out;
  });
  await w.cancel(await original()).catch(() => {});
  view.unmount();
  service.rpc.mockClear().mockImplementation(reply);
  show();
  await click('Check saved result');
  await screen.findByText('Change stopped. Its history is preserved.');
  expect(screen.queryByRole('button', { name: 'Retry saved change' })).not.toBeInTheDocument();
  expect(order.filter((n) => n === 'save_family_expense_planning_command_v1')).toHaveLength(0);
});
it('failed current refresh keeps the committed request rather than exposing historical counts as current', async () => {
  show();
  await fill();
  rejectRead = true;
  await click('Save counts');
  await screen.findByRole('alert');
  expect(await phase()).toBe('committed');
  expect(screen.getByRole('button', { name: 'Refresh current counts' })).toBeInTheDocument();
  expect(screen.queryByText('Unsaved estimates')).not.toBeInTheDocument();
  rejectRead = false;
  await click('Refresh current counts');
  await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
  expect(order.filter((n) => n === 'save_family_expense_planning_command_v1')).toHaveLength(1);
});
it('proposal-only authority has read access without exposing a Direct Save', async () => {
  readOnly = true;
  show();
  await click('Load current counts');
  await screen.findByText('Direct changes are unavailable for this account.');
  expect(screen.queryByRole('button', { name: 'Save counts' })).not.toBeInTheDocument();
  expect(screen.getByLabelText('Persons')).toBeDisabled();
});
it('prepared withdrawal is available offline without an authenticated request', async () => {
  const w = await createAuthenticatedExpensePlanningWorkspace(
    h.repo,
    { source: () => service.source, disposed: () => false, canDispatch: () => true },
    source
  );
  await w.prepare(args());
  show();
  await screen.findByRole('button', { name: 'Withdraw unsubmitted change' });
  await act(async () => setForcedOffline(true));
  service.auth.mockClear();
  service.rpc.mockClear();
  await click('Withdraw unsubmitted change');
  await screen.findByText('Change stopped. Its history is preserved.');
  expect(service.auth).not.toHaveBeenCalled();
  expect(service.rpc).not.toHaveBeenCalled();
});
it('private-session end hides fields and saved originals immediately', async () => {
  show();
  await fill();
  act(() => notifyPrivateSessionEnd());
  await screen.findByText('This view ended. Reopen planning in the current Trip.');
  expect(screen.queryByLabelText('Persons')).not.toBeInTheDocument();
});
it('a closed editor cannot publish a late read', async () => {
  const gate = deferred<any>();
  service.rpc.mockImplementation(() => gate.promise);
  const view = show();
  await click('Load current counts');
  await waitFor(() => expect(service.rpc).toHaveBeenCalled());
  view.unmount();
  await act(async () => gate.resolve({ data: structuredClone(p.context), error: null }));
  expect(await offlineDb.mutationQueue.count()).toBe(0);
});
it('a failed preparation can be explicitly refreshed without retaining stale draft assumptions', async () => {
  show();
  await fill();
  stale = true;
  await click('Save counts');
  await screen.findByRole('alert');
  stale = false;
  await click('Refresh current counts');
  await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
  await waitFor(() => expect(screen.getByLabelText('Persons')).toBeEnabled());
  fireEvent.change(screen.getByLabelText('Persons'), { target: { value: '2' } });
  fireEvent.change(screen.getByLabelText('Days'), { target: { value: '3' } });
  await click('Save counts');
  await waitFor(() => expect(screen.getByRole('button', { name: 'New planning change' })).toBeEnabled());
});
it('cannot mix newly changed financial state with the displayed Costs row', async () => {
  show();
  service.rpc.mockImplementation(async (n, a) => {
    const out = await reply(n, a);
    if (n === 'get_family_expense_planning_context_v1') out.data.money.state.note = 'Changed outside this cohort';
    return out;
  });
  await click('Load current counts');
  await screen.findByRole('alert');
  expect(screen.queryByRole('button', { name: 'Save counts' })).not.toBeInTheDocument();
});
it('shows exact half-cent rounded estimates beyond the JavaScript integer boundary', async () => {
  show();
  await fill();
  expect(screen.getByText('45035996273704.97 USD')).toBeInTheDocument();
  expect(screen.getByText('30023997515803.31 USD')).toBeInTheDocument();
  expect(screen.getByText('15011998757901.66 USD')).toBeInTheDocument();
});

it('a mismatched Trip selector cannot expose another row or send a request', async () => {
  show({ tripId: native + 999 });
  await screen.findByRole('alert');
  expect(service.rpc).not.toHaveBeenCalled();
  expect(service.auth).not.toHaveBeenCalled();
  expect(screen.getByLabelText('Persons')).toBeDisabled();
});
