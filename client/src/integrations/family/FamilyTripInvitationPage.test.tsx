import 'fake-indexeddb/auto';
import { Route, Routes } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { familyImportFixture } from '../../../tests/helpers/familyImport';
import { act, cleanup, fireEvent, render, screen, waitFor } from '../../../tests/helpers/render';
import { installTestLocks } from '../../../tests/helpers/webLocks';
import { notifyPrivateSessionEnd } from '../../db/privateSessionEvents';
import JoinTripPage from '../../pages/JoinTripPage';
import { useTripStore } from '../../store/tripStore';
import { _resetNetworkMode, setForcedOffline } from '../../sync/networkMode';
import { captureWriteSession } from '../../sync/writeSession';
import { FamilyTripInvitationPage } from './FamilyTripInvitationPage';
import { activateFamilyFrontend } from './runtime';
import { parseTripInvitationAcknowledgement, parseTripInvitationCommand } from './tripInvitationCommand';
import { digestTripLinkSecret } from './tripLinkLifecycleContract';
import { metadataValueDigest } from './tripMetadataCommandContract';
import { checkedTripSharingEntry, readTripSharingJournal } from './tripSharingJournal';
const remote = vi.hoisted(() => ({
  source: 'http://127.0.0.1:58071',
  rpc: vi.fn(),
  auth: vi.fn(),
  legacy: vi.fn(),
  client: {} as { rpc: ReturnType<typeof vi.fn> },
}));
vi.mock('@family/backend/supabase/client', () => ({ getSupabaseBrowserClient: () => remote.client }));
vi.mock('@family/backend/supabase/env', () => ({ getSupabaseUrl: () => remote.source }));
vi.mock('./legacy/data/supabase/env', () => ({ getSupabaseUrl: () => remote.source }));
vi.mock('@family/backend/supabase/stayRpc', async (load) => ({
  ...(await load<object>()),
  stayAuthIdentity: () => remote.auth(),
}));
vi.mock('../../pages/join/useJoinTrip', () => ({
  useJoinTrip: () => {
    remote.legacy();
    throw Error('Legacy invitation path refused');
  },
}));
const id = (n: number) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0'),
  token = 'ti1_' + 'A'.repeat(43);
let f: Awaited<ReturnType<typeof familyImportFixture>>,
  sid: string,
  hash: string,
  revision: number,
  roster: string | null,
  lost: boolean,
  before: boolean,
  cancelLost: boolean,
  revoked: boolean,
  foreign: boolean,
  late: undefined | (() => void),
  pause: boolean;
const saved = new Map<string, ReturnType<typeof parseTripInvitationAcknowledgement>>();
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
const accepts = () => remote.rpc.mock.calls.filter((c) => c[0] === 'accept_family_trip_invitation_v1').length;
async function actual(name: string, p: Record<string, unknown>) {
  if (name === 'get_family_trip_invitation_context_v1') {
    expect(p).toEqual({ p_token_sha256: hash });
    if (pause) {
      pause = false;
      await new Promise<void>((r) => {
        late = r;
      });
    }
    if (revoked) throw Error('Revoked or expired invitation');
    const subject = { person_id: id(4), roster_id: roster, is_active: roster !== null };
    return {
      data: {
        format: 'family.trip-invitation-context.v1',
        scope: { ...scope(), family_id: foreign ? id(99) : id(2) },
        trip: { trip_id: id(1), name: 'Minimal family trip' },
        expected_revision: revision,
        link: { link_id: id(8), revision: 1, token_sha256: hash, expires_at: '2027-04-01T00:00:00.000Z' },
        subject,
        subject_sha256: await metadataValueDigest(subject),
        admission: {
          eligible: true,
          already_attending: roster !== null,
          acceptance_enabled: false,
          website_controls: false,
        },
      },
      error: null,
    };
  }
  const c = parseTripInvitationCommand(p.p_command);
  let ack = saved.get(c.operation_id);
  const entry = (await journal()).entries.find((e) => e.id === c.operation_id)!;
  if (name === 'accept_family_trip_invitation_v1') {
    expect(checkedTripSharingEntry(entry).phase).toBe('attempted');
    expect(c.scope.person_id).toBe(id(4));
    expect(c.token_sha256).toBe(hash);
    if (before) {
      before = false;
      throw Error('Before send');
    }
    if (!ack) {
      if (revoked || c.expected_revision !== revision) throw Error('Invitation changed');
      const old = revision;
      roster = id(9);
      revision++;
      ack = parseTripInvitationAcknowledgement(
        {
          format: 'family.trip-invitation-ack.v1',
          operation_id: c.operation_id,
          trip_id: id(1),
          person_id: id(4),
          link_id: id(8),
          original_session_id: c.scope.session_id,
          status: 'committed',
          changed: true,
          roster_id: roster,
          revision_before: old,
          revision_after: revision,
          read_current_required: true,
        },
        c
      );
      saved.set(c.operation_id, ack);
    }
    if (lost) {
      lost = false;
      throw Error('Lost committed reply');
    }
    return { data: ack, error: null };
  }
  if (name === 'get_family_trip_invitation_outcome_v1') {
    if (p.p_cancel) {
      expect(checkedTripSharingEntry(entry).phase).toBe('cancellation_pending');
      if (!ack) {
        ack = parseTripInvitationAcknowledgement(
          {
            format: 'family.trip-invitation-ack.v1',
            operation_id: c.operation_id,
            trip_id: id(1),
            person_id: id(4),
            link_id: id(8),
            original_session_id: c.scope.session_id,
            status: 'cancelled',
            changed: null,
            roster_id: null,
            revision_before: c.expected_revision,
            revision_after: null,
            read_current_required: true,
          },
          c
        );
        saved.set(c.operation_id, ack);
      }
      if (cancelLost) {
        cancelLost = false;
        throw Error('Lost cancellation reply');
      }
    }
    return {
      data: {
        format: 'family.trip-invitation-outcome.v1',
        operation_id: c.operation_id,
        current_scope: scope(),
        status: ack?.status ?? 'unknown',
        acknowledgement: ack ?? null,
      },
      error: null,
    };
  }
  throw Error('Unexpected invitation RPC');
}
beforeEach(async () => {
  activateFamilyFrontend();
  _resetNetworkMode();
  installTestLocks();
  Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
  useTripStore.setState({ trip: null });
  remote.source = 'http://127.0.0.1:58071';
  sid = id(5);
  hash = await digestTripLinkSecret('trip_invite', token);
  revision = 1;
  roster = null;
  lost = false;
  before = false;
  cancelLost = false;
  revoked = false;
  foreign = false;
  late = undefined;
  pause = false;
  saved.clear();
  remote.legacy.mockReset();
  vi.stubEnv('VITE_FAMILY_TRIP_PEOPLE_QUALIFICATION', 'local-read-v1');
  vi.stubEnv('VITE_FAMILY_TRIP_SHARING_QUALIFICATION', 'local-original-v1');
  vi.stubEnv('VITE_FAMILY_TRIP_INVITATION_EXPORT_QUALIFICATION', 'local-preserve-v25');
  f = await familyImportFixture({
    format: 'family.native-owner.v1',
    source: remote.source,
    native_user: 343523,
    user_id: id(3),
    family_id: id(2),
    person_id: id(4),
  });
  await f.repo.session();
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
const mount = (raw = token, ordinary = false) =>
  render(
    <Routes>
      <Route path="/join/:token" element={ordinary ? <JoinTripPage /> : <FamilyTripInvitationPage repo={f.repo} />} />
      <Route path="/trips/:id" element={<p>Current planner route</p>} />
    </Routes>,
    { initialEntries: ['/join/' + raw] }
  );
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const enabled = (name: string) => waitFor(() => expect(screen.getByRole('button', { name })).toBeEnabled());
async function review() {
  await enabled('Review joining this trip');
  click('Review joining this trip');
  await screen.findByText('Join this trip as yourself? Confirm to save your attendance request.');
  await enabled('Confirm joining');
}
it('minimal preview and explicit review never enroll automatically; one confirmation retains self-only original', async () => {
  mount();
  await enabled('Review joining this trip');
  expect(screen.getByText('Minimal family trip')).toBeInTheDocument();
  expect(accepts()).toBe(0);
  expect(f.repo.core).not.toHaveBeenCalled();
  await review();
  expect(accepts()).toBe(0);
  click('Confirm joining');
  click('Confirm joining');
  await screen.findByText('Your saved attendance request is confirmed. Open the trip to load the current plan.');
  await enabled('Open trip');
  expect(accepts()).toBe(1);
  const e = (await journal()).entries[0];
  expect(checkedTripSharingEntry(e).phase).toBe('committed');
  expect(JSON.stringify(e)).not.toContain(token);
  expect(screen.queryByText('Current planner route')).not.toBeInTheDocument();
  click('Open trip');
  await screen.findByText('Current planner route');
});
it('cold recovery after a lost acceptance reply and revoked link resolves without replay or valid preview', async () => {
  let r = mount();
  await review();
  lost = true;
  click('Confirm joining');
  await screen.findByRole('alert');
  await enabled('Check outcome');
  const e = (await journal()).entries[0];
  r.unmount();
  revoked = true;
  r = mount();
  await enabled('Check outcome');
  click('Check outcome');
  await screen.findByText('Your saved attendance request is confirmed. Open the trip to load the current plan.');
  expect(accepts()).toBe(1);
  expect((await journal()).entries[0].row).toEqual(e.row);
  expect(checkedTripSharingEntry((await journal()).entries[0]).phase).toBe('committed');
});
it('a successor may cancel and inspect but cannot resend the original session request', async () => {
  const r = mount();
  await review();
  before = true;
  click('Confirm joining');
  await screen.findByRole('alert');
  await enabled('Cancel saved request');
  cancelLost = true;
  click('Cancel saved request');
  await waitFor(async () =>
    expect(checkedTripSharingEntry((await journal()).entries[0]).phase).toBe('cancellation_pending')
  );
  r.unmount();
  sid = id(6);
  mount();
  await enabled('Check outcome');
  expect(screen.queryByRole('button', { name: 'Retry exact saved request' })).not.toBeInTheDocument();
  click('Check outcome');
  await waitFor(async () => expect(checkedTripSharingEntry((await journal()).entries[0]).phase).toBe('cancelled'));
  expect(accepts()).toBe(1);
  expect((await journal()).entries[0].row.body).toHaveProperty('command.scope.session_id', id(5));
});
it('already attending offers a fresh explicit open with no write', async () => {
  roster = id(9);
  mount();
  await enabled('Open trip');
  expect(screen.getByText('You are already attending this trip.')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Review joining this trip' })).not.toBeInTheDocument();
  click('Open trip');
  await screen.findByText('Current planner route');
  expect(accepts()).toBe(0);
});
it.each(['foreign', 'revoked', 'wrongPurpose', 'closed', 'hosted'])(
  '%s invitation refuses before an attendance request',
  async (kind) => {
    if (kind === 'foreign') foreign = true;
    if (kind === 'revoked') revoked = true;
    if (kind === 'closed') vi.stubEnv('VITE_FAMILY_TRIP_SHARING_QUALIFICATION', 'closed');
    if (kind === 'hosted') remote.source = 'https://other.invalid';
    mount(kind === 'wrongPurpose' ? 'pr1_' + 'A'.repeat(43) : token);
    if (kind === 'closed' || kind === 'hosted') await screen.findByText('Invitation acceptance is unavailable here.');
    else await screen.findByRole('alert');
    expect(screen.queryByRole('button', { name: 'Review joining this trip' })).not.toBeInTheDocument();
    expect(accepts()).toBe(0);
    expect((await journal()).entries).toHaveLength(0);
    if (['wrongPurpose', 'closed', 'hosted'].includes(kind)) expect(remote.rpc).not.toHaveBeenCalled();
  }
);
it('logout clears the private preview and refuses a queued confirmation', async () => {
  mount();
  await review();
  act(() => notifyPrivateSessionEnd());
  expect(screen.queryByText('Minimal family trip')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Confirm joining' })).not.toBeInTheDocument();
  expect(accepts()).toBe(0);
});
it('a late preview cannot publish after the page closes', async () => {
  pause = true;
  const r = mount();
  await waitFor(() => expect(late).toBeTypeOf('function'));
  r.unmount();
  await act(async () => {
    late?.();
    await Promise.resolve();
  });
  expect(screen.queryByText('Minimal family trip')).not.toBeInTheDocument();
  expect(accepts()).toBe(0);
});
it('offline cold start retains the pending original and makes no new authenticated request', async () => {
  const r = mount();
  await review();
  before = true;
  click('Confirm joining');
  await screen.findByRole('alert');
  await enabled('Check outcome');
  r.unmount();
  const count = remote.rpc.mock.calls.length;
  setForcedOffline(true);
  mount();
  await screen.findByRole('button', { name: 'Check outcome' });
  expect(screen.getByRole('button', { name: 'Check outcome' })).toBeDisabled();
  expect(remote.rpc.mock.calls).toHaveLength(count);
  expect((await journal()).entries).toHaveLength(1);
});
it('ordinary route for a selected closed cohort never mounts legacy acceptance', async () => {
  vi.stubEnv('VITE_FAMILY_TRIP_SHARING_QUALIFICATION', 'closed');
  mount(token, true);
  await screen.findByText('Invitation acceptance is unavailable here.');
  expect(remote.legacy).not.toHaveBeenCalled();
  expect(remote.rpc).not.toHaveBeenCalled();
});
