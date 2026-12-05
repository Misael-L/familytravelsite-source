// organize-imports-ignore
// Preserve the original hoisted planner SDK mocks before cohort consumers.
import '../../../tests/helpers/familyPlannerCohort/state';
import { expect, it, vi } from 'vitest';
import { Route, Routes } from 'react-router';
import { cohortState, db, family, trip, uuid } from '../../../tests/helpers/familyPlannerCohort/state';
import { load, required } from '../../../tests/helpers/familyPlannerCohort/core';
import { createTestPlannerCohort } from '../../../tests/helpers/familyPlannerCohort/setup';
import { render, screen, fireEvent, waitFor } from '../../../tests/helpers/render';
import wire from '../../../tests/helpers/fixtures/governanceOriginalRecovery.json';
import api from '../../api/client';
import { useTripStore } from '../../store/tripStore';
import { offlineDb } from '../../db/offlineDb';
import { FamilyPlannerReadProblem } from './FamilyPlannerReadProblem';
import { currentPlannerBoundaryOwner } from './plannerBoundaryOwner';
import { createFamilyAxiosAdapter } from './transport';
import { governanceOriginalIdentity, type GovernanceOriginalIntent } from './governanceOriginalDispatch';
import { governanceOriginalArchiveSnapshot } from './governanceOriginalQueue';
import { captureWriteSession } from '../../sync/writeSession';
vi.mock('@family/backend/supabase/stayRpc', async (original) => ({
  ...(await original<typeof import('@family/backend/supabase/stayRpc')>()),
  stayAuthIdentity: async () => ({ user_id: cohortState.session.userId, session_id: signIn }),
}));
import { governanceOriginalCommand } from './governanceOriginalContract';
import WorkspaceGovernanceChrome from './legacy/components/Planner/family/WorkspaceGovernanceChrome';
import { useFamilyTripWorkspaceGovernance } from './legacy/pages/familyTripWorkspace/useFamilyTripWorkspaceGovernance';
const words = vi.hoisted(() => ({ t: (key: string) => key }));
vi.mock('./legacy/i18n', () => ({ useTranslation: () => ({ t: words.t, locale: 'en' }) }));
function NativeGovernance() {
  const gov = useFamilyTripWorkspaceGovernance({ tripId: trip, personId: cohortState.session.personId, enabled: true });
  return <WorkspaceGovernanceChrome gov={gov} />;
}
let signIn: string;
function installCandidate() {
  cohortState.release();
  cohortState.cohort = createTestPlannerCohort({ governanceOriginals: true, nativeGovernanceControls: false });
  api.defaults.adapter = createFamilyAxiosAdapter(cohortState.cohort.handle);
  cohortState.release = cohortState.cohort.install();
}
async function scenario(action: 'submit' | 'review_op' | 'review_request', loseReply = false) {
  signIn = uuid(9890);
  installCandidate();
  const original = governanceOriginalCommand.parse(action === 'submit' ? wire.submit_command : wire.review_command);
  original.action = action;
  original.scope = {
    ...original.scope,
    trip_id: trip,
    family_id: family,
    user_id: cohortState.session.userId,
    person_id: cohortState.session.personId,
    session_id: signIn,
    layer: action === 'submit' ? 'myDraft' : 'published',
  };
  original.observation.record.trip_id = trip;
  if (action === 'submit') original.observation.record.owner_person_id = cohortState.session.personId;
  if (action === 'review_op') {
    original.observation.operations = original.observation.operations.slice(0, 1);
    original.target_id = original.observation.operations[0].id;
  }
  await load(action === 'submit' ? 'myDraft' : 'published');
  const prior = required(db.rpc.getMockImplementation());
  let lost = loseReply,
    saves = 0,
    done = false,
    ack: unknown,
    command: GovernanceOriginalIntent['command'] | undefined;
  db.rpc.mockImplementation(async (name, args) => {
    if (name === 'get_family_plan_governance_context_v2') {
      const { session_id: _, ...scope } = original.scope;
      return {
        data: {
          format: 'family.plan-governance-context.v2',
          scope: { ...original.scope, session_id: signIn },
          native_controls: false,
          trip_revision: 1,
          view: {
            version: 1,
            scope: { ...scope, version: 1 },
            permissions: {
              can_mutate: true,
              can_draft: true,
              outcomes: { 'trip.places.manage': 'direct', 'trip.schedule.manage': 'direct' },
            },
            draft: action === 'submit' && !done ? original.observation : null,
            requests: action !== 'submit' && !done ? [original.observation] : [],
          },
        },
        error: null,
      };
    }
    if (name === 'execute_family_plan_governance_v2') {
      const c = args.p_command as GovernanceOriginalIntent['command'];
      if (!done) {
        saves++;
        command = structuredClone(c);
        done = true;
        if (action !== 'submit') cohortState.published.notes = 'Confirmed governance publication';
        ack = {
          version: 1,
          trip_id: trip,
          operation_id: c.operation_id,
          action: c.action,
          target_id: c.target_id,
          result: { request_id: uuid(9891) },
        };
      } else expect(governanceOriginalIdentity(c)).toBe(governanceOriginalIdentity(command));
      if (lost) {
        lost = false;
        return { data: null, error: { code: '08006', message: 'Lost governance reply' } };
      }
      return { data: ack, error: null };
    }
    if (name === 'get_family_plan_governance_outcome_v2') {
      const c = args.p_command as GovernanceOriginalIntent['command'];
      return {
        data: {
          format: 'family.plan-governance-outcome.v2',
          current_scope: { ...c.scope, session_id: signIn },
          operation_id: c.operation_id,
          trip_id: trip,
          status: done ? 'committed' : 'unknown',
          acknowledgement: done ? ack : null,
        },
        error: null,
      };
    }
    return prior(name, args);
  });
  const view = await cohortState.cohort.governance.read(trip);
  return {
    run: () =>
      cohortState.cohort.governance.execute(
        trip,
        { action, target: original.target_id, observation: original.observation, parameters: original.parameters },
        view
      ),
    saves: () => saves,
  };
}
it.each(['submit', 'review_op', 'review_request'] as const)(
  'actual cohort %s retains, confirms and publishes the complete current Trip',
  async (action) => {
    const s = await scenario(action);
    await s.run();
    expect(s.saves()).toBe(1);
    expect(await offlineDb.mutationQueue.count()).toBe(0);
    const archive = await governanceOriginalArchiveSnapshot(captureWriteSession());
    expect(archive.entries).toHaveLength(1);
    expect(archive.entries[0].state).toBe('committed');
    expect(required(currentPlannerBoundaryOwner()).get()?.trip).toBe(trip);
    if (action !== 'submit') expect(useTripStore.getState().places[0].notes).toBe('Confirmed governance publication');
  }
);
it('cold actual planner recovers a lost reply from a new sign-in and refreshes once', async () => {
  const s = await scenario('review_request', true);
  await expect(s.run()).rejects.toMatchObject({ response: { status: 503 } });
  const row = (await offlineDb.mutationQueue.toArray())[0];
  expect(row.schemaVersion).toBe(23);
  signIn = uuid(9899);
  installCandidate();
  useTripStore.getState().resetTrip();
  await expect(useTripStore.getState().loadTrip(trip)).rejects.toMatchObject({ code: 'planner_local_work' });
  const boundary = required(currentPlannerBoundaryOwner());
  const native = required(cohortState.repo.knownViews()).ids.register('trip', trip);
  render(
    <Routes>
      <Route path="/trips/:id" element={<FamilyPlannerReadProblem owner={boundary} />} />
    </Routes>,
    { initialEntries: ['/trips/' + native] }
  );
  fireEvent.click(await screen.findByRole('button', { name: 'Check original governance result' }));
  await waitFor(() => expect(boundary.getProblem()).toBeNull());
  expect(s.saves()).toBe(1);
  await waitFor(() => expect(useTripStore.getState().places[0]?.notes).toBe('Confirmed governance publication'));
  expect((await governanceOriginalArchiveSnapshot(captureWriteSession())).entries[0].row).toEqual(row);
});
it('confirmed decision survives a failed full refresh and a cold reload', async () => {
  const s = await scenario('review_request');
  cohortState.readonlyFailure = true;
  await expect(s.run()).rejects.toThrow('Required tab read failed');
  expect((await governanceOriginalArchiveSnapshot(captureWriteSession())).entries[0].state).toBe('committed');
  expect(await offlineDb.mutationQueue.count()).toBe(0);
  cohortState.readonlyFailure = false;
  installCandidate();
  useTripStore.getState().resetTrip();
  await useTripStore.getState().loadTrip(trip);
  expect(useTripStore.getState().places[0].notes).toBe('Confirmed governance publication');
  expect(s.saves()).toBe(1);
});

it('the installed native proposal confirmation preserves the v2 context and original', async () => {
  const s = await scenario('submit');
  render(<NativeGovernance />);
  fireEvent.click(await screen.findByRole('button', { name: 'trip.governance.expand' }));
  fireEvent.click(await screen.findByRole('button', { name: 'trip.governance.proposeCount' }));
  fireEvent.click(await screen.findByRole('button', { name: 'trip.governance.propose' }));
  await waitFor(() => expect(s.saves()).toBe(1));
  await waitFor(() => expect(screen.queryByRole('button', { name: 'trip.governance.propose' })).toBeNull());
  const j = await governanceOriginalArchiveSnapshot(captureWriteSession());
  expect(j.entries[0].state).toBe('committed');
  expect((j.entries[0].row.body as GovernanceOriginalIntent).command.scope.session_id).toBe(signIn);
  expect(db.rpc.mock.calls.some(([name]) => name === 'execute_family_plan_governance_v1')).toBe(false);
});
