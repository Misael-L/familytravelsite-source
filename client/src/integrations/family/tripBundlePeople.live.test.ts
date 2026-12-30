import { fetchTripById } from '@family/backend/supabase/trips';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import 'fake-indexeddb/auto';
import { readFileSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { expect, it, vi } from 'vitest';
import { familyImportFixture } from '../../../tests/helpers/familyImport';
import { checkedTripBundlePeople } from './tripBundlePeople';
import { createTripPeopleSnapshotReader } from './tripPeopleRead';
const config = process.env.FAMILY_TRIP_BUNDLE_PEOPLE327_CONFIG;
const live = config ? JSON.parse(readFileSync(config, 'utf8')) : null;
let sdk: SupabaseClient;
vi.mock('@family/backend/supabase/client', () => ({ getSupabaseBrowserClient: () => sdk }));
vi.mock('@family/backend/supabase/env', () => ({ getSupabaseUrl: () => live?.api ?? '' }));
it.skipIf(!live)('genuine scoped SDK header/people agree and reject a changed header or foreign Family', async () => {
  expect(live.api).toBe('http://127.0.0.1:58071');
  let calls = 0;
  const checks: string[] = [];
  const check = (name: string, value: unknown) => {
    expect(value).toBe(true);
    checks.push(name);
  };
  const remote: typeof fetch = async (input, opts: RequestInit = {}) => {
    const u = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    expect(u.origin).toBe(live.api);
    expect(/^\/(rest|auth)\/v1\//.test(u.pathname)).toBe(true);
    const body = typeof opts.body === 'string' ? opts.body : undefined;
    const response = await new Promise<{ code: number; body: Buffer }>((resolve, reject) => {
      const q = request(
        u,
        {
          method: opts.method ?? 'GET',
          headers: {
            ...Object.fromEntries(new Headers(opts.headers).entries()),
            ...(body ? { 'content-length': String(Buffer.byteLength(body)) } : {}),
          },
        },
        (r) => {
          const parts: Buffer[] = [];
          r.on('data', (b) => parts.push(b));
          r.on('end', () => resolve({ code: r.statusCode ?? 500, body: Buffer.concat(parts) }));
        }
      );
      q.on('error', reject);
      if (body) q.write(body);
      q.end();
    });
    calls++;
    return new Response(response.body.length ? new Uint8Array(response.body).buffer : null, {
      status: response.code,
      headers: { 'content-type': 'application/json' },
    });
  };
  const mount = async (tokens: { access_token: string; refresh_token: string }) => {
    sdk = createClient(live.api, live.anon, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: { fetch: remote },
    });
    expect((await sdk.auth.setSession(tokens)).error).toBeNull();
  };
  vi.stubEnv('VITE_FAMILY_TRIP_PEOPLE_QUALIFICATION', 'local-read-v1');
  vi.stubEnv('VITE_SUPABASE_URL', live.api);
  let fixture: Awaited<ReturnType<typeof familyImportFixture>> | undefined;
  try {
    await mount(live.viewer_session);
    fixture = await familyImportFixture({
      format: 'family.native-owner.v1',
      source: live.api,
      native_user: 327701,
      user_id: live.viewer,
      person_id: live.viewer_person,
      family_id: live.family,
    });
    const repo = fixture.repo;
    await repo.session();
    const header = await repo.tripHeader(live.trip);
    const p = await createTripPeopleSnapshotReader(repo)(live.trip);
    const actor = await repo.session(),
      revision = Number(p.value.revision);
    const projected = checkedTripBundlePeople(header, p.value, revision, actor, (person) =>
      p.ids.register('person', person)
    );
    check('real_header_revision_matches_people', header.family_trip_revision === revision);
    check(
      'nonowner_viewer_is_not_promoted_by_legacy_owner_label',
      header.is_owner === 1 &&
        projected.ownership.is_owner === 0 &&
        projected.ownership.family_owner_person_id === live.owner_person
    );
    check(
      'nonparticipating_owner_is_not_a_traveler',
      !projected.members.some((m) => m.id === p.ids.register('person', live.owner_person))
    );
    check(
      'same_name_guest_and_family_person_remain_distinct',
      projected.members.length === 2 &&
        projected.members.every((m) => m.username === 'Same name') &&
        projected.members[0].id !== projected.members[1].id
    );
    check(
      'inactive_guest_is_retained_unselectable',
      projected.members.some((m) => m.is_guest && !m.selectable && !m.is_active)
    );
    // The owner performs an actual reviewed header command in another real session.
    const oldSdk = sdk;
    await mount(live.owner_session);
    const context = await sdk.rpc('get_family_trip_header_context_v1', { p_trip_id: live.trip });
    expect(context.error).toBeNull();
    const saved = await sdk.rpc('save_family_trip_header_v1', {
      p_command: {
        format: 'family.trip-header-command.v1',
        operation_id: crypto.randomUUID(),
        scope: context.data.scope,
        expected_revision: context.data.expected_revision,
        header_sha256: context.data.header_sha256,
        fields: { ...context.data.header, name: 'Genuine revised header' },
      },
    });
    expect(saved.error).toBeNull();
    sdk = oldSdk;
    repo.retireTripHeaderRead(live.trip);
    const latest = await repo.tripHeader(live.trip);
    expect(() =>
      checkedTripBundlePeople(latest, p.value, revision, actor, (person) => p.ids.register('person', person))
    ).toThrow(/changed between reads/);
    check(
      'genuine_later_header_refuses_old_people_generation',
      latest.family_trip_revision === revision + 1 && latest.title === 'Genuine revised header'
    );
    const fresh = await createTripPeopleSnapshotReader(repo)(live.trip);
    const current = checkedTripBundlePeople(latest, fresh.value, revision + 1, actor, (person) =>
      fresh.ids.register('person', person)
    );
    check(
      'fresh_header_and_people_restore_same_person_identities',
      JSON.stringify(current.members) === JSON.stringify(projected.members) && current.ownership.is_owner === 0
    );
    await mount(live.outsider_session);
    const foreignHeader = await fetchTripById(live.trip);
    const foreignPeople = await sdk.rpc('get_family_trip_people_view_v1', { p_trip_id: live.trip });
    check('foreign_Family_header_and_people_are_refused', foreignHeader === null && foreignPeople.error !== null);
    writeFileSync(
      live.proof,
      JSON.stringify(
        {
          complete: true,
          checks,
          real_HTTP_calls: calls,
          SDK_replaced: false,
          domain_responses_replaced: false,
          hosted_calls: false,
        },
        null,
        2
      ) + '\n'
    );
  } finally {
    await fixture?.close();
    vi.unstubAllEnvs();
  }
});
