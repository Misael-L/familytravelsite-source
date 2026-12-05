import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import type { z } from 'zod';
import api from '../../../src/api/client';
import { offlineDb, reopenForUser } from '../../../src/db/offlineDb';
import { notifyPrivateSessionEnd } from '../../../src/db/privateSessionEvents';
import { TranslationProvider } from '../../../src/i18n/TranslationContext';
import '../../../src/index.css';
import { FamilyTransportEditor } from '../../../src/integrations/family/FamilyTransportEditor';
import { FamilyTransportProposalReview } from '../../../src/integrations/family/FamilyTransportProposalReview';
import { createBookingUnitHandler } from '../../../src/integrations/family/bookingUnitHandler';
import { bookingUnitArchiveSnapshot } from '../../../src/integrations/family/bookingUnitQueue';
import { bookingUnitReviewCommand } from '../../../src/integrations/family/bookingUnitReviewContract';
import { createBookingUnitReviewHandler } from '../../../src/integrations/family/bookingUnitReviewHandler';
import { NOT_HANDLED } from '../../../src/integrations/family/listHandler';
import { FamilyFrontendRepository } from '../../../src/integrations/family/repository';
import { createFamilyAxiosAdapter } from '../../../src/integrations/family/transport';
import { transportProposalCommand } from '../../../src/integrations/family/transportProposalContract';
import { createTransportProposalPort } from '../../../src/integrations/family/transportProposalPort';
import '../../../src/mobile/mobile.css';
import { useTripStore } from '../../../src/store/tripStore';
import { setAuthed } from '../../../src/sync/authGate';
import { setForcedOffline } from '../../../src/sync/networkMode';
import { installFamilyCommandRetention } from '../../../src/sync/retainedCommand';
import { captureWriteSession } from '../../../src/sync/writeSession';
import wire from '../../helpers/fixtures/transportWorkspaces.json';
const scope = wire.create.scope,
  trip = scope.trip_id,
  source = 'http://127.0.0.1:55331',
  actor = {
    userId: scope.user_id,
    familyId: scope.family_id,
    personId: scope.person_id,
    user: {
      username: 'Browser traveler',
      email: 'browser@fixture.invalid',
      avatar_url: null,
      created_at: '2026-12-04',
    },
  };
const repo = new FamilyFrontendRepository(
  async () => actor,
  undefined,
  () => ({ ...actor, source })
);
const storeKey = 'transport-proposal-browser-service';
type Command = z.infer<typeof transportProposalCommand>;
type Ack = {
  format: string;
  operation_id: string;
  trip_id: string;
  reservation_id: string;
  action: string;
  status: string;
  changed: boolean;
  read_current_required: boolean;
};
type Service = {
  commands: Record<string, Command>;
  statuses: Record<string, string>;
  reviews: Record<string, { status: string; ack: Ack }>;
  calls: string[];
};
const service: Service = JSON.parse(
  localStorage.getItem(storeKey) ?? '{"commands":{},"statuses":{},"reviews":{},"calls":[]}'
);
let direct = true,
  lose = false,
  retired = false;
const persist = () => localStorage.setItem(storeKey, JSON.stringify(service));
const ack = (c: Command, status: string) => ({
  format: 'family.booking-unit-receipt.v1',
  operation_id: c.operation_id,
  trip_id: trip,
  reservation_id: c.reservation_id,
  action: c.action,
  status,
  changed: status === 'committed',
  read_current_required: true,
});
const proposalView = () => {
  const proposals = Object.values(service.commands)
    .filter((c: Command) => service.statuses[c.operation_id] === 'proposed')
    .map((c: Command) => ({
      id: c.reservation_id,
      protocol: 'family.booking-unit.v7',
      command_sha256: 'a'.repeat(64),
      operation_id: c.operation_id,
      author_person_id: c.scope.person_id,
      intent: {
        action: c.action,
        publication: c.publication,
        reservation_id: c.reservation_id,
        document: c.document,
        travelers: c.travelers,
      },
      can_review: true,
    }));
  return {
    format: 'family.booking-unit-review-view.v7',
    scope,
    proposals,
    current: proposals.map((q) => ({ reservation_id: q.intent.reservation_id, state: null })),
    native_controls: false,
  };
};
const labels = () => ({
  days: wire.create.days,
  people: wire.create.people.map((p, i) => ({ ...p, display_name: i ? 'Family traveler' : 'Trip owner' })),
});
async function rpc(name: string, args: Record<string, unknown>) {
  if (retired) throw new Error('Synthetic private session ended');
  if (name === 'get_family_transport_form_workspace_v1')
    return {
      ...wire.create,
      ...labels(),
      context: { ...wire.create.context, reservation_id: args.p_reservation_id, admission: { direct, propose: true } },
    };
  if (name === 'get_family_transport_review_workspace_v1')
    return {
      format: 'family.transport-review-workspace.v1',
      scope,
      revision: wire.create.revision,
      native_controls: false,
      ...labels(),
      view: proposalView(),
      own_originals: Object.values(service.commands)
        .filter((c: Command) => service.statuses[c.operation_id] === 'proposed')
        .map((command) => ({ proposal_id: command.reservation_id, command })),
    };
  if (name === 'review_family_booking_unit_v7') {
    const c = bookingUnitReviewCommand.parse(args.p_command);
    const q = proposalView().proposals.find((q) => q.id === c.proposal_id);
    if (!q) throw new Error('Proposal already resolved');
    const original = service.commands[q.operation_id],
      result = ack(original, c.accept ? 'committed' : 'rejected');
    service.statuses[q.operation_id] = result.status;
    service.reviews[c.operation_id] = { status: 'committed', ack: result };
    service.calls.push(name);
    persist();
    return result;
  }
  if (name === 'get_family_booking_unit_review_outcome_v7') {
    const c = bookingUnitReviewCommand.parse(args.p_command);
    const d = service.reviews[c.operation_id];
    return {
      format: 'family.booking-unit-review-outcome.v2',
      current_scope: scope,
      operation_id: c.operation_id,
      proposal_id: c.proposal_id,
      status: d?.status ?? 'unknown',
      acknowledgement: d?.ack ?? null,
    };
  }
  const c = transportProposalCommand.parse(args.p_command);
  if (name === 'save_family_booking_unit_v7') {
    service.calls.push(name);
    service.commands[c.operation_id] = c;
    service.statuses[c.operation_id] = c.publication === 'direct' ? 'committed' : 'proposed';
    persist();
    if (lose) {
      lose = false;
      throw new Error('Synthetic lost reply after retained save');
    }
    return ack(c, service.statuses[c.operation_id]);
  }
  if (name === 'get_family_booking_unit_outcome_v7') {
    let status = service.statuses[c.operation_id] ?? 'unknown';
    if (args.p_cancel && ['unknown', 'proposed'].includes(status)) {
      status = 'cancelled';
      service.statuses[c.operation_id] = status;
      persist();
    }
    return {
      format: 'family.booking-unit-outcome.v7',
      current_scope: scope,
      operation_id: c.operation_id,
      trip_id: trip,
      reservation_id: c.reservation_id,
      status,
      acknowledgement: ['unknown', 'cancelled'].includes(status) ? null : ack(c, status),
    };
  }
  throw new Error('Unexpected synthetic RPC ' + name);
}
async function boot() {
  setAuthed(true);
  await reopenForUser(171817);
  await repo.session();
  const native = (await repo.views()).ids.register('trip', trip);
  useTripStore.setState({ trip: { id: native, title: 'Synthetic browser Trip' } as never, reservations: [] });
  const auth = async () => ({ user_id: scope.user_id, session_id: scope.session_id }),
    unit = createBookingUnitHandler(repo, { source: () => source, rpc, auth }),
    review = createBookingUnitReviewHandler(repo, { source: () => source, rpc, auth });
  api.defaults.adapter = createFamilyAxiosAdapter(async (r) => {
    const x = await unit(r);
    return x === NOT_HANDLED ? review(r) : x;
  });
  installFamilyCommandRetention();
  const hydrate = async () => {
    useTripStore.setState({
      reservations: Object.values(service.commands)
        .filter((c: Command) => service.statuses[c.operation_id] === 'committed')
        .map((c: Command) => ({
          id: repo.knownViews().ids.register('reservation', c.reservation_id),
          family_transport_document: {
            format: 'family.transport-document-state.v1',
            trip_id: trip,
            trip_revision: 2,
            schedule_revision: 1,
            document: c.document,
          },
        })) as never,
    });
  };
  const port = createTransportProposalPort(repo, hydrate, {
    qualified: true,
    requireNativeControls: false,
    source: () => source,
    disposed: () => retired,
    auth,
  });
  const bridge = {
    session: () => {
      const exp = Math.floor(Date.now() / 1000) + 3600;
      return {
        user: { id: scope.user_id },
        expires_at: exp,
        access_token:
          'fixture.' + btoa(JSON.stringify({ sub: scope.user_id, session_id: scope.session_id, exp })) + '.fixture',
      };
    },
    stats: async () => ({
      commands: Object.values(service.commands),
      statuses: service.statuses,
      calls: service.calls,
      queue: await offlineDb.mutationQueue.toArray(),
      archive: (await bookingUnitArchiveSnapshot(captureWriteSession())).entries,
    }),
    loseReply: () => {
      lose = true;
    },
    retire: () => {
      retired = true;
      notifyPrivateSessionEnd();
      port.reset();
    },
    offline: (x: boolean) => setForcedOffline(x),
  };
  Object.assign(window, { transportProposalFixture: bridge, transportProposalRpc: rpc });
  function App() {
    const [open, setOpen] = useState(false);
    const phone = new URLSearchParams(location.search).has('phone');
    return (
      <MemoryRouter>
        <TranslationProvider>
          <main className="p-3 text-content">
            <h1>Local transport proposal UI</h1>
            <button
              onClick={() => {
                direct = true;
                setOpen(true);
              }}
            >
              Open Direct transport
            </button>{' '}
            <button
              onClick={() => {
                direct = false;
                setOpen(true);
              }}
            >
              Open Propose transport
            </button>
            <FamilyTransportProposalReview port={port} tripId={native} />
            {open && (
              <FamilyTransportEditor
                port={undefined}
                proposalPort={port}
                request={{ tripId: native }}
                phone={phone}
                onClose={() => {
                  setOpen(false);
                  direct = true;
                }}
              />
            )}
          </main>
        </TranslationProvider>
      </MemoryRouter>
    );
  }
  const root = document.getElementById('root');
  if (!root) throw new Error('Fixture root missing');
  createRoot(root).render(<App />);
}
void boot();
