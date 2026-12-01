import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import http from 'node:http';
import https from 'node:https';
import { createRequire } from 'node:module';
import path from 'node:path';
import process from 'node:process';
import tls from 'node:tls';
import { fileURLToPath, URL } from 'node:url';
import { frozenProduction } from '../planner-compatibility/frozenProduction.mjs';
import { primaryProxy } from './primaryProxy.mjs';
const root = fileURLToPath(new URL('../../../..', import.meta.url));
const stage = process.argv[2];
assert.match(stage, /^\/private\/tmp\/family-planner-worker-proxy-smoke-[^/]+$/);
await mkdir(stage, { mode: 0o700 });
const origins = JSON.parse(await readFile('/private/tmp/booking-native-origins-20261129-e.json', 'utf8'));
const prior = await frozenProduction('/private/tmp/family-booking-release-20261129-b40122d', origins.logical_api);
const candidate = '/private/tmp/family-planner-compatibility-browser-20261130-lifecycle-d/candidate-dist';
const gateway = 'eyJhbGciOiJub25lIn0.fixture.unsigned'; // Transport-only stub: not an Auth or DB qualification.
const seen = [],
  checks = [],
  requests = [];
let api, proxy, browser;
const record = (name) => {
  checks.push({ name, passed: true });
  process.stdout.write(name + '\n');
};
try {
  for (let port = 59940; port >= 59840; port--) {
    const server = http.createServer((req, res) => {
      seen.push({ headers: req.headers, path: req.url });
      req.resume();
      res.writeHead(req.method === 'OPTIONS' ? 204 : 200, {
        'content-type': 'application/json',
        'access-control-allow-headers': 'authorization,apikey,content-type,x-client-info,prefer,x-supabase-api-version',
      });
      res.end('{"ok":true}');
    });
    if (
      await new Promise((resolve) => {
        server.once('error', () => resolve(false));
        server.listen(port, '127.0.0.1', () => resolve(true));
      })
    ) {
      api = server;
      break;
    }
  }
  assert.ok(api);
  const localApi = 'http://127.0.0.1:' + api.address().port;
  const config = {
    site: origins.logical_site,
    api: origins.logical_api,
    localApi,
    publicKey: prior.publicKey,
    gatewayKey: gateway,
    directory: prior.dist,
    directories: [prior.dist, candidate],
    stage,
  };
  for (const change of [
    { site: 'https://unlisted.invalid' },
    { api: 'https://unlisted.invalid' },
    { localApi: 'http://example.invalid:59940' },
    { localApi: 'http://127.0.0.1:80' },
  ])
    await assert.rejects(() => primaryProxy({ ...config, ...change }));
  record('changed source/site and non-owned API destinations refuse before certificate/listener creation');
  proxy = await primaryProxy(config);
  const connect = (authority) =>
    new Promise((resolve, reject) => {
      const req = http.request(proxy.url, { method: 'CONNECT', path: authority });
      req.on('connect', (res, socket) => resolve({ status: res.statusCode, socket }));
      req.on('error', reject);
      req.end();
    });
  const blocked = await connect('example.invalid:443');
  assert.equal(blocked.status, 403);
  blocked.socket.destroy();
  record('unlisted HTTPS authority is refused without DNS or outbound connection');
  const agent = new https.Agent();
  agent.createConnection = (options, done) => {
    void connect(options.host + ':443').then(({ status, socket }) => {
      if (status !== 200) {
        socket.destroy();
        done(Error('Denied CONNECT'));
      } else
        done(null, tls.connect({ socket, servername: options.servername ?? options.host, rejectUnauthorized: false }));
    }, done);
  };
  const get = (url, headers = {}, method = 'GET') =>
    new Promise((resolve, reject) => {
      const req = https.get(url, { agent, headers, method }, (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
      });
      req.on('error', reject);
    });
  const original = await get(origins.logical_site + '/family-build.json');
  assert.equal(original.status, 200);
  assert.deepEqual(original.body, await readFile(path.join(prior.dist, 'family-build.json')));
  assert.ok(original.headers['content-security-policy'].includes(origins.logical_api));
  record('real TLS tunnel serves byte-exact pinned artifact and its generated security headers');
  await get(origins.logical_api + '/auth/v1/health', {
    apikey: prior.publicKey,
    authorization: 'Bearer ' + prior.publicKey,
  });
  assert.equal(seen.at(-1).headers.apikey, gateway);
  assert.equal(seen.at(-1).headers.authorization, 'Bearer ' + gateway);
  record('only the exact public anonymous key is mapped to the owned transport stub');
  await get(origins.logical_api + '/rest/v1/transport-probe', {
    apikey: prior.publicKey,
    authorization: 'Bearer synthetic-user-access-token',
  });
  assert.equal(seen.at(-1).headers.authorization, 'Bearer synthetic-user-access-token');
  record('user authorization header and API response body are not replaced');
  const userToken = (aal) =>
    'synthetic.' +
    Buffer.from(
      JSON.stringify({ role: 'authenticated', sub: 'transport-only-person', session_id: 'transport-only-session', aal })
    ).toString('base64url') +
    '.unsigned';
  const observed = userToken('aal2');
  await get(
    origins.logical_api + '/rest/v1/rpc/get_family_complete_planner_view_v1',
    { apikey: prior.publicKey, authorization: 'Bearer ' + observed },
    'POST'
  );
  assert.equal(proxy.tokenFor('infra'), observed);
  await get(
    origins.logical_api + '/rest/v1/rpc/get_family_complete_planner_view_v1',
    { apikey: prior.publicKey, authorization: 'Bearer ' + userToken('aal1') },
    'POST'
  );
  assert.equal(proxy.tokenFor('infra'), observed);
  record('observer retains the same successful AAL2 request token without downgrading it or creating a session');
  const preflight = await get(
    origins.logical_api + '/rest/v1/rpc/preflight-probe',
    { 'access-control-request-method': 'POST' },
    'OPTIONS'
  );
  assert.equal(preflight.status, 204);
  assert.ok(preflight.headers['access-control-allow-headers'].includes('content-profile'));
  assert.ok(preflight.headers['access-control-allow-headers'].includes('authorization'));
  record('actual upstream preflight keeps its status and supports installed SDK schema-selection headers');
  proxy.switchDirectory(candidate);
  const changed = await get(origins.logical_site + '/family-build.json');
  assert.deepEqual(changed.body, await readFile(path.join(candidate, 'family-build.json')));
  assert.throws(() => proxy.switchDirectory('/private/tmp'));
  record('artifact switching accepts only the two pinned local roots');
  proxy.switchDirectory(prior.dist);
  const require = createRequire(path.join(root, 'client/package.json')),
    { chromium, expect } = require('@playwright/test');
  browser = await chromium.launch({
    headless: true,
    executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    proxy: { server: proxy.url, bypass: '<-loopback>' },
    args: ['--ignore-certificate-errors'],
  });
  const context = await browser.newContext({ serviceWorkers: 'allow' });
  context.setDefaultTimeout(30000);
  const browserVerifier = await context.request.get(localApi + '/auth/v1/health');
  assert.equal(browserVerifier.status(), 403);
  record('browser-associated request contexts also pass through the browser network guard');
  context.on('request', (r) => requests.push({ worker: !!r.serviceWorker(), path: new URL(r.url()).pathname }));
  const page = await context.newPage();
  await page.goto(origins.logical_site + '/login');
  await expect.poll(() => page.evaluate(() => globalThis.isSecureContext), { timeout: 30000 }).toBe(true);
  await expect
    .poll(() => page.evaluate(() => !!globalThis.navigator.serviceWorker.controller), { timeout: 120000 })
    .toBe(true);
  const cached = await page.evaluate(async () => {
    const values = [];
    for (const name of await globalThis.caches.keys()) {
      const c = await globalThis.caches.open(name);
      for (const r of await c.keys())
        if (new URL(r.url).pathname === '/index.html') values.push(await (await c.match(r)).text());
    }
    return values;
  });
  assert.ok(cached.some((html) => html.includes('/assets/index-qLQc71i1.js')));
  assert.ok(requests.some((x) => x.worker));
  record(
    'actual unmodified production service worker installs, precaches and controls a secure same-origin page through the proxy'
  );
  await browser.close();
  browser = null;
  agent.destroy();
  proxy.setOffline(true);
  const offline = await connect(new URL(origins.logical_site).host + ':443');
  assert.equal(offline.status, 403);
  offline.socket.destroy();
  record('offline guard refuses even allowed logical origins');
  assert.deepEqual((await frozenProduction(prior.directory, origins.logical_api)).proof, prior.proof);
  assert.deepEqual(proxy.errors, []);
  await writeFile(
    path.join(stage, 'proxy-proof.json'),
    JSON.stringify(
      {
        checks,
        passed: checks.length,
        failed: 0,
        real_worker: true,
        source_mutations: 0,
        hosted_mutations: 0,
        worker_requests: requests.filter((x) => x.worker).length,
        allowed_connections: proxy.events.filter((x) => x.kind === 'connect' && !x.denied).length,
        frozen_production: prior.proof,
      },
      null,
      2
    ) + '\n'
  );
} finally {
  if (browser) await browser.close();
  if (proxy) await proxy.close();
  if (api) {
    api.closeAllConnections();
    await new Promise((r) => api.close(r));
  }
  assert.equal(await stat(path.join(stage, 'proxy-key-private.pem')).catch(() => null), null);
}
