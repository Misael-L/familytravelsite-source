/** Exact schema303 compiled assets; real local service traffic only. */
import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile, realpath } from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';
import { hash, save } from './compiledRemovalApp.mjs';
export {
  closeDialog,
  confirmReachable,
  costs,
  hash,
  localRows,
  login,
  save,
  session,
  until,
} from './compiledRemovalApp.mjs';
const mime = {
  '.js': 'application/javascript',
  '.css': 'text/css',
  '.html': 'text/html',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
  '.wasm': 'application/wasm',
  '.webp': 'image/webp',
};
export async function artifactServers(input) {
  const root = await realpath(input.artifact);
  assert(
    [
      '/private/tmp/family-history-app303-build-',
      '/private/tmp/family-trip-people-app322-build-',
      '/private/tmp/family-trip-metadata-app327-build-',
      '/private/tmp/family-trip-discovery-app328-build-',
      '/private/tmp/family-trip-cover-app340-build-',
      '/private/tmp/family-trip-sharing-app343-build-',
    ].some((prefix) => root.startsWith(prefix)) && root.endsWith('/source/client/dist')
  );
  for (const [name, sha] of Object.entries(input.manifest))
    assert.equal(hash(await readFile(path.join(root, name))), sha);
  const servers = [];
  const origins = [];
  for (let i = 0; i < 2; i++) {
    const server = createServer(async (req, res) => {
      try {
        if (!['GET', 'HEAD'].includes(req.method)) {
          res.writeHead(405);
          return res.end();
        }
        let file = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname).slice(1);
        if (!file || (!path.extname(file) && !Object.hasOwn(input.manifest, file))) file = 'index.html';
        const target = path.resolve(root, file);
        if (!target.startsWith(root + path.sep) || !Object.hasOwn(input.manifest, file)) {
          res.writeHead(404);
          return res.end();
        }
        const bytes = await readFile(target);
        assert.equal(hash(bytes), input.manifest[file]);
        res.writeHead(200, {
          'content-type': mime[path.extname(file)] ?? 'application/octet-stream',
          'cache-control': 'no-store',
        });
        res.end(req.method === 'HEAD' ? undefined : bytes);
      } catch {
        res.writeHead(500);
        res.end();
      }
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    servers.push(server);
    origins.push('http://127.0.0.1:' + server.address().port);
  }
  return {
    site: origins[0],
    other: origins[1],
    close: async () => {
      for (const server of servers) await new Promise((resolve) => server.close(resolve));
    },
  };
}
export async function launchOwnedBrowser(input, output) {
  const owner = await chromium.launchServer({
    channel: 'chrome',
    headless: true,
    host: '127.0.0.1',
    args: [
      '--disable-background-networking',
      '--disable-component-update',
      '--disable-sync',
      '--family-qa-owner=' + input.browserNonce + '-historyapp303',
    ],
  });
  const parts = execFileSync('/bin/ps', ['-o', 'pid=,ppid=,pgid=,uid=,lstart=', '-p', String(owner.process().pid)], {
    encoding: 'utf8',
    env: { ...process.env, LC_ALL: 'C' },
  })
    .trim()
    .split(/\s+/);
  const [pid, parent_pid, pgid, uid] = parts.slice(0, 4).map(Number);
  assert.equal(parent_pid, process.pid);
  assert.equal(pgid, pid);
  assert.equal(uid, process.getuid());
  await save(output, 'chromium-owner-private.json', {
    format: 'family-booking-chromium-owner.v1',
    nonce: input.browserNonce,
    parent_pid,
    pid,
    pgid,
    uid,
    lstart: parts.slice(4).join(' '),
  });
  return { owner, browser: await chromium.connect(owner.wsEndpoint()) };
}
