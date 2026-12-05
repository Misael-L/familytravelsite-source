import assert from 'node:assert/strict';
import test from 'node:test';
import { familySecurityHeadersForBackend, renderFamilySecurityHeaders } from './familySecurityHeaders.mjs';

test('only the selected backend and its realtime origin enter the policy', () => {
  const policy = familySecurityHeadersForBackend('https://fixture-project.example.invalid')['Content-Security-Policy'];
  assert.match(
    policy,
    /connect-src 'self' blob: https:\/\/fixture-project\.example\.invalid wss:\/\/fixture-project\.example\.invalid /
  );
  assert.doesNotMatch(policy, /\*\.supabase\.co|connect-src[^;]* https:;|\sws:\s|\swss:\s/);
  assert.doesNotMatch(policy, /'unsafe-eval'|'unsafe-inline'[^;]*;[^;]*script-src/);
  assert.match(policy, /object-src 'none';/);
  assert.match(policy, /script-src 'self' 'wasm-unsafe-eval';/);
});

test('invalid and injectable origins fail before an asset is produced', () => {
  for (const origin of [
    'http://fixture-project.example.invalid',
    'https://fixture-project.example.invalid/',
    'https://user:password@fixture-project.example.invalid',
    'https://fixture-project.example.invalid/path',
    'https://fixture-project.example.invalid?q=1',
    'https://fixture-project.example.invalid#fragment',
    'https://fixture-project.example.invalid; script-src *',
    'data:text/html,test',
  ])
    assert.throws(() => familySecurityHeadersForBackend(origin));
});

test('an explicit disposable loopback target retains its port without authorizing other hosts', () => {
  const policy = familySecurityHeadersForBackend('http://127.0.0.1:5199')['Content-Security-Policy'];
  assert.match(policy, /http:\/\/127\.0\.0\.1:5199 ws:\/\/127\.0\.0\.1:5199/);
  assert.doesNotMatch(policy, /upgrade-insecure-requests/);
  assert.throws(() => familySecurityHeadersForBackend('http://127.0.0.1.example.invalid:5199'));
});

test('global protection preserves the descriptor cache rule and device features', () => {
  const headers = familySecurityHeadersForBackend('https://fixture-project.example.invalid');
  const file = renderFamilySecurityHeaders(
    'https://fixture-project.example.invalid',
    '/family-build.json\n  Cache-Control: no-store\n'
  );
  assert.match(file, /^\/\*\n/);
  assert.match(file, /\/family-build\.json\n {2}Cache-Control: no-store\n$/);
  assert.equal(headers['X-Frame-Options'], 'DENY');
  assert.equal(headers['X-Content-Type-Options'], 'nosniff');
  assert.equal(headers['Strict-Transport-Security'], 'max-age=31536000');
  assert.match(headers['Permissions-Policy'], /camera=\(self\), microphone=\(self\), geolocation=\(self\)/);
  assert.match(headers['Content-Security-Policy'], /trek-tile:/);
});
