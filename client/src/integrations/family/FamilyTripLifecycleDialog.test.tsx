import {
  parseTripLifecycleAck,
  type TripLifecycleAck,
  type TripLifecycleCommand,
} from '@family/backend/lib/trips/lifecycle';
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { buildTrip } from '../../../tests/helpers/factories';
import { familyImportFixture } from '../../../tests/helpers/familyImport';
import { act, cleanup, fireEvent, render, screen, waitFor } from '../../../tests/helpers/render';
import { installTestLocks } from '../../../tests/helpers/webLocks';
import { offlineDb } from '../../db/offlineDb';
import { notifyPrivateSessionEnd } from '../../db/privateSessionEvents';
import { _resetNetworkMode, setForcedOffline } from '../../sync/networkMode';
import { captureWriteSession } from '../../sync/writeSession';
import { createAuthenticatedTripLifecycleWorkspace as openWorkspace } from './authenticatedTripLifecycleWorkspace';
import { FamilyTripLifecycleDialog } from './FamilyTripLifecycleDialog';
import { activateFamilyFrontend } from './runtime';
import { checkedTripLifecycleEntry, readTripLifecycleJournal } from './tripLifecycleJournal';
const t = vi.hoisted(() => ({
  source: 'http://127.0.0.1:58071',
  native: false,
  rpc: vi.fn(),
  auth: vi.fn(),
  client: {} as { rpc: ReturnType<typeof vi.fn> },
}));
vi.mock('@family/backend/supabase/client', () => ({ getSupabaseBrowserClient: () => t.client }));
vi.mock('@family/backend/supabase/env', () => ({ getSupabaseUrl: () => t.source }));
vi.mock('./legacy/data/supabase/env', () => ({ getSupabaseUrl: () => t.source }));
vi.mock('@family/backend/supabase/stayRpc', async (load) => ({
  ...(await load<object>()),
  stayAuthIdentity: () => t.auth(),
}));
vi.mock('../../native/platform', () => ({ isNativeApp: () => t.native }));
const id = (n: number) => `fc308000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const baseScope = {
  version: 1 as const,
  layer: 'published' as const,
  trip_id: id(1),
  family_id: id(2),
  user_id: id(3),
  person_id: id(4),
  session_id: id(5),
};
let f: Awaited<ReturnType<typeof familyImportFixture>>,
  sid: string,
  enabled: boolean,
  disposed: boolean,
  native: number,
  revision: number,
  archived: string | null,
  deleted: string | null;
let stored: Map<string, TripLifecycleAck>;
const now = '2026-12-09T15:40:00Z';
const env = () => ({ source: () => t.source, disposed: () => disposed, canDispatch: () => enabled });
const open = () => openWorkspace(f.repo, env(), id(1));
const context = () => ({
  format: 'family.trip-lifecycle-context.v1' as const,
  scope: { ...baseScope, session_id: sid },
  trip: { revision, archived_at: archived, deleted_at: deleted },
  admission: { commands: true as const, native_controls: false as const },
});
const rows = () => offlineDb.mutationQueue.toArray();
const journal = () => readTripLifecycleJournal(captureWriteSession());
const entry = async () => (await journal()).entries[0];
const phase = async () => checkedTripLifecycleEntry(await entry()).phase;
async function actual(
  name: string,
  args: { p_command?: TripLifecycleCommand; p_cancel?: boolean; p_trip_id?: string }
) {
  if (name === 'get_family_trip_lifecycle_context_v1') return { data: context(), error: null };
  if (!args.p_command) throw Error('Expected lifecycle original');
  const p = args.p_command;
  let ack = stored.get(p.operation_id);
  if (name === 'save_family_trip_lifecycle_v1') {
    expect(await phase()).toBe('attempted');
    if (!ack) {
      if (p.expected_revision !== revision) return { data: null, error: { code: 'PT409', message: 'Trip changed' } };
      const changed =
        p.action === 'archive'
          ? archived === null
          : p.action === 'unarchive'
            ? archived !== null
            : p.action === 'trash'
              ? deleted === null
              : deleted !== null;
      if (changed) {
        revision++;
        if (p.action === 'archive') archived = now;
        if (p.action === 'unarchive') archived = null;
        if (p.action === 'trash') deleted = now;
        if (p.action === 'restore') deleted = null;
      }
      ack = parseTripLifecycleAck(
        {
          format: 'family.trip-lifecycle-ack.v1',
          operation_id: p.operation_id,
          trip_id: id(1),
          action: p.action,
          status: 'committed',
          changed,
          revision_before: p.expected_revision,
          revision_after: revision,
          archived_at: archived,
          deleted_at: deleted,
          read_current_required: true,
        },
        p
      );
      stored.set(p.operation_id, ack);
    }
    return { data: ack, error: null };
  }
  if (name === 'get_family_trip_lifecycle_outcome_v1') {
    if (args.p_cancel && !ack) {
      expect(await phase()).toBe('cancellation_pending');
      ack = parseTripLifecycleAck(
        {
          format: 'family.trip-lifecycle-ack.v1',
          operation_id: p.operation_id,
          trip_id: id(1),
          action: p.action,
          status: 'cancelled',
          changed: null,
          revision_before: p.expected_revision,
          revision_after: null,
          archived_at: null,
          deleted_at: null,
          read_current_required: true,
        },
        p
      );
      stored.set(p.operation_id, ack);
    }
    return {
      data: {
        format: 'family.trip-lifecycle-outcome.v1',
        operation_id: p.operation_id,
        current_scope: { ...baseScope, session_id: sid },
        status: ack?.status ?? 'unknown',
        acknowledgement: ack ?? null,
      },
      error: null,
    };
  }
  throw Error('Unexpected lifecycle RPC ' + name);
}
async function prepare(
  w: Awaited<ReturnType<typeof open>>,
  action: 'archive' | 'unarchive' | 'trash' | 'restore' = 'archive'
) {
  return w.prepare({ operation_id: id(6), action, context: await w.observe() });
}
beforeEach(async () => {
  _resetNetworkMode();
  installTestLocks();
  Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
  for (const [k, v] of Object.entries({
    VITE_FAMILY_EXPENSE_READ_QUALIFICATION: 'local-v5',
    VITE_FAMILY_EXPENSE_COMMAND_QUALIFICATION: 'local-original-v1',
    VITE_FAMILY_EXPENSE_FX_RECOVERY_QUALIFICATION: 'local-original-v1',
    VITE_FAMILY_TRIP_LIFECYCLE_EXPORT_QUALIFICATION: 'local-preserve-v18',
    VITE_FAMILY_TRIP_LIFECYCLE_QUALIFICATION: 'local-original-v1',
  }))
    vi.stubEnv(k, v);
  t.source = 'http://127.0.0.1:58071';
  t.native = false;
  sid = id(5);
  enabled = true;
  disposed = false;
  revision = 3;
  archived = null;
  deleted = null;
  stored = new Map();
  f = await familyImportFixture({
    format: 'family.native-owner.v1',
    source: t.source,
    native_user: 308301,
    user_id: id(3),
    person_id: id(4),
    family_id: id(2),
  });
  await f.repo.session();
  native = (await f.repo.views()).ids.register('trip', id(1));
  vi.spyOn(f.repo, 'tripHeader').mockRejectedValue(Error('Active-only header must not be used for recovery'));
  t.auth.mockReset().mockImplementation(async () => ({ user_id: id(3), session_id: sid }));
  t.client = { rpc: t.rpc };
  t.rpc.mockReset().mockImplementation(actual);
});
afterEach(async () => {
  vi.restoreAllMocks();
  await f.close();
  vi.unstubAllEnvs();
  _resetNetworkMode();
});

const confirmed = vi.fn(),
  closed = vi.fn();
beforeEach(async () => {
  activateFamilyFrontend();
  confirmed.mockReset();
  closed.mockReset();
  const views = await f.repo.views();
  vi.spyOn(f.repo, 'listTrips').mockImplementation(async (archive = false) => ({
    trips:
      !deleted && archive === !!archived
        ? [
            views.trip({
              id: id(1),
              family_id: id(2),
              title: 'Preserved trip',
              description: null,
              start_date: null,
              end_date: null,
              cover_image: null,
              is_archived: archived ? 1 : 0,
              currency: 'USD',
              reminder_days: 3,
              status: 'planned',
            }),
          ]
        : [],
  }));
  await offlineDb.trips.put(buildTrip({ id: native, title: 'Preserved trip' }));
});
afterEach(cleanup);
const show = (action: 'archive' | 'unarchive' | 'trash' | 'restore' = 'archive') =>
  render(
    <FamilyTripLifecycleDialog
      tripId={native}
      tripTitle="Preserved trip"
      action={action}
      repo={f.repo}
      onClose={closed}
      onConfirmed={confirmed}
    />
  );
const click = async (name: string) => {
  const b = await screen.findByRole('button', { name });
  await waitFor(() => expect(b).toBeEnabled());
  fireEvent.click(b);
};
it.each([
  ['archive', 'Archive trip'],
  ['unarchive', 'Unarchive trip'],
  ['trash', 'Move to Trash'],
  ['restore', 'Restore trip'],
] as const)('confirms %s only after fresh context/list reads and canonical cache update', async (action, label) => {
  if (action === 'unarchive') archived = now;
  if (action === 'restore') deleted = now;
  show(action);
  await screen.findByText('Preserved trip');
  const button = await screen.findByRole('button', { name: label });
  await waitFor(() => expect(button).toBeEnabled());
  expect(t.rpc.mock.calls.every(([name]) => name === 'get_family_trip_lifecycle_context_v1')).toBe(true);
  fireEvent.click(button);
  await waitFor(() => expect(confirmed).toHaveBeenCalledOnce());
  expect(await phase()).toBe('committed');
  expect(f.repo.tripHeader).not.toHaveBeenCalled();
  const cached = await offlineDb.trips.get(native);
  if (action === 'trash') expect(cached).toBeUndefined();
  else expect(cached?.is_archived).toBe(action === 'archive' ? 1 : 0);
  expect(await rows()).toEqual([]);
});
it('keeps a lost committed reply across unmount and recovers explicitly without resending', async () => {
  t.rpc.mockImplementation(async (name, args) => {
    const result = await actual(name, args);
    if (name === 'save_family_trip_lifecycle_v1') throw Error('Lost reply');
    return result;
  });
  const view = show();
  await click('Archive trip');
  await screen.findByRole('alert');
  const original = await entry();
  expect(confirmed).not.toHaveBeenCalled();
  view.unmount();
  t.rpc.mockImplementation(actual);
  show('trash');
  await screen.findByRole('button', { name: 'Check saved result' });
  expect(screen.getByRole('dialog')).toHaveAccessibleName('Archive trip');
  expect(await entry()).toEqual(original);
  await click('Check saved result');
  await waitFor(() => expect(confirmed).toHaveBeenCalledOnce());
  expect(t.rpc.mock.calls.filter(([n]) => n === 'save_family_trip_lifecycle_v1')).toHaveLength(1);
});
it('keeps unknown outcomes and exposes only an explicit retry of the same request', async () => {
  let once = true;
  t.rpc.mockImplementation(async (name, args) => {
    if (name === 'save_family_trip_lifecycle_v1' && once) {
      once = false;
      throw Error('Not received');
    }
    return actual(name, args);
  });
  show();
  await click('Archive trip');
  await screen.findByRole('alert');
  const original = await entry();
  await click('Check saved result');
  await screen.findByText('No confirmed result was found. Your original request is still saved.');
  expect(await entry()).toEqual(original);
  await click('Retry saved action');
  await waitFor(() => expect(confirmed).toHaveBeenCalledOnce());
  const sends = t.rpc.mock.calls.filter(([n]) => n === 'save_family_trip_lifecycle_v1');
  expect(sends).toHaveLength(2);
  expect(sends[0][1]).toEqual(sends[1][1]);
});
it('retains lost cancellation and recovers it without exposing a send', async () => {
  let once = true;
  t.rpc.mockImplementation(async (name, args) => {
    if (name === 'save_family_trip_lifecycle_v1') throw Error('Not received');
    const result = await actual(name, args);
    if (args.p_cancel && once) {
      once = false;
      throw Error('Lost cancel');
    }
    return result;
  });
  show();
  await click('Archive trip');
  await screen.findByRole('alert');
  await click('Cancel saved action');
  await screen.findByText('Cancellation is awaiting confirmation. This request will not be resent.');
  expect(screen.queryByRole('button', { name: 'Retry saved action' })).not.toBeInTheDocument();
  await click('Check saved result');
  await screen.findByText('This action was cancelled and cannot be sent.');
  expect(confirmed).not.toHaveBeenCalled();
  expect(await rows()).toEqual([]);
});
it('withdraws a prepared original offline without an authenticated request', async () => {
  await prepare(await open());
  setForcedOffline(true);
  const calls = t.rpc.mock.calls.length;
  show();
  await click('Withdraw unsubmitted action');
  await screen.findByText('This unsubmitted request was withdrawn.');
  expect(t.rpc).toHaveBeenCalledTimes(calls);
  expect(await phase()).toBe('withdrawn');
});
it('requires a fresh explicit review after the displayed revision changes', async () => {
  show();
  const button = await screen.findByRole('button', { name: 'Archive trip' });
  await waitFor(() => expect(button).toBeEnabled());
  revision++;
  fireEvent.click(button);
  await screen.findByRole('alert');
  expect(await rows()).toEqual([]);
  expect(t.rpc.mock.calls.some(([n]) => n === 'save_family_trip_lifecycle_v1')).toBe(false);
  await click('Review current trip');
  await click('Archive trip');
  await waitFor(() => expect(confirmed).toHaveBeenCalledOnce());
});
it('preserves pending edits and offers read confirmation rather than resending an already committed action', async () => {
  const edit = {
    id: id(14),
    tripId: native,
    url: '/trips/' + native,
    method: 'PUT' as const,
    body: { title: 'Kept local title' },
    status: 'pending' as const,
    attempts: 0,
    createdAt: 1,
    lastError: null,
  };
  vi.mocked(f.repo.listTrips).mockImplementationOnce(async () => {
    await offlineDb.mutationQueue.add(edit);
    return { trips: [] };
  });
  show();
  await click('Archive trip');
  await screen.findByRole('alert');
  expect(await phase()).toBe('committed');
  expect(confirmed).not.toHaveBeenCalled();
  expect((await offlineDb.trips.get(native))?.is_archived).toBe(0);
  expect(await rows()).toEqual([edit]);
  await offlineDb.mutationQueue.delete(edit.id);
  await click('Refresh current Trip list');
  await waitFor(() => expect(confirmed).toHaveBeenCalledOnce());
  expect(t.rpc.mock.calls.filter(([n]) => n === 'save_family_trip_lifecycle_v1')).toHaveLength(1);
});
it('clears private titles and saved actions when the mounted account view ends', async () => {
  show();
  await click('Archive trip');
  await waitFor(() => expect(confirmed).toHaveBeenCalledOnce());
  await act(async () => notifyPrivateSessionEnd());
  await screen.findByText('This view ended. Reopen it from your current Family account.');
  expect(screen.queryByText('Preserved trip')).not.toBeInTheDocument();
  expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
});
it('a failed fresh list read preserves committed proof and refresh retries only reads', async () => {
  vi.mocked(f.repo.listTrips).mockRejectedValueOnce(Error('List unavailable'));
  show();
  await click('Archive trip');
  await screen.findByRole('alert');
  expect(confirmed).not.toHaveBeenCalled();
  expect(await phase()).toBe('committed');
  await click('Refresh current Trip list');
  await waitFor(() => expect(confirmed).toHaveBeenCalledOnce());
  expect(t.rpc.mock.calls.filter(([n]) => n === 'save_family_trip_lifecycle_v1')).toHaveLength(1);
});
