import assert from 'node:assert/strict';
import { test } from 'node:test';
import { expectedLogoutRead } from './logoutReadAudit.mjs';

const old = 'a'.repeat(64),
  fresh = 'b'.repeat(64);
const event = { profile: 'phone', scope: 'global', status: 204, sessionHashes: [old], startSequence: 10 };
const read = {
  profile: 'phone',
  method: 'POST',
  path: '/rest/v1/rpc/get_my_effective_preferences',
  status: 403,
  sessionHash: old,
  endSequence: 11,
};
test('recognizes only the four read contracts after actual successful global revocation', () => {
  for (const name of [
    'get_my_effective_preferences',
    'get_my_effective_features',
    'get_my_effective_map_settings',
    'get_my_profile_display_preferences',
  ])
    assert.equal(expectedLogoutRead({ ...read, path: '/rest/v1/rpc/' + name }, [event]), true);
});
test('never excuses mutations, unknown reads or other HTTP outcomes', () => {
  for (const change of [
    { path: '/rest/v1/rpc/change_family_stay_v1' },
    { path: '/rest/v1/rpc/get_family_complete_planner_view_v1' },
    { method: 'GET' },
    { status: 401 },
    { status: 500 },
    { status: 200 },
  ])
    assert.equal(expectedLogoutRead({ ...read, ...change }, [event]), false);
});
test('a later session or another browser profile cannot inherit an earlier revocation', () => {
  assert.equal(expectedLogoutRead({ ...read, sessionHash: fresh }, [event]), false);
  assert.equal(expectedLogoutRead({ ...read, profile: 'desktop' }, [event]), false);
});
test('a later logout cannot excuse an earlier failed read', () => {
  assert.equal(expectedLogoutRead({ ...read, endSequence: 9 }, [event]), false);
});
test('local, failed and unconfirmed logout events cannot excuse a refusal', () => {
  for (const change of [{ scope: 'local' }, { scope: 'others' }, { status: 403 }, { status: undefined }])
    assert.equal(expectedLogoutRead(read, [{ ...event, ...change }]), false);
  assert.equal(expectedLogoutRead(read, []), false);
});
test('missing identities and malformed ordering remain unexpected', () => {
  for (const change of [
    { sessionHash: undefined },
    { sessionHash: '' },
    { endSequence: undefined },
    { endSequence: 0 },
    { endSequence: 10.5 },
  ])
    assert.equal(expectedLogoutRead({ ...read, ...change }, [event]), false);
  assert.equal(expectedLogoutRead(read, [{ ...event, startSequence: null }]), false);
});
test('only the matching confirmed event can classify a refusal among other sign-ins', () => {
  const wrong = { ...event, sessionHashes: [fresh] };
  assert.equal(expectedLogoutRead(read, [wrong]), false);
  assert.equal(expectedLogoutRead(read, [wrong, event]), true);
});
