import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import wire from '../../../tests/fixtures/familyGuestCopy322.json';
import { familyImportFixture } from '../../../tests/helpers/familyImport';
import { act, cleanup, fireEvent, render, screen, waitFor } from '../../../tests/helpers/render';
import { installTestLocks } from '../../../tests/helpers/webLocks';
import { offlineDb } from '../../db/offlineDb';
import { notifyPrivateSessionEnd } from '../../db/privateSessionEvents';
import { _resetNetworkMode, setForcedOffline } from '../../sync/networkMode';
import { captureWriteSession } from '../../sync/writeSession';
import { createAuthenticatedGuestCopyWorkspace } from './authenticatedGuestCopyWorkspace';
import { FamilyRetainedTripCopyDialog } from './FamilyRetainedTripCopyDialog';
import { checkedGuestCopyEntry, readGuestCopyJournal } from './guestCopyJournal';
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
const records = { ...wire.records, ack: wire.records.committed_outcome.acknowledgement } as any,
  p = records.original.command,
  source = p.source_trip_id,
  destination = records.ack.destination_trip_id;
let missingPeople = false;
let h: Awaited<ReturnType<typeof familyImportFixture>>,
  native: number,
  operation: string,
  committed: boolean,
  cancelled: boolean,
  sid: string,
  order: string[];
const copied = vi.fn(),
  closed = vi.fn();
const original = async () => (await readGuestCopyJournal(captureWriteSession())).entries[0];
const phase = async () => checkedGuestCopyEntry(await original()).phase;
const args = () => ({ operation_id: p.operation_id, title: p.title });
const deferred = <T,>() => {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
};
const outcome = () => {
  const ack = structuredClone(records.ack);
  ack.operation_id = operation;
  for (const row of [...ack.financial_origins, ...ack.planning_origins]) row.operation_id = operation;
  return {
    format: 'family.trip-planning-copy-outcome.v5',
    operation_id: operation,
    current_scope: { ...p.scope, session_id: sid },
    status: committed ? 'committed' : cancelled ? 'cancelled' : 'unknown',
    acknowledgement: committed ? ack : null,
    cancellation:
      cancelled && !committed
        ? {
            ...records.cancelled_outcome.cancellation,
            operation_id: operation,
            source_trip_id: source,
            original_session_id: p.scope.session_id,
          }
        : null,
  };
};
async function reply(name: string, raw: Record<string, any>) {
  order.push(name);
  if (name === 'get_family_trip_guest_copy_write_context_v3')
    return {
      data: {
        format: 'family.trip-guest-copy-write-context.v3',
        context: structuredClone(p.context),
        admission: { commands: true, native_controls: false },
      },
      error: null,
    };
  if (name === 'get_family_trip_people_view_v1') {
    order.push('people');
    if (missingPeople) throw Error('Destination people unavailable');
    const mappings = records.ack.receipt.identities.person_mappings;
    const roster = mappings.map((m: any) => {
      const old = p.context.people.roster.find((row: any) => row.person_id === m.source_person_id);
      return {
        person_id: m.destination_person_id,
        roster_id: m.destination_roster_id,
        display_name: old.display_name,
        color: null,
        kind: m.identity_kind,
        archived: false,
        is_active: m.is_active,
        selectable: m.is_active,
        owner_eligible: m.destination_person_id === p.scope.person_id,
      };
    });
    const owner = roster.find((row: any) => row.person_id === p.scope.person_id);
    return {
      data: {
        format: 'family.trip-people-view.v1',
        scope: { ...p.scope, trip_id: destination, session_id: sid },
        revision: '1',
        roster,
        directory: roster.filter((row: any) => row.kind === 'family_person'),
        owner,
        ownership: { person_id: owner.person_id, source: 'creator_default', creator_person_id: owner.person_id },
        authority: { manage: true },
        admission: { management_commands: false, native_controls: false },
      },
      error: null,
    };
  }
  operation = raw.p_command.operation_id;
  if (name === 'copy_family_trip_with_guest_identities_v3') {
    expect(await phase()).toBe('attempted');
    committed = true;
    return { data: outcome().acknowledgement, error: null };
  }
  if (name === 'get_family_trip_guest_copy_outcome_v3') {
    if (raw.p_cancel && !committed) {
      expect(await phase()).toBe('cancellation_pending');
      cancelled = true;
    }
    return { data: outcome(), error: null };
  }
  throw Error('Unexpected planning-copy request ' + name);
}
function show() {
  return render(
    <FamilyRetainedTripCopyDialog
      tripId={native}
      tripTitle="Iceland"
      repo={h.repo}
      onClose={closed}
      onCopied={copied}
    />
  );
}
const ready = () => screen.findByRole('button', { name: 'Copy trip' });
const click = async (name: string) => {
  const button = await screen.findByRole('button', { name });
  await waitFor(() => expect(button).toBeEnabled());
  fireEvent.click(button);
};
beforeEach(async () => {
  activateFamilyFrontend();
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
  vi.stubEnv('VITE_FAMILY_PLANNING_COPY_QUALIFICATION', 'local-original-v1');
  vi.stubEnv('VITE_FAMILY_TRIP_PEOPLE_QUALIFICATION', 'local-read-v1');
  vi.stubEnv('VITE_FAMILY_GUEST_COPY_QUALIFICATION', 'local-original-v3');
  vi.stubEnv('VITE_FAMILY_REMOVAL_COPY_JOURNAL_QUALIFICATION', 'local-journal-v2');
  vi.stubEnv('VITE_FAMILY_REMOVAL_COPY_WORKSPACE_QUALIFICATION', 'local-workspace-v2');
  missingPeople = false;
  const s = p.scope;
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

it('opens with only a local journal read, without Auth or an automatic copy', async () => {
  show();
  await ready();
  expect(service.auth).not.toHaveBeenCalled();
  expect(service.rpc).not.toHaveBeenCalled();
  expect(screen.getByRole('dialog')).toHaveAccessibleName('Copy this trip?');
  expect(screen.getByText(/saved Persons\/Days counts/)).toBeInTheDocument();
});
it('one click waits for actual saved receipt, current destination and fresh list before publication', async () => {
  show();
  await click('Copy trip');
  await waitFor(() => expect(copied).toHaveBeenCalledOnce());
  expect(await phase()).toBe('committed');
  expect(order.slice(-4)).toEqual(['list', 'get_family_trip_people_view_v1', 'people', 'publish']);
  expect(service.rpc.mock.calls.map((c) => c[0])).toEqual([
    'get_family_trip_guest_copy_write_context_v3',
    'copy_family_trip_with_guest_identities_v3',
    'get_family_trip_people_view_v1',
  ]);
});
it('failed destination confirmation offers refresh rather than another copy', async () => {
  vi.mocked(h.repo.readers.trips.listFamilyTrips).mockRejectedValueOnce(Error('List unavailable'));
  show();
  await click('Copy trip');
  await screen.findByRole('alert');
  expect(await phase()).toBe('committed');
  expect(copied).not.toHaveBeenCalled();
  await click('Refresh copied trip');
  await waitFor(() => expect(copied).toHaveBeenCalledOnce());
  expect(service.rpc.mock.calls.filter((c) => c[0] === 'copy_family_trip_with_guest_identities_v3')).toHaveLength(1);
});
it('a lost successful reply is recovered on reopen by explicit inspection without another copy', async () => {
  service.rpc.mockImplementation(async (n, a) => {
    const result = await reply(n, a);
    if (n === 'copy_family_trip_with_guest_identities_v3') throw Error('Lost copy reply');
    return result;
  });
  const view = show();
  await click('Copy trip');
  await screen.findByRole('alert');
  const held = await original();
  view.unmount();
  service.rpc.mockClear().mockImplementation(reply);
  show();
  await screen.findByRole('button', { name: 'Check saved result' });
  expect(service.rpc).not.toHaveBeenCalled();
  await click('Check saved result');
  await waitFor(() => expect(copied).toHaveBeenCalledOnce());
  expect((await original()).row).toEqual(held.row);
  expect(service.rpc.mock.calls.map((c) => c[0])).toEqual([
    'get_family_trip_guest_copy_outcome_v3',
    'get_family_trip_people_view_v1',
  ]);
});
it('unknown inspection is a neutral retained state, not an error or success', async () => {
  service.rpc.mockImplementation(async (n, a) => {
    if (n === 'copy_family_trip_with_guest_identities_v3') throw Error('Not delivered');
    return reply(n, a);
  });
  show();
  await click('Copy trip');
  await screen.findByRole('alert');
  const held = await original();
  await click('Check saved result');
  await screen.findByText('No confirmed result is available. Your saved request remains intact.');
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(await phase()).toBe('attempted');
  expect((await original()).row).toEqual(held.row);
  expect(copied).not.toHaveBeenCalled();
  expect(screen.queryByRole('button', { name: 'Copy trip' })).not.toBeInTheDocument();
});
it('explicit retry sends the same retained command and no new context request', async () => {
  service.rpc.mockImplementation(async (n, a) => {
    if (n === 'copy_family_trip_with_guest_identities_v3') throw Error('Not delivered');
    return reply(n, a);
  });
  show();
  await click('Copy trip');
  await screen.findByRole('alert');
  const held = await original();
  service.rpc.mockClear().mockImplementation(reply);
  await click('Retry saved copy');
  await waitFor(() => expect(copied).toHaveBeenCalledOnce());
  expect(service.rpc.mock.calls.map((c) => c[0])).toEqual([
    'get_family_trip_guest_copy_outcome_v3',
    'copy_family_trip_with_guest_identities_v3',
    'get_family_trip_people_view_v1',
  ]);
  expect((await original()).row).toEqual(held.row);
});
it('explicit stop records cancellation and never publishes a copied destination', async () => {
  service.rpc.mockImplementation(async (n, a) => {
    if (n === 'copy_family_trip_with_guest_identities_v3') throw Error('Not delivered');
    return reply(n, a);
  });
  show();
  await click('Copy trip');
  await screen.findByRole('alert');
  await click('Stop saved copy');
  await screen.findByText('This request was cancelled and cannot create a new trip. Its history remains saved.');
  expect(await phase()).toBe('cancelled');
  expect(copied).not.toHaveBeenCalled();
  expect(await offlineDb.mutationQueue.count()).toBe(0);
  expect(screen.queryByRole('button', { name: 'Retry saved copy' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Prepare another copy' })).toBeEnabled();
});
it('a lost cancellation reply stays blocked from sending until explicit inspection', async () => {
  service.rpc.mockImplementation(async (n, a) => {
    if (n === 'copy_family_trip_with_guest_identities_v3') throw Error('Not delivered');
    const result = await reply(n, a);
    if (n === 'get_family_trip_guest_copy_outcome_v3' && a.p_cancel) throw Error('Lost stop reply');
    return result;
  });
  const view = show();
  await click('Copy trip');
  await screen.findByRole('alert');
  await click('Stop saved copy');
  await screen.findByText('Cancellation is not confirmed. Check the saved result; this request will not be resent.');
  expect(await phase()).toBe('cancellation_pending');
  expect(screen.queryByRole('button', { name: 'Retry saved copy' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Prepare another copy' })).not.toBeInTheDocument();
  view.unmount();
  service.rpc.mockClear().mockImplementation(reply);
  show();
  await screen.findByRole('button', { name: 'Check saved result' });
  expect(service.rpc).not.toHaveBeenCalled();
  await click('Check saved result');
  await screen.findByText('This request was cancelled and cannot create a new trip. Its history remains saved.');
  expect(copied).not.toHaveBeenCalled();
});
it('unknown after an undelivered stop never rearms sending or permits a fresh copy', async () => {
  service.rpc.mockImplementation(async (n, a) => {
    if (
      n === 'copy_family_trip_with_guest_identities_v3' ||
      (n === 'get_family_trip_guest_copy_outcome_v3' && a.p_cancel)
    )
      throw Error('Not delivered');
    return reply(n, a);
  });
  show();
  await click('Copy trip');
  await screen.findByRole('alert');
  await click('Stop saved copy');
  await waitFor(async () => expect(await phase()).toBe('cancellation_pending'));
  await click('Check saved result');
  await screen.findByText('No confirmed result is available. Your saved request remains intact.');
  expect(screen.queryByRole('button', { name: 'Retry saved copy' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Prepare another copy' })).not.toBeInTheDocument();
});
it('when stopping discovers a saved copy, it confirms that result rather than claiming cancellation', async () => {
  service.rpc.mockImplementation(async (n, a) => {
    const result = await reply(n, a);
    if (n === 'copy_family_trip_with_guest_identities_v3') throw Error('Lost copy reply');
    return result;
  });
  show();
  await click('Copy trip');
  await screen.findByRole('alert');
  service.rpc.mockImplementation(reply);
  await click('Stop saved copy');
  await waitFor(() => expect(copied).toHaveBeenCalledOnce());
  expect(await phase()).toBe('committed');
  expect(screen.queryByText('Copy stopped')).not.toBeInTheDocument();
});
it('duplicate initial clicks issue one context request and one save', async () => {
  const gate = deferred<void>();
  service.rpc.mockImplementationOnce(async (n, a) => {
    await gate.promise;
    return reply(n, a);
  });
  show();
  const button = await ready();
  fireEvent.click(button);
  fireEvent.click(button);
  await waitFor(() => expect(service.rpc).toHaveBeenCalledOnce());
  gate.resolve();
  await waitFor(() => expect(copied).toHaveBeenCalledOnce());
  expect(service.rpc).toHaveBeenCalledTimes(3);
});
it('closing during save prevents publication and retains the exact attempted original', async () => {
  const gate = deferred<void>();
  service.rpc.mockImplementation(async (n, a) => {
    if (n === 'copy_family_trip_with_guest_identities_v3') await gate.promise;
    return reply(n, a);
  });
  const view = show();
  await click('Copy trip');
  await waitFor(() =>
    expect(service.rpc.mock.calls.some(([n]) => n === 'copy_family_trip_with_guest_identities_v3')).toBe(true)
  );
  expect(await phase()).toBe('attempted');
  view.unmount();
  await act(async () => gate.resolve());
  await waitFor(() => expect(committed).toBe(true));
  expect(copied).not.toHaveBeenCalled();
  expect(await phase()).toBe('attempted');
  service.rpc.mockImplementation(reply);
  show();
  await click('Check saved result');
  await waitFor(() => expect(copied).toHaveBeenCalledOnce());
});
it('session expiry immediately hides originals and removes mutation controls', async () => {
  show();
  await ready();
  act(() => notifyPrivateSessionEnd());
  await screen.findByText('This view ended. Reopen Copy trip in your current account.');
  expect(screen.queryByText('Iceland')).not.toBeInTheDocument();
  expect(service.rpc).not.toHaveBeenCalled();
});
it('an unsubmitted saved request can be withdrawn offline without Auth or RPC', async () => {
  const w = await createAuthenticatedGuestCopyWorkspace(
    h.repo,
    { source: () => service.source, disposed: () => false, canDispatch: () => true },
    source
  );
  await w.prepare(args());
  service.rpc.mockClear();
  service.auth.mockClear();
  setForcedOffline(true);
  show();
  await click('Withdraw unsubmitted copy');
  await screen.findByText('This unsubmitted request was withdrawn. Its original remains saved on this device.');
  expect(await phase()).toBe('withdrawn');
  expect(service.rpc).not.toHaveBeenCalled();
  expect(service.auth).not.toHaveBeenCalled();
});

it('keeps a real committed original and offers refresh until complete current people read succeeds', async () => {
  missingPeople = true;
  show();
  await click('Copy trip');
  await screen.findByRole('alert');
  expect(await phase()).toBe('committed');
  expect(copied).not.toHaveBeenCalled();
  const saved = await original();
  missingPeople = false;
  await click('Refresh copied trip');
  await waitFor(() => expect(copied).toHaveBeenCalledOnce());
  expect((await original()).row).toEqual(saved.row);
  expect(service.rpc.mock.calls.filter(([n]) => n === 'copy_family_trip_with_guest_identities_v3')).toHaveLength(1);
});
it('selected but invalid V3 qualification disables copying without calling an older endpoint', async () => {
  vi.stubEnv('VITE_FAMILY_GUEST_COPY_QUALIFICATION', 'unexpected');
  show();
  await screen.findByRole('alert');
  expect(await ready()).toBeDisabled();
  expect(service.rpc).not.toHaveBeenCalled();
});
