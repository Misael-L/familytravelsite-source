import 'fake-indexeddb/auto';
import { bypass } from 'msw';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { resetOfflineTestDatabase } from '../../../tests/helpers/offlineDb';
import { resetAllStores } from '../../../tests/helpers/store';
import { installTestLocks } from '../../../tests/helpers/webLocks';
import api from '../../api/client';
import { offlineDb } from '../../db/offlineDb';
import { setAuthed } from '../../sync/authGate';
import { _resetNetworkMode } from '../../sync/networkMode';
import { captureWriteSession } from '../../sync/writeSession';
import { governanceOriginalIntent, type GovernanceOriginalIntent } from './governanceOriginalContract';
import { createGovernanceOriginalHandler } from './governanceOriginalHandler';
import { governanceOriginalArchiveSnapshot, retainGovernanceOriginal } from './governanceOriginalQueue';
import { createGovernanceOriginalRecovery } from './governanceOriginalRecovery';
import { FamilyFrontendRepository } from './repository';
import { createFamilyAxiosAdapter } from './transport';
const filename = process.env.FAMILY_GOVERNANCE_LOCAL_FIXTURE;
if (
  filename &&
  !/^\/private\/tmp\/family-b02g4c2-governance-20261204\/live-[a-z0-9]+\/credentials-private.json$/.test(filename)
)
  throw Error('Owned local fixture path required');
type Case = {
  kind: string;
  trip: string;
  command: GovernanceOriginalIntent['command'];
  token: string;
  session: string;
  user: string;
  family: string;
  person: string;
};
const fixture = filename
  ? (JSON.parse(readFileSync(filename, 'utf8')) as {
      api: string;
      rest_api: string;
      anon: string;
      cases: Case[];
      fresh: { token: string; session: string };
    })
  : undefined;
function local() {
  if (!fixture) throw new Error('Owned local fixture required');
  return fixture;
}
function required<T>(value: T | null | undefined): T {
  if (value == null) throw new Error('Missing synthetic fixture value');
  return value;
}
const prior = api.defaults.adapter;
let repo: FamilyFrontendRepository,
  token: string,
  sid: string,
  who: Case,
  loseSave: boolean,
  loseCancel: boolean,
  saves: number;
const rpc = async (name: string, args: Record<string, unknown>) => {
  if (
    !fixture ||
    new URL(fixture.api).hostname !== '127.0.0.1' ||
    new URL(fixture.rest_api).hostname !== '127.0.0.1' ||
    ![
      'get_family_plan_governance_context_v2',
      'execute_family_plan_governance_v2',
      'get_family_plan_governance_outcome_v2',
    ].includes(name)
  )
    throw Error('Owned loopback RPC required');
  const response = await fetch(
    bypass(
      new Request(fixture.rest_api + '/rpc/' + name, {
        method: 'POST',
        headers: { apikey: fixture.anon, Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify(args),
      })
    )
  );
  const result = await response.json();
  if (!response.ok)
    throw Object.assign(new Error('Owned local governance RPC refused ' + response.status), { code: result.code });
  if (name === 'execute_family_plan_governance_v2') {
    saves++;
    if (loseSave) {
      loseSave = false;
      throw Error('Synthetic lost reply after real commit');
    }
  }
  if (name === 'get_family_plan_governance_outcome_v2' && args.p_cancel && loseCancel) {
    loseCancel = false;
    throw Error('Synthetic lost cancellation reply');
  }
  return result;
};
async function open(kind: string) {
  if (!fixture) throw Error('No owned local fixture');
  who = required(fixture.cases.find((c) => c.kind === kind));
  expect(who).toBeDefined();
  token = who.token;
  sid = who.session;
  repo = new FamilyFrontendRepository(async () => ({
    userId: who.user,
    familyId: who.family,
    personId: who.person,
    user: {
      username: 'Synthetic governance',
      email: 'local@fixture.invalid',
      avatar_url: null,
      created_at: '2026-12-04T00:00:00Z',
    },
  }));
  const native = (await repo.views()).ids.register('trip', who.trip);
  repo.setLayer(who.trip, who.command.scope.layer);
  const auth = async () => ({ user_id: who.user, session_id: sid });
  api.defaults.adapter = createFamilyAxiosAdapter(
    createGovernanceOriginalHandler(repo, { qualified: true, source: () => fixture.api, rpc, auth })
  );
  const p = governanceOriginalIntent.parse({
    format: 'family.plan-governance-intent.v2',
    source_url: fixture.api,
    command: who.command,
  });
  const row = await retainGovernanceOriginal(captureWriteSession(), p, native);
  return { p, row, engine: () => createGovernanceOriginalRecovery(repo, row, { source: () => fixture.api, auth }) };
}
describe.skipIf(!fixture)('owned SQL/Auth/TOTP/PostgREST governance website recovery', () => {
  beforeEach(async () => {
    resetAllStores();
    await resetOfflineTestDatabase();
    installTestLocks();
    _resetNetworkMode();
    setAuthed(true);
    Object.defineProperty(navigator, 'onLine', { value: true, writable: true, configurable: true });
    loseSave = loseCancel = false;
    saves = 0;
  });
  afterEach(() => {
    api.defaults.adapter = prior;
    setAuthed(false);
    _resetNetworkMode();
  });
  it.each(['submit', 'review_op', 'review_request', 'reject'])(
    'real %s exact outcome is archived without duplicate execution',
    async (kind) => {
      const s = await open(kind);
      expect((await (await s.engine()).retry()).status).toBe('committed');
      expect((await (await s.engine()).check()).status).toBe('committed');
      expect(saves).toBe(1);
      const j = await governanceOriginalArchiveSnapshot(captureWriteSession());
      expect(j.rows).toEqual([]);
      expect(j.entries[0].row).toEqual(s.row);
    }
  );
  it('recovers a real committed lost reply using the exact original', async () => {
    const s = await open('lost_submit');
    loseSave = true;
    await expect((await s.engine()).retry()).rejects.toThrow('lost reply');
    expect(await offlineDb.mutationQueue.get(s.row.id)).toEqual(s.row);
    expect((await (await s.engine()).check()).status).toBe('committed');
    expect(saves).toBe(1);
  });
  it('resumes a real cancellation after a lost cancellation reply', async () => {
    const s = await open('lost_cancel');
    loseCancel = true;
    await expect((await s.engine()).cancel()).rejects.toThrow('lost cancellation');
    expect((await (await s.engine()).retry()).status).toBe('cancelled');
    expect(saves).toBe(0);
  });
  it('a fresh real sign-in cannot dispatch old unknown work and can cancel it', async () => {
    const s = await open('old_unknown');
    token = local().fresh.token;
    sid = local().fresh.session;
    await expect((await s.engine()).retry()).rejects.toThrow('earlier sign-in');
    expect((await (await s.engine()).cancel()).status).toBe('cancelled');
    expect(saves).toBe(0);
  });
  it('a fresh real sign-in can confirm an old committed original', async () => {
    const s = await open('old_committed');
    loseSave = true;
    await expect((await s.engine()).retry()).rejects.toThrow();
    token = local().fresh.token;
    sid = local().fresh.session;
    expect((await (await s.engine()).check()).status).toBe('committed');
    expect((await governanceOriginalArchiveSnapshot(captureWriteSession())).entries[0].row).toEqual(s.row);
    expect(saves).toBe(1);
  });
});
