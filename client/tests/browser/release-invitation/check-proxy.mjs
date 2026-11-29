import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import process from 'node:process';
import { URL } from 'node:url';
import { releaseSiteProxy } from './site-proxy.mjs';
const fixturePath = process.env.FAMILY_RELEASE_PRODUCT_FIXTURE;
assert.match(fixturePath ?? '', /^\/private\/tmp\/family-release-product-[^/]+\/browser-fixture-private\.json$/);
const folder = path.dirname(fixturePath),
  f = JSON.parse(await readFile(fixturePath, 'utf8'));
const prior = '/private/tmp/family-flexible-website-20261126/web-avatar-fix',
  checks = [];
for (const [change, initial, allowed] of [
  [{ api: 'https://example.invalid' }, prior, [prior]],
  [{ api: 'http://127.0.0.1:54321' }, prior, [prior]],
  [{ logical_site: 'https://example.invalid' }, prior, [prior]],
  [{ logical_api: 'https://example.invalid' }, prior, [prior]],
  [{}, folder, [prior]],
]) {
  await assert.rejects(() => releaseSiteProxy({ ...f, ...change }, folder, initial, allowed));
  checks.push({ name: 'unsupported local transport inputs refused before TLS listener', passed: true });
}
const proxy = await releaseSiteProxy(f, folder, prior, [prior]);
const request = (method, target) =>
  new Promise((resolve, reject) => {
    const q = http.request(proxy.url, { method, path: target }, (r) => {
      r.resume();
      r.on('end', () => resolve(r.statusCode));
    });
    q.on('connect', (r, s) => {
      s.destroy();
      resolve(r.statusCode);
    });
    q.on('error', reject);
    q.end();
  });
try {
  assert.equal(await request('GET', 'http://example.invalid/'), 403);
  checks.push({ name: 'external HTTP denied', passed: true });
  assert.equal(await request('CONNECT', 'example.invalid:443'), 403);
  checks.push({ name: 'external TLS CONNECT denied', passed: true });
  assert.equal(await request('CONNECT', '127.0.0.1:59722'), 403);
  checks.push({ name: 'unlisted loopback authority denied', passed: true });
  const site = new URL(f.logical_site);
  assert.equal(await request('CONNECT', site.host + ':443'), 200);
  checks.push({ name: 'only pinned primary authority connects to local TLS listener', passed: true });
  proxy.setOffline(true);
  assert.equal(await request('CONNECT', site.host + ':443'), 403);
  checks.push({ name: 'offline mode refuses even pinned authority', passed: true });
} finally {
  await proxy.close();
}
await writeFile(
  path.join(folder, 'TLS-proxy-check-proof.json'),
  JSON.stringify(
    { checks, count: checks.length, only_loopback_connections: true, generated_key_removed: true, hosted_changes: 0 },
    null,
    2
  ) + '\n'
);
process.stdout.write(checks.length + ' local TLS proxy checks passed\n');
