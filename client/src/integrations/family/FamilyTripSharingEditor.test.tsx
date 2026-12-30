import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { familyImportFixture } from '../../../tests/helpers/familyImport';
import { act, cleanup, fireEvent, render, screen, waitFor } from '../../../tests/helpers/render';
import { installTestLocks } from '../../../tests/helpers/webLocks';
import { notifyPrivateSessionEnd } from '../../db/privateSessionEvents';
import { useTripStore } from '../../store/tripStore';
import { _resetNetworkMode, setForcedOffline } from '../../sync/networkMode';
import { captureWriteSession } from '../../sync/writeSession';
import { FamilyTripSharingEditor } from './FamilyTripSharingEditor';
import { createPlannerCommandRecovery } from './plannerCommandRecovery';
import { activateFamilyFrontend } from './runtime';
import { parseTripLinkAcknowledgement } from './tripLinkLifecycleContract';
import { parseTripSharingCommand } from './tripSharingCommandContract';
import { checkedTripSharingEntry, readTripSharingJournal } from './tripSharingJournal';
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
const id = (n: number) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
let f: Awaited<ReturnType<typeof familyImportFixture>>, native: number, sid: string, revision: number;
let current: null | {
  link_id: string;
  expires_at: string;
  expired: boolean;
  permissions: Record<string, boolean> | null;
};
let purpose: 'public_read' | 'trip_invite';
let lost: boolean, before: boolean, cancelLost: boolean, issueAllowed: boolean;
const saved = new Map<string, unknown>();
const scope = () => ({
  version: 1,
  layer: 'published',
  trip_id: id(1),
  family_id: id(2),
  user_id: id(3),
  person_id: id(4),
  session_id: sid,
});
const journal = () => readTripSharingJournal(captureWriteSession());
const saves = () => remote.rpc.mock.calls.filter((c) => c[0] === 'save_family_trip_link_v1').length;
async function actual(name: string, p: Record<string, unknown>) {
  if (name === 'get_family_trip_link_context_v1')
    return {
      data: {
        format: 'family.trip-link-context.v1',
        scope: scope(),
        purpose,
        expected_trip_revision: 1,
        state: { revision, current: structuredClone(current) },
        admission: { issue: issueAllowed, revoke: true, website_controls: false },
      },
      error: null,
    };
  const c = parseTripSharingCommand(p.p_command);
  if (c.format !== 'family.trip-link-command.v1') throw Error('Unexpected sharing command');
  let ack = saved.get(c.operation_id);
  const row = (await journal()).entries.find((e) => e.id === c.operation_id)!;
  if (name === 'save_family_trip_link_v1') {
    expect(checkedTripSharingEntry(row).phase).toBe('attempted');
    if (before) {
      before = false;
      throw Error('Before send');
    }
    if (!ack) {
      if (c.expected_link_revision !== revision) throw Error('Stale link');
      revision++;
      current =
        c.desired.kind === 'issue'
          ? {
              link_id: c.desired.link_id,
              expires_at: c.desired.expires_at,
              expired: false,
              permissions: c.desired.permissions,
            }
          : null;
      ack = parseTripLinkAcknowledgement(
        {
          format: 'family.trip-link-ack.v1',
          operation_id: c.operation_id,
          trip_id: id(1),
          purpose,
          status: 'committed',
          changed: true,
          link_revision: revision,
          original_session_id: c.scope.session_id,
          read_current_required: true,
        },
        c
      );
      saved.set(c.operation_id, ack);
    }
    if (lost) {
      lost = false;
      throw Error('After server commit');
    }
    return { data: ack, error: null };
  }
  if (name === 'get_family_trip_link_outcome_v1') {
    if (p.p_cancel) {
      expect(['cancellation_pending', 'committed']).toContain(checkedTripSharingEntry(row).phase);
      if (!ack) {
        ack = parseTripLinkAcknowledgement(
          {
            format: 'family.trip-link-ack.v1',
            operation_id: c.operation_id,
            trip_id: id(1),
            purpose,
            status: 'cancelled',
            changed: null,
            link_revision: null,
            original_session_id: c.scope.session_id,
            read_current_required: true,
          },
          c
        );
        saved.set(c.operation_id, ack);
      }
      if (cancelLost) {
        cancelLost = false;
        throw Error('Lost cancellation');
      }
    }
    return {
      data: {
        format: 'family.trip-link-outcome.v1',
        operation_id: c.operation_id,
        current_scope: scope(),
        status: ack ? (ack as { status: string }).status : 'unknown',
        acknowledgement: ack ?? null,
      },
      error: null,
    };
  }
  throw Error('Unexpected RPC');
}
beforeEach(async () => {
  activateFamilyFrontend();
  _resetNetworkMode();
  installTestLocks();
  Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
  useTripStore.setState({ trip: null });
  remote.source = 'http://127.0.0.1:58071';
  sid = id(5);
  purpose = 'public_read';
  revision = 0;
  current = null;
  lost = false;
  before = false;
  cancelLost = false;
  issueAllowed = true;
  saved.clear();
  vi.stubEnv('VITE_FAMILY_TRIP_PEOPLE_QUALIFICATION', 'local-read-v1');
  vi.stubEnv('VITE_FAMILY_TRIP_SHARING_QUALIFICATION', 'local-original-v1');
  vi.stubEnv('VITE_FAMILY_TRIP_INVITATION_EXPORT_QUALIFICATION', 'local-preserve-v25');
  f = await familyImportFixture({
    format: 'family.native-owner.v1',
    source: remote.source,
    native_user: 343520,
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
  render(<FamilyTripSharingEditor tripId={native} phone={phone} purpose={purpose} repo={f.repo} />);
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const ready = () => waitFor(() => expect(screen.getByRole('button', { name: 'Create public link' })).toBeEnabled());
async function review(kind = 'Create public link') {
  click(kind);
  click('Review change');
  await screen.findByText('Check this change before saving it.');
  await waitFor(() => expect(screen.getByRole('button', { name: 'Save change' })).toBeEnabled());
}
async function issue() {
  await review();
  click('Save change');
  await screen.findByText('Saved. Current sharing has been refreshed.');
  await waitFor(() => expect(screen.getByRole('button', { name: 'Replace public link' })).toBeEnabled());
}
for (const phone of [false, true])
  it(`reviewed ${phone ? 'phone' : 'desktop'} visibility, explicit replacement and revocation preserve originals without raw tokens`, async () => {
    const r = mount(phone);
    await ready();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Costs' }));
    expect(saves()).toBe(0);
    await review();
    expect(saves()).toBe(0);
    click('Save change');
    click('Save change');
    const url = (await screen.findByLabelText('Public link URL')) as HTMLInputElement;
    expect(url.value).toContain('/shared/pr1_');
    expect(saves()).toBe(1);
    const firstUrl = url.value;
    const token = url.value.split('/').pop()!;
    const rows = (await journal()).entries;
    expect(JSON.stringify(rows)).not.toContain(token);
    expect(current?.permissions?.share_budget).toBe(true);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Replace public link' })).toBeEnabled());
    await review('Replace public link');
    click('Save change');
    await waitFor(() =>
      expect((screen.getByLabelText('Public link URL') as HTMLInputElement).value).not.toBe(firstUrl)
    );
    expect(saves()).toBe(2);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Disable public link' })).toBeEnabled());
    await review('Disable public link');
    click('Save change');
    await screen.findByText('Public link disabled');
    expect(current).toBeNull();
    expect((await journal()).entries).toHaveLength(3);
    expect(screen.queryByLabelText('Public link URL')).not.toBeInTheDocument();
    expect(r.container.querySelector('[data-trip-sharing-editor]')).toHaveAttribute(
      'data-trip-sharing-editor',
      phone ? 'phone' : 'desktop'
    );
  });
it('cold recovery inspects the exact lost reply without resending or inventing the lost bearer', async () => {
  let r = mount();
  await ready();
  lost = true;
  await review();
  click('Save change');
  await screen.findByRole('alert');
  expect(saves()).toBe(1);
  const beforeRow = (await journal()).entries[0];
  r.unmount();
  r = mount();
  await waitFor(() => expect(screen.getByRole('button', { name: 'Check outcome' })).toBeEnabled());
  click('Check outcome');
  await screen.findByText('Saved. Current sharing has been refreshed.');
  expect(saves()).toBe(1);
  expect(checkedTripSharingEntry((await journal()).entries[0]).phase).toBe('committed');
  expect((await journal()).entries[0].row).toEqual(beforeRow.row);
  expect(screen.queryByLabelText('Public link URL')).not.toBeInTheDocument();
  expect(screen.getByText(/URL is no longer available/)).toBeInTheDocument();
});
it('cancellation is durable before send, lost cancellation blocks retry, successor may resolve only', async () => {
  const r = mount();
  await ready();
  before = true;
  await review();
  click('Save change');
  await screen.findByRole('alert');
  await waitFor(() => expect(screen.getByRole('button', { name: 'Cancel saved request' })).toBeEnabled());
  cancelLost = true;
  click('Cancel saved request');
  await waitFor(() =>
    expect(screen.queryByRole('button', { name: 'Retry exact saved request' })).not.toBeInTheDocument()
  );
  expect(checkedTripSharingEntry((await journal()).entries[0]).phase).toBe('cancellation_pending');
  r.unmount();
  sid = id(6);
  mount();
  await waitFor(() => expect(screen.getByRole('button', { name: 'Check outcome' })).toBeEnabled());
  click('Check outcome');
  await waitFor(async () => expect(checkedTripSharingEntry((await journal()).entries[0]).phase).toBe('cancelled'));
  expect(saves()).toBe(1);
  expect((await journal()).entries[0].row.body).toHaveProperty('command.scope.session_id', id(5));
});
it('session teardown immediately removes the volatile URL and refuses copy', async () => {
  mount();
  await ready();
  await issue();
  expect(screen.getByLabelText('Public link URL')).toBeInTheDocument();
  act(() => notifyPrivateSessionEnd());
  expect(screen.queryByLabelText('Public link URL')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Copy' })).not.toBeInTheDocument();
});
it.each(['source', 'layer', 'selectedTrip'])(
  'a changed %s refuses reviewed dispatch without an original or RPC',
  async (change) => {
    mount();
    await ready();
    await review();
    if (change === 'source') remote.source = 'https://other.invalid';
    if (change === 'layer') f.repo.setLayer(id(1), 'myDraft');
    if (change === 'selectedTrip') useTripStore.setState({ trip: { id: native + 1 } as never });
    const save = screen.queryByRole('button', { name: 'Save change' });
    if (save) fireEvent.click(save);
    await act(async () => {
      await Promise.resolve();
    });
    expect(saves()).toBe(0);
    expect((await journal()).entries).toHaveLength(0);
  }
);
it('selected but closed writer discovers retained work without legacy network fallback', async () => {
  vi.stubEnv('VITE_FAMILY_TRIP_SHARING_QUALIFICATION', 'unqualified');
  mount();
  await screen.findByText('Sharing changes are unavailable here.');
  expect(remote.rpc).not.toHaveBeenCalled();
  expect(screen.queryByRole('button', { name: 'Create public link' })).not.toBeInTheDocument();
});
it('offline reload keeps the attempted original available for later resolution', async () => {
  const r = mount();
  await ready();
  before = true;
  await review();
  click('Save change');
  await screen.findByRole('alert');
  r.unmount();
  const count = remote.rpc.mock.calls.length;
  setForcedOffline(true);
  mount();
  await screen.findByRole('button', { name: 'Check outcome' });
  expect(screen.getByRole('button', { name: 'Check outcome' })).toBeDisabled();
  expect(remote.rpc.mock.calls).toHaveLength(count);
  expect((await journal()).entries).toHaveLength(1);
});
it('issue admission refuses creation but leaves an existing link revocable', async () => {
  current = {
    link_id: id(9),
    expires_at: '2027-01-01T00:00:00.000Z',
    expired: false,
    permissions: {
      share_map: true,
      share_bookings: false,
      share_packing: false,
      share_budget: false,
      share_collab: false,
      share_travel_only: false,
      share_hide_images: false,
    },
  };
  revision = 1;
  issueAllowed = false;
  mount();
  await waitFor(() => expect(screen.getByRole('button', { name: 'Disable public link' })).toBeEnabled());
  expect(screen.getByRole('button', { name: 'Replace public link' })).toBeDisabled();
  await review('Disable public link');
  click('Save change');
  await screen.findByText('Public link disabled');
  expect(current).toBeNull();
});

it('invitation management issues only a purpose-separated digest, replaces explicitly and revokes without public permissions', async () => {
  purpose = 'trip_invite';
  mount(true);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Create invitation link' })).toBeEnabled());
  expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  expect(saves()).toBe(0);
  await review('Create invitation link');
  click('Save change');
  const url = ((await screen.findByLabelText('Invitation link URL')) as HTMLInputElement).value;
  expect(url).toContain('/join/ti1_');
  await waitFor(() => expect(screen.getByRole('button', { name: 'Replace invitation link' })).toBeEnabled());
  const e = (await journal()).entries[0],
    c = checkedTripSharingEntry(e).original.command;
  expect(c).toMatchObject({ purpose: 'trip_invite', desired: { kind: 'issue', permissions: null } });
  expect(JSON.stringify(e)).not.toContain(url.split('/').pop()!);
  await review('Replace invitation link');
  click('Save change');
  await waitFor(() => expect((screen.getByLabelText('Invitation link URL') as HTMLInputElement).value).not.toBe(url));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Disable invitation link' })).toBeEnabled());
  await review('Disable invitation link');
  click('Save change');
  await screen.findByText('Invitation link disabled');
  expect(saves()).toBe(3);
  expect(current).toBeNull();
});

for (const serverCommit of [false, true])
  it(`held planner recovers an exact sharing original serverCommit=${serverCommit} without header reads or replay`, async () => {
    const r = mount();
    await ready();
    await review();
    before = !serverCommit;
    lost = serverCommit;
    click('Save change');
    await screen.findByRole('alert');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Check outcome' })).toBeEnabled());
    const original = (await journal()).entries[0];
    r.unmount();
    const recovery = createPlannerCommandRecovery(f.repo, id(1), { source: () => remote.source, current: () => true });
    const task = await recovery.inspect();
    expect(task).not.toBeNull();
    expect(task!.action).toBe('family.trip-link-command.v1');
    expect(saves()).toBe(1);
    expect(f.repo.core).not.toHaveBeenCalled();
    expect(await task!.check()).toBe(serverCommit ? 'committed' : 'unknown');
    if (!serverCommit) expect(await task!.retry()).toBe('cancelled');
    expect(saves()).toBe(1);
    const done = (await journal()).entries[0];
    expect(done.row).toEqual(original.row);
    expect(checkedTripSharingEntry(done).phase).toBe(serverCommit ? 'committed' : 'cancelled');
  });
