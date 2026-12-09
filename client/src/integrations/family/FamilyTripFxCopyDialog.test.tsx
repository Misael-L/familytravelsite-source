import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import wire from '../../../../family-backend/tests/expenseFxCopySqlFixture.json';
import { familyImportFixture } from '../../../tests/helpers/familyImport';
import { act, cleanup, fireEvent, render, screen, waitFor } from '../../../tests/helpers/render';
import { installTestLocks } from '../../../tests/helpers/webLocks';
import { offlineDb } from '../../db/offlineDb';
import { notifyPrivateSessionEnd } from '../../db/privateSessionEvents';
import { _resetNetworkMode, setForcedOffline } from '../../sync/networkMode';
import { captureWriteSession } from '../../sync/writeSession';
import { createAuthenticatedTripFxCopyWorkspace } from './authenticatedTripFxCopyWorkspace';
import { FamilyTripFxCopyDialog } from './FamilyTripFxCopyDialog';
import { checkedTripFxCopyEntry, readTripFxCopyJournal } from './tripFxCopyJournal';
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
const source = wire.records.copy_outcome.scope.trip_id,
  destination = wire.records.copy_receipt.trip_id,
  next = 'fc275000-0000-4000-8000-000000000097';
let h: Awaited<ReturnType<typeof familyImportFixture>>,
  native: number,
  operation: string,
  committed: boolean,
  sid: string,
  order: string[];
const copied = vi.fn(),
  closed = vi.fn();
const original = async () => (await readTripFxCopyJournal(captureWriteSession())).entries[0];
const phase = async () => checkedTripFxCopyEntry(await original()).phase;
const args = () => ({ operation_id: wire.records.copy_outcome.operation_id, title: 'Iceland (copy)' });
const deferred = <T,>() => {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
};
const outcome = () => {
  const o = structuredClone(wire.records.copy_outcome);
  o.operation_id = operation;
  o.origins.forEach((row) => (row.operation_id = operation));
  o.scope.session_id = sid;
  return o;
};
async function reply(name: string, p: Record<string, unknown>) {
  order.push(name);
  if (name === 'copy_family_trip_with_fx_v2') {
    operation = String(p.p_operation_id);
    expect(await phase()).toBe('attempted');
    committed = true;
    return { data: structuredClone(wire.records.copy_receipt), error: null };
  }
  if (name === 'get_family_trip_fx_copy_outcome_v2')
    return committed
      ? { data: outcome(), error: null }
      : { data: null, error: { code: '42501', message: 'Saved result unavailable' } };
  throw Error('Unexpected predecessor request ' + name);
}
function show() {
  return render(
    <FamilyTripFxCopyDialog tripId={native} tripTitle="Iceland" repo={h.repo} onClose={closed} onCopied={copied} />
  );
}
const ready = () => screen.findByRole('button', { name: 'Copy trip' });
const click = async (name: string) => {
  const button = await screen.findByRole('button', { name });
  await waitFor(() => expect(button).toBeEnabled());
  fireEvent.click(button);
};
beforeEach(async () => {
  _resetNetworkMode();
  installTestLocks();
  service.source = 'http://127.0.0.1:58071';
  service.native = false;
  operation = wire.records.copy_outcome.operation_id;
  committed = false;
  sid = wire.records.copy_outcome.scope.session_id;
  order = [];
  copied.mockReset().mockImplementation(() => {
    order.push('publish');
  });
  closed.mockReset();
  vi.stubEnv('VITE_FAMILY_EXPENSE_READ_QUALIFICATION', 'local-v5');
  vi.stubEnv('VITE_FAMILY_EXPENSE_COMMAND_QUALIFICATION', 'local-original-v1');
  vi.stubEnv('VITE_FAMILY_EXPENSE_FX_RECOVERY_QUALIFICATION', 'local-original-v1');
  const s = wire.records.copy_outcome.scope;
  h = await familyImportFixture({
    format: 'family.native-owner.v1',
    source: service.source,
    native_user: 275302,
    user_id: s.user_id,
    person_id: s.person_id,
    family_id: s.family_id,
  });
  await h.repo.session();
  native = (await h.repo.views()).ids.register('trip', source);
  vi.spyOn(h.repo, 'tripHeader').mockImplementation(async (id) => {
    order.push(id === destination ? 'destination' : 'source');
    return {
      id: String(id),
      family_id: s.family_id,
      title: id === destination ? 'Copied Iceland' : 'Iceland',
    } as never;
  });
  vi.spyOn(h.repo.readers.trips, 'listFamilyTrips').mockImplementation(async () => {
    order.push('list');
    return {
      trips: [
        { id: source, family_id: s.family_id, title: 'Iceland' },
        ...(committed ? [{ id: destination, family_id: s.family_id, title: 'Copied Iceland' }] : []),
      ],
      archivedTrips: [],
    } as never;
  });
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
it('opening reads only the local journal and never authenticates or copies automatically', async () => {
  show();
  await ready();
  expect(service.auth).not.toHaveBeenCalled();
  expect(service.rpc).not.toHaveBeenCalled();
  expect(screen.getByRole('dialog')).toHaveAccessibleName('Copy this trip?');
});
it('one click confirms the destination and fresh list before exposing success', async () => {
  show();
  await click('Copy trip');
  await waitFor(() => expect(copied).toHaveBeenCalledTimes(1));
  expect(await phase()).toBe('committed');
  expect(await offlineDb.mutationQueue.count()).toBe(0);
  expect(order.slice(-3)).toEqual(['destination', 'list', 'publish']);
  expect(service.rpc.mock.calls.map((c) => c[0])).toEqual([
    'copy_family_trip_with_fx_v2',
    'get_family_trip_fx_copy_outcome_v2',
  ]);
  expect(copied.mock.calls[0][0].trips.some((t: { family_uuid: string }) => t.family_uuid === destination)).toBe(true);
});
it('does not publish before the destination list resolves', async () => {
  const gate = deferred<never>(),
    read = vi.mocked(h.repo.readers.trips.listFamilyTrips).getMockImplementation()!;
  vi.mocked(h.repo.readers.trips.listFamilyTrips).mockImplementationOnce(() => gate.promise);
  show();
  await click('Copy trip');
  await waitFor(() => expect(order).toContain('destination'));
  expect(copied).not.toHaveBeenCalled();
  await act(async () => gate.resolve((await read(wire.records.copy_outcome.scope.family_id)) as never));
  await waitFor(() => expect(copied).toHaveBeenCalledOnce());
});
it('a failed list confirmation leaves a committed copy with refresh, never another copy send', async () => {
  vi.mocked(h.repo.readers.trips.listFamilyTrips).mockRejectedValueOnce(Error('List unavailable'));
  show();
  await click('Copy trip');
  await screen.findByRole('alert');
  expect(await phase()).toBe('committed');
  expect(copied).not.toHaveBeenCalled();
  await click('Refresh copied trip');
  await waitFor(() => expect(copied).toHaveBeenCalledOnce());
  expect(service.rpc.mock.calls.filter((c) => c[0] === 'copy_family_trip_with_fx_v2')).toHaveLength(1);
});
it.each(['missing', 'family', 'duplicate'] as const)('a %s destination confirmation refuses success', async (kind) => {
  if (kind === 'family')
    vi.mocked(h.repo.tripHeader).mockImplementation(
      async (id) =>
        ({ id: String(id), family_id: id === destination ? next : wire.records.copy_outcome.scope.family_id }) as never
    );
  else
    vi.mocked(h.repo.readers.trips.listFamilyTrips).mockImplementation(
      async () =>
        ({
          trips:
            kind === 'duplicate'
              ? [
                  { id: destination, family_id: wire.records.copy_outcome.scope.family_id },
                  { id: destination, family_id: wire.records.copy_outcome.scope.family_id },
                ]
              : [],
          archivedTrips: [],
        }) as never
    );
  show();
  await click('Copy trip');
  await screen.findByRole('alert');
  expect(copied).not.toHaveBeenCalled();
  expect(await phase()).toBe('committed');
  expect(await offlineDb.mutationQueue.count()).toBe(0);
});
it('cold reopening after a lost reply shows inspection and keeps the exact operation', async () => {
  service.rpc.mockImplementationOnce(async (n, p) => {
    await reply(n, p);
    throw Error('Reply lost');
  });
  const first = show();
  await click('Copy trip');
  await screen.findByRole('alert');
  const held = await original();
  first.unmount();
  service.rpc.mockClear();
  service.auth.mockClear();
  show();
  await screen.findByRole('button', { name: 'Check saved result' });
  expect(service.rpc).not.toHaveBeenCalled();
  expect(service.auth).not.toHaveBeenCalled();
  await click('Check saved result');
  await waitFor(() => expect(copied).toHaveBeenCalledOnce());
  expect((await original()).row).toEqual(held.row);
  expect(service.rpc.mock.calls.map((c) => c[0])).toEqual(['get_family_trip_fx_copy_outcome_v2']);
});
it('an unavailable outcome stays held until the user explicitly retries the same request', async () => {
  service.rpc.mockRejectedValueOnce(Error('Not delivered'));
  show();
  await click('Copy trip');
  await screen.findByRole('alert');
  const held = await original();
  await click('Check saved result');
  expect(await screen.findByRole('alert')).toHaveTextContent('Copy not confirmed');
  expect(service.rpc).toHaveBeenCalledTimes(2);
  expect(await phase()).toBe('attempted');
  await click('Retry saved copy');
  await waitFor(() => expect(copied).toHaveBeenCalledOnce());
  expect((await original()).id).toBe(held.id);
  expect((await original()).row).toEqual(held.row);
});
it('duplicate clicks dispatch only one retained copy', async () => {
  const gate = deferred<void>();
  service.rpc.mockImplementationOnce(async (n, p) => {
    await gate.promise;
    return reply(n, p);
  });
  show();
  const button = await ready();
  fireEvent.click(button);
  fireEvent.click(button);
  await waitFor(() => expect(service.rpc).toHaveBeenCalledTimes(1));
  gate.resolve();
  await waitFor(() => expect(copied).toHaveBeenCalledOnce());
  expect(service.rpc).toHaveBeenCalledTimes(2);
});
it('unmounting during RPC prevents late publication and preserves recovery', async () => {
  const gate = deferred<void>();
  service.rpc.mockImplementationOnce(async (n, p) => {
    await gate.promise;
    return reply(n, p);
  });
  const view = show();
  await click('Copy trip');
  await waitFor(() => expect(service.rpc).toHaveBeenCalledTimes(1));
  view.unmount();
  await act(async () => gate.resolve());
  await waitFor(async () => expect(await phase()).toBe('attempted'));
  expect(copied).not.toHaveBeenCalled();
  expect(service.rpc).toHaveBeenCalledTimes(1);
  show();
  await screen.findByRole('button', { name: 'Check saved result' });
  await click('Check saved result');
  await waitFor(() => expect(copied).toHaveBeenCalledOnce());
});
it('private-session expiry immediately clears visible originals and never publishes late', async () => {
  show();
  await ready();
  act(() => notifyPrivateSessionEnd());
  await screen.findByText('This view ended. Reopen Copy trip in your current account.');
  expect(screen.queryByText('Iceland')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Copy trip' })).not.toBeInTheDocument();
  expect(service.rpc).not.toHaveBeenCalled();
});
it('an old prepared request can be withdrawn offline without Auth or RPC', async () => {
  const w = await createAuthenticatedTripFxCopyWorkspace(
    h.repo,
    { source: () => service.source, disposed: () => false, canDispatch: () => true },
    source
  );
  await w.prepare(args());
  service.rpc.mockClear();
  service.auth.mockClear();
  setForcedOffline(true);
  show();
  await screen.findByRole('button', { name: 'Withdraw unsubmitted copy' });
  await click('Withdraw unsubmitted copy');
  await screen.findByText('This unsubmitted request was withdrawn. Its original remains saved on this device.');
  expect(await phase()).toBe('withdrawn');
  expect(service.rpc).not.toHaveBeenCalled();
  expect(service.auth).not.toHaveBeenCalled();
});
it('a successor cannot send an old prepared original but retains local withdrawal', async () => {
  const w = await createAuthenticatedTripFxCopyWorkspace(
    h.repo,
    { source: () => service.source, disposed: () => false, canDispatch: () => true },
    source
  );
  const held = await w.prepare(args());
  sid = next;
  show();
  await click('Send saved copy');
  await screen.findByRole('alert');
  expect(await phase()).toBe('prepared');
  expect(service.rpc).not.toHaveBeenCalled();
  await click('Withdraw unsubmitted copy');
  await waitFor(async () => expect(await phase()).toBe('withdrawn'));
  expect((await original()).row).toEqual(held.row);
});
it('another copy is a separate explicit preparation, never an implicit replay on reopen', async () => {
  show();
  await click('Copy trip');
  await waitFor(() => expect(copied).toHaveBeenCalledOnce());
  await click('Prepare another copy');
  const button = await ready();
  expect(button).toBeEnabled();
  expect(service.rpc).toHaveBeenCalledTimes(2);
  expect((await original()).state).toBe('committed');
});
it('native creation is closed', async () => {
  service.native = true;
  show();
  expect(await ready()).toBeDisabled();
  expect(service.rpc).not.toHaveBeenCalled();
});
