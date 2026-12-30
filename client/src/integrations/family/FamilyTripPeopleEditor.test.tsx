import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { familyImportFixture } from '../../../tests/helpers/familyImport';
import { id, peopleScope, peopleView } from '../../../tests/helpers/familyTripPeople';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '../../../tests/helpers/render';
import { installTestLocks } from '../../../tests/helpers/webLocks';
import { offlineDb } from '../../db/offlineDb';
import { notifyPrivateSessionEnd } from '../../db/privateSessionEvents';
import { useTripStore } from '../../store/tripStore';
import { _resetNetworkMode } from '../../sync/networkMode';
import { captureWriteSession } from '../../sync/writeSession';
import { notifyFamilyActorChange } from './actorEvents';
import { FamilyPlannerTaskRecovery } from './FamilyPlannerTaskRecovery';
import { FamilyTripPeopleEditor } from './FamilyTripPeopleEditor';
import { createPlannerCommandRecovery } from './plannerCommandRecovery';
import { activateFamilyFrontend } from './runtime';
import { parseTripPeopleAck, tripPeopleKind, type TripPeopleCommand } from './tripPeopleCommandContract';
import { checkedTripPeopleEntry, readTripPeopleJournal } from './tripPeopleJournal';
const remote = vi.hoisted(() => ({
  source: 'http://127.0.0.1:58071',
  rpc: vi.fn(),
  auth: vi.fn(),
  client: {} as { rpc: ReturnType<typeof vi.fn> },
}));
vi.mock('@family/backend/supabase/client', () => ({ getSupabaseBrowserClient: () => remote.client }));
vi.mock('@family/backend/supabase/env', () => ({ getSupabaseUrl: () => remote.source }));
vi.mock('./legacy/data/supabase/env', () => ({ getSupabaseUrl: () => remote.source }));
vi.mock('@family/backend/supabase/stayRpc', async (load) => ({
  ...(await load<object>()),
  stayAuthIdentity: () => remote.auth(),
}));
let f: Awaited<ReturnType<typeof familyImportFixture>>,
  native: number,
  sid: string,
  v: ReturnType<typeof peopleView>,
  lost: boolean,
  before: boolean,
  cancelLost: boolean;
let saved: Map<string, ReturnType<typeof parseTripPeopleAck>>;
const changed = vi.fn();
const scope = () => ({ ...peopleScope, session_id: sid });
const journal = () => readTripPeopleJournal(captureWriteSession());
const phase = async () => checkedTripPeopleEntry((await journal()).entries.find((e) => e.state === 'pending')!).phase;
function subject(person: string) {
  const p = [...v.roster, ...v.directory].find((p) => p.person_id === person)!;
  return {
    person_id: p.person_id,
    display_name: p.display_name,
    user_id: p.owner_eligible ? id(40) : null,
    archived_at: null,
    guest_trip_id: p.kind === 'trip_guest' ? id(1) : null,
    roster_id: p.roster_id,
    is_active: p.is_active,
  };
}
function acknowledgment(c: TripPeopleCommand, status: 'committed' | 'cancelled') {
  const common = {
    operation_id: c.operation_id,
    trip_id: id(1),
    status,
    changed: status === 'committed' ? true : null,
    revision_before: c.expected_revision,
    revision_after: status === 'committed' ? c.expected_revision + 1 : null,
    original_session_id: c.scope.session_id,
    read_current_required: true,
  };
  if (c.format === 'family.trip-membership-command.v1')
    return parseTripPeopleAck(
      {
        ...common,
        format: 'family.trip-membership-ack.v1',
        person_id: c.person_id,
        is_active: c.is_active,
        roster_id: status === 'committed' ? subject(c.person_id).roster_id : null,
      },
      c
    );
  if (c.format === 'family.trip-guest-command.v1')
    return parseTripPeopleAck(
      {
        ...common,
        format: 'family.trip-guest-ack.v1',
        action: c.action,
        name: c.name,
        guest_person_id: status === 'committed' ? (c.guest_person_id ?? id(20)) : null,
        roster_id: status === 'committed' ? id(21) : null,
      },
      c
    );
  return parseTripPeopleAck(
    {
      ...common,
      format: 'family.trip-owner-ack.v1',
      target_person_id: c.target_person_id,
      previous_owner_person_id: status === 'committed' ? id(4) : null,
      previous_owner_source: status === 'committed' ? 'creator_default' : null,
      owner_person_id: status === 'committed' ? c.target_person_id : null,
      owner_source: status === 'committed' ? 'explicit' : null,
    },
    c
  );
}
async function actual(name: string, p: Record<string, unknown>) {
  if (name === 'get_family_trip_people_view_v1')
    return { data: { ...structuredClone(v), scope: scope() }, error: null };
  if (name.startsWith('get_family_trip_') && name.includes('_context_v1')) {
    const common = { scope: scope(), expected_revision: Number(v.revision) };
    if (name.includes('_owner_')) {
      const target = subject(p.p_target_person_id as string);
      return {
        data: {
          ...common,
          format: 'family.trip-owner-context.v1',
          ownership: v.ownership,
          target: {
            person_id: target.person_id,
            display_name: target.display_name,
            user_id: target.user_id,
            archived_at: null,
            eligible: true,
          },
          observation_sha256: 'b'.repeat(64),
          admission: { manage: v.authority.manage, target_eligible: true, website_controls: false },
        },
        error: null,
      };
    }
    const s = name.includes('_guest_')
      ? p.p_guest_person_id === null
        ? null
        : subject(p.p_guest_person_id as string)
      : subject(p.p_person_id as string);
    return {
      data: {
        ...common,
        format: name.includes('_guest_') ? 'family.trip-guest-context.v1' : 'family.trip-membership-context.v1',
        subject: s,
        subject_sha256: s ? 'a'.repeat(64) : null,
        admission: { manage: v.authority.manage, website_controls: false },
      },
      error: null,
    };
  }
  const c = p.p_command as TripPeopleCommand;
  let ack = saved.get(c.operation_id);
  if (name.startsWith('save_')) {
    expect(await phase()).toBe('attempted');
    if (before) {
      before = false;
      throw Error('Interrupted before send');
    }
    if (!ack) {
      if (c.format === 'family.trip-membership-command.v1') {
        let row = v.roster.find((p) => p.person_id === c.person_id);
        if (!row) {
          row = { ...v.directory.find((p) => p.person_id === c.person_id)!, roster_id: id(25) };
          v.roster.push(row);
        }
        row.is_active = c.is_active;
        row.selectable = c.is_active && !row.archived;
        const d = v.directory.find((p) => p.person_id === c.person_id);
        if (d) Object.assign(d, row);
        if (v.owner?.person_id === c.person_id) Object.assign(v.owner, row);
      } else if (c.format === 'family.trip-guest-command.v1') {
        if (c.action === 'create')
          v.roster.push({
            ...v.roster[1],
            person_id: id(20),
            roster_id: id(21),
            display_name: c.name,
            is_active: true,
            selectable: true,
          });
        else v.roster.find((p) => p.person_id === c.guest_person_id)!.display_name = c.name;
      } else {
        v.owner = structuredClone(v.directory.find((p) => p.person_id === c.target_person_id)!);
        v.ownership = { ...v.ownership, source: 'explicit', person_id: c.target_person_id };
      }
      v.revision = String(Number(v.revision) + 1);
      ack = acknowledgment(c, 'committed');
      saved.set(c.operation_id, ack);
    }
    if (lost) {
      lost = false;
      throw Error('Controlled lost reply');
    }
    return { data: ack, error: null };
  }
  if (name.includes('_outcome_v1')) {
    if (p.p_cancel && !ack) {
      expect(await phase()).toBe('cancellation_pending');
      ack = acknowledgment(c, 'cancelled');
      saved.set(c.operation_id, ack);
    }
    if (p.p_cancel && cancelLost) {
      cancelLost = false;
      throw Error('Lost cancel reply');
    }
    return {
      data: {
        format: `family.trip-${tripPeopleKind(c)}-outcome.v1`,
        operation_id: c.operation_id,
        current_scope: scope(),
        status: ack?.status ?? 'unknown',
        acknowledgement: ack ?? null,
      },
      error: null,
    };
  }
  throw Error('Unexpected people RPC ' + name);
}
beforeEach(async () => {
  activateFamilyFrontend();
  _resetNetworkMode();
  installTestLocks();
  Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
  useTripStore.setState({ trip: null });
  remote.source = 'http://127.0.0.1:58071';
  sid = id(5);
  lost = false;
  before = false;
  cancelLost = false;
  saved = new Map();
  changed.mockReset();
  vi.stubEnv('VITE_FAMILY_TRIP_PEOPLE_QUALIFICATION', 'local-read-v1');
  vi.stubEnv('VITE_FAMILY_TRIP_PEOPLE_COMMAND_QUALIFICATION', 'local-original-v1');
  v = peopleView();
  v.revision = '3';
  v.roster[0].display_name = 'Family child';
  v.directory[1].display_name = 'Family child';
  v.directory.push({ ...v.directory[0], person_id: id(12), display_name: 'Unlinked child', owner_eligible: false });
  v.directory.push({ ...v.directory[0], person_id: id(14), display_name: 'Eligible nontraveler' });
  v.roster.push({ ...v.roster[1], person_id: id(10), roster_id: id(11), is_active: true, selectable: true });
  f = await familyImportFixture({
    format: 'family.native-owner.v1',
    source: remote.source,
    native_user: 321401,
    user_id: id(3),
    family_id: id(2),
    person_id: id(4),
  });
  await f.repo.session();
  native = (await f.repo.views()).ids.register('trip', id(1));
  remote.auth.mockReset().mockImplementation(async () => ({ user_id: id(3), session_id: sid }));
  remote.client = { rpc: remote.rpc };
  remote.rpc.mockReset().mockImplementation(actual);
});
afterEach(async () => {
  cleanup();
  await f.close();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  _resetNetworkMode();
});
const mount = (phone = false) =>
  render(<FamilyTripPeopleEditor tripId={native} phone={phone} repo={f.repo} onMembersChanged={changed} />);
const saveCount = () => remote.rpc.mock.calls.filter((c) => String(c[0]).startsWith('save_')).length;
async function ready() {
  await screen.findByText('Travelers');
  await waitFor(() => expect(screen.getByRole('button', { name: 'Add guest' })).toBeEnabled());
}
async function reviewSave() {
  await waitFor(() => expect(screen.getByRole('button', { name: 'Review change' })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: 'Review change' }));
  await screen.findByText('Check this change before saving it.');
  await waitFor(() => expect(screen.getByRole('button', { name: 'Save change' })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: 'Save change' }));
  await screen.findByText('Saved. The current trip people have been refreshed.');
  await waitFor(() => expect(screen.getByRole('button', { name: 'Add guest' })).toBeEnabled());
}
for (const phone of [false, true])
  it(`desktop/phone=${phone}: edits canonical travelers, guests and independent ownership`, async () => {
    const rendered = mount(phone);
    await ready();
    expect(rendered.container.querySelector('[data-trip-people-editor]')).toHaveAttribute(
      'data-trip-people-editor',
      phone ? 'phone' : 'desktop'
    );
    expect(saveCount()).toBe(0);
    fireEvent.change(screen.getByLabelText('Add a traveler'), { target: { value: id(12) } });
    expect(saveCount()).toBe(0);
    await reviewSave();
    expect(v.roster.find((p) => p.person_id === id(12))?.is_active).toBe(true);
    const guest = rendered.container.querySelector(`[data-person-id="${id(8)}"]`)!;
    fireEvent.click(within(guest as HTMLElement).getByRole('button', { name: 'Rejoin trip' }));
    await reviewSave();
    expect(v.roster.find((p) => p.person_id === id(8))?.is_active).toBe(true);
    expect(v.roster.find((p) => p.person_id === id(10))?.is_active).toBe(true);
    fireEvent.click(
      within(rendered.container.querySelector(`[data-person-id="${id(8)}"]`)! as HTMLElement).getByRole('button', {
        name: 'Mark not traveling',
      })
    );
    await reviewSave();
    expect(v.roster.find((p) => p.person_id === id(8))?.roster_id).toBe(id(9));
    fireEvent.click(screen.getByRole('button', { name: 'Add guest' }));
    fireEvent.change(screen.getByLabelText('Guest name'), { target: { value: 'Ari' } });
    await reviewSave();
    fireEvent.click(
      within(rendered.container.querySelector(`[data-person-id="${id(20)}"]`)! as HTMLElement).getByRole('button', {
        name: 'Rename guest',
      })
    );
    fireEvent.change(screen.getByLabelText('Guest name'), { target: { value: 'Ari renamed' } });
    await reviewSave();
    expect(v.roster.filter((p) => p.person_id === id(20))).toHaveLength(1);
    fireEvent.change(screen.getByLabelText('Choose a trip owner'), { target: { value: id(14) } });
    await reviewSave();
    expect(v.owner?.person_id).toBe(id(14));
    expect(v.roster.some((p) => p.person_id === id(14))).toBe(false);
    expect(changed).toHaveBeenCalledTimes(6);
  });
it('reopening a lost committed reply checks outcome without replay', async () => {
  let r = mount();
  await ready();
  fireEvent.click(screen.getByRole('button', { name: 'Add guest' }));
  fireEvent.change(screen.getByLabelText('Guest name'), { target: { value: 'Lost reply' } });
  lost = true;
  fireEvent.click(screen.getByRole('button', { name: 'Review change' }));
  await screen.findByRole('button', { name: 'Save change' });
  await waitFor(() => expect(screen.getByRole('button', { name: 'Save change' })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: 'Save change' }));
  await screen.findByRole('button', { name: 'Check outcome' });
  await waitFor(() => expect(screen.getByRole('button', { name: 'Check outcome' })).toBeEnabled());
  expect((await journal()).entries[0].state).toBe('pending');
  const sends = saveCount();
  r.unmount();
  r = mount(true);
  await screen.findByRole('button', { name: 'Check outcome' });
  await waitFor(() => expect(screen.getByRole('button', { name: 'Check outcome' })).toBeEnabled());
  expect(saveCount()).toBe(sends);
  fireEvent.click(screen.getByRole('button', { name: 'Check outcome' }));
  await screen.findByText('Saved. The current trip people have been refreshed.');
  expect(saveCount()).toBe(sends);
  expect(v.roster.filter((p) => p.person_id === id(20))).toHaveLength(1);
});
it('successor sign-in can cancel unknown work but cannot retry its old request', async () => {
  let r = mount();
  await ready();
  fireEvent.click(screen.getByRole('button', { name: 'Add guest' }));
  fireEvent.change(screen.getByLabelText('Guest name'), { target: { value: 'Not sent' } });
  before = true;
  fireEvent.click(screen.getByRole('button', { name: 'Review change' }));
  await screen.findByRole('button', { name: 'Save change' });
  await waitFor(() => expect(screen.getByRole('button', { name: 'Save change' })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: 'Save change' }));
  await screen.findByRole('button', { name: 'Check outcome' });
  await waitFor(() => expect(screen.getByRole('button', { name: 'Check outcome' })).toBeEnabled());
  r.unmount();
  sid = id(55);
  r = mount();
  await screen.findByRole('button', { name: 'Retry exact saved request' });
  await waitFor(() => expect(screen.getByRole('button', { name: 'Cancel saved request' })).toBeEnabled());
  expect(screen.getByRole('button', { name: 'Retry exact saved request' })).toBeDisabled();
  cancelLost = true;
  fireEvent.click(screen.getByRole('button', { name: 'Cancel saved request' }));
  await screen.findByText('Cancellation not confirmed');
  await waitFor(() => expect(screen.getByRole('button', { name: 'Check outcome' })).toBeEnabled());
  expect(screen.queryByRole('button', { name: 'Retry exact saved request' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Check outcome' }));
  await screen.findByText('Cancelled');
  expect((await journal()).entries[0].state).toBe('cancelled');
});
it.each(['layer', 'trip', 'session', 'actor'] as const)('clears unsaved private input on %s end', async (kind) => {
  mount();
  await ready();
  fireEvent.click(screen.getByRole('button', { name: 'Add guest' }));
  fireEvent.change(screen.getByLabelText('Guest name'), { target: { value: 'Private draft' } });
  act(() => {
    if (kind === 'layer') f.repo.setLayer(id(1), 'myDraft' as never);
    if (kind === 'trip') useTripStore.setState({ trip: { id: 999 } as never });
    if (kind === 'session') notifyPrivateSessionEnd();
    if (kind === 'actor') {
      remote.source = 'https://changed.invalid';
      notifyFamilyActorChange();
    }
  });
  await screen.findByText('This people view has ended. Close and reopen it to continue.');
  expect(screen.queryByDisplayValue('Private draft')).not.toBeInTheDocument();
  expect(screen.queryByText('Owner')).not.toBeInTheDocument();
  expect(saveCount()).toBe(0);
});
it('closing clears unsaved fields, while no request is created by review or text blur', async () => {
  let r = mount();
  await ready();
  fireEvent.click(screen.getByRole('button', { name: 'Add guest' }));
  fireEvent.change(screen.getByLabelText('Guest name'), { target: { value: 'Unsent name' } });
  fireEvent.blur(screen.getByLabelText('Guest name'));
  expect(saveCount()).toBe(0);
  r.unmount();
  r = mount(true);
  await ready();
  expect(screen.queryByLabelText('Guest name')).not.toBeInTheDocument();
  expect(await offlineDb.mutationQueue.count()).toBe(0);
});
it('does not expose writes for a read-only or unsupported cohort', async () => {
  vi.stubEnv('VITE_FAMILY_TRIP_PEOPLE_COMMAND_QUALIFICATION', 'unknown');
  mount();
  await screen.findByText('Travelers');
  expect(screen.getByRole('button', { name: 'Add guest' })).toBeDisabled();
  expect(saveCount()).toBe(0);
});
it('loads no new editing authority from a role-free read', async () => {
  v.authority.manage = false;
  mount();
  await screen.findByText('Travelers');
  expect(screen.getByRole('button', { name: 'Add guest' })).toBeDisabled();
  expect(screen.getByLabelText('Choose a trip owner')).toBeDisabled();
});

it('refuses an invalid guest name before retaining or dispatching a command', async () => {
  mount();
  await ready();
  fireEvent.click(screen.getByRole('button', { name: 'Add guest' }));
  fireEvent.change(screen.getByLabelText('Guest name'), { target: { value: ' Padded name' } });
  fireEvent.click(screen.getByRole('button', { name: 'Review change' }));
  await screen.findByRole('alert');
  expect(screen.queryByRole('button', { name: 'Save change' })).not.toBeInTheDocument();
  expect(saveCount()).toBe(0);
  expect(await offlineDb.mutationQueue.count()).toBe(0);
});
it('a late review cannot repopulate a draft after the itinerary layer changes', async () => {
  let release: (() => void) | undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let requested = false;
  remote.rpc.mockImplementation(async (name, args) => {
    const response = await actual(name, args);
    if (name === 'get_family_trip_guest_context_v1') {
      requested = true;
      await gate;
    }
    return response;
  });
  mount();
  await ready();
  fireEvent.click(screen.getByRole('button', { name: 'Add guest' }));
  fireEvent.change(screen.getByLabelText('Guest name'), { target: { value: 'Old private draft' } });
  fireEvent.click(screen.getByRole('button', { name: 'Review change' }));
  await waitFor(() => expect(requested).toBe(true));
  act(() => f.repo.setLayer(id(1), 'myDraft'));
  await act(async () => release?.());
  await screen.findByText('This people view has ended. Close and reopen it to continue.');
  expect(screen.queryByRole('button', { name: 'Save change' })).not.toBeInTheDocument();
  expect(screen.queryByDisplayValue('Old private draft')).not.toBeInTheDocument();
  expect(saveCount()).toBe(0);
});
it('a late committed reply preserves its original and cannot publish into an ended view', async () => {
  let release: (() => void) | undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  remote.rpc.mockImplementation(async (name, args) => {
    const response = await actual(name, args);
    if (name === 'save_family_trip_guest_v1') await gate;
    return response;
  });
  mount();
  await ready();
  fireEvent.click(screen.getByRole('button', { name: 'Add guest' }));
  fireEvent.change(screen.getByLabelText('Guest name'), { target: { value: 'Committed elsewhere' } });
  fireEvent.click(screen.getByRole('button', { name: 'Review change' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Save change' })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: 'Save change' }));
  await waitFor(() => expect(saved.size).toBe(1));
  act(() => notifyPrivateSessionEnd());
  await act(async () => release?.());
  await screen.findByText('This people view has ended. Close and reopen it to continue.');
  expect(changed).not.toHaveBeenCalled();
  expect(await offlineDb.mutationQueue.count()).toBe(1);
});

async function interruptedGuest(atServer: boolean) {
  lost = atServer;
  before = !atServer;
  const rendered = mount();
  await ready();
  fireEvent.click(screen.getByRole('button', { name: 'Add guest' }));
  fireEvent.change(screen.getByLabelText('Guest name'), { target: { value: 'Retained guest' } });
  fireEvent.click(screen.getByRole('button', { name: 'Review change' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Save change' })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: 'Save change' }));
  await screen.findByRole('button', { name: 'Check outcome' });
  await waitFor(async () => expect(await phase()).toBe('attempted'));
  rendered.unmount();
  return structuredClone((await journal()).entries.find((e) => e.state === 'pending')!);
}
it.each([false, true])(
  'held planner recovery resolves the original people outcome serverCommit=%s without loading a planner or resending',
  async (committed) => {
    const original = await interruptedGuest(committed);
    const retry = vi.fn();
    const recovery = createPlannerCommandRecovery(f.repo, id(1), { source: () => remote.source, current: () => true });
    render(<FamilyPlannerTaskRecovery problem={{ current: () => true, retry }} recovery={recovery} />);
    const inspect = await screen.findByRole('button', { name: 'Check outcome' });
    expect(saveCount()).toBe(1);
    expect(checkedTripPeopleEntry((await journal()).entries.find((e) => e.id === original.id)!).phase).toBe(
      'attempted'
    );
    fireEvent.click(committed ? inspect : screen.getByRole('button', { name: 'Cancel saved request' }));
    await waitFor(() => expect(retry).toHaveBeenCalledTimes(1));
    const done = (await journal()).entries.find((e) => e.id === original.id)!;
    expect(checkedTripPeopleEntry(done).phase).toBe(committed ? 'committed' : 'cancelled');
    expect(checkedTripPeopleEntry(done).original).toEqual(checkedTripPeopleEntry(original).original);
    expect(saveCount()).toBe(1);
    expect(await offlineDb.mutationQueue.count()).toBe(0);
  }
);
it('a successor private session can inspect a held people original without changing its original scope or resending', async () => {
  const original = await interruptedGuest(true);
  sid = id(34);
  const recovery = createPlannerCommandRecovery(f.repo, id(1), { source: () => remote.source, current: () => true });
  const task = await recovery.inspect();
  expect(task).not.toBeNull();
  expect(await task!.check()).toBe('committed');
  expect(saveCount()).toBe(1);
  expect(
    checkedTripPeopleEntry((await journal()).entries.find((e) => e.id === original.id)!).original.command.scope
      .session_id
  ).toBe(id(5));
});
it.each(['disposed', 'source', 'layer'])(
  'a changed %s cannot settle or send a discovered people original',
  async (change) => {
    const original = await interruptedGuest(true);
    let live = true;
    const recovery = createPlannerCommandRecovery(f.repo, id(1), { source: () => remote.source, current: () => live });
    const task = await recovery.inspect();
    expect(task).not.toBeNull();
    if (change === 'disposed') live = false;
    if (change === 'source') remote.source = 'https://other.invalid';
    if (change === 'layer') f.repo.setLayer(id(1), 'myDraft');
    await expect(task!.check()).rejects.toThrow();
    expect((await journal()).entries.find((e) => e.id === original.id)).toEqual(original);
    expect(saveCount()).toBe(1);
  }
);
