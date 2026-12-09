/** Local compiled-App harness. All business traffic goes to the owned real services. */
import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, createHmac } from 'node:crypto';
import { readFile, realpath, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';
export const hash = (value) => createHash('sha256').update(value).digest('hex');
export const save = (output, name, value) =>
  writeFile(path.join(output, name), JSON.stringify(value, null, 2) + '\n', { mode: 0o600 });
export async function until(fn, timeout = 45000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if (await fn()) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw Error('Expected compiled App state did not arrive');
}
export function totp(secret) {
  let bits = '';
  for (const c of secret.replace(/=+$/, '').toUpperCase())
    bits += 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0');
  const key = Buffer.from(bits.match(/.{8}/g).map((v) => parseInt(v, 2))),
    step = Buffer.alloc(8);
  step.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const digest = createHmac('sha1', key).update(step).digest(),
    i = digest[19] & 15;
  return String((digest.readUInt32BE(i) & 0x7fffffff) % 1000000).padStart(6, '0');
}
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
  assert(root.startsWith('/private/tmp/family-removal-app301-build-') && root.endsWith('/source/client/dist'));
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
      '--family-qa-owner=' + input.browserNonce + '-removalapp301',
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
export async function localRows(page, table) {
  return page.evaluate(async (table) => {
    const rows = [];
    for (const { name } of await indexedDB.databases()) {
      if (!name?.startsWith('trek-offline-f1-')) continue;
      const db = await new Promise((resolve, reject) => {
        const q = indexedDB.open(name);
        q.onsuccess = () => resolve(q.result);
        q.onerror = () => reject(q.error);
      });
      try {
        if (db.objectStoreNames.contains(table))
          rows.push(
            ...(await new Promise((resolve, reject) => {
              const q = db.transaction(table).objectStore(table).getAll();
              q.onsuccess = () => resolve(q.result);
              q.onerror = () => reject(q.error);
            }))
          );
      } finally {
        db.close();
      }
    }
    return rows;
  }, table);
}
export const session = (page) =>
  page.evaluate(() =>
    Object.entries(localStorage)
      .map(([k, v]) => {
        try {
          return k.startsWith('sb-') && k.endsWith('-auth-token') ? JSON.parse(v) : null;
        } catch {
          return null;
        }
      })
      .find((v) => v?.access_token)
  );
export async function login(page, site, actor) {
  await page.goto(site + '/login');
  await page.locator('input[type=email]').fill(actor.email);
  await page.locator('input[type=password]').fill(actor.password);
  await page.locator('button[type=submit]:visible').click();
  const otp = page.locator('input[autocomplete=one-time-code]');
  await otp.waitFor();
  await otp.fill(totp(actor.secret));
  await page.locator('button[type=submit]:visible').click();
  await page.waitForURL('**/dashboard');
  assert((await session(page))?.access_token);
}
export async function costs(page) {
  const direct = page.getByRole('button', { name: 'Costs', exact: true }).last(),
    more = page.getByRole('button', { name: 'More', exact: true });
  await until(async () => (await direct.isVisible()) || (await more.isVisible()));
  if (await direct.isVisible()) await direct.click();
  else {
    await more.click();
    await page
      .getByRole('dialog')
      .getByRole('button', { name: /^Costs(?:\s|\d|$)/ })
      .click();
  }
  await page.getByRole('button', { name: 'Expense proposals', exact: true }).waitFor();
}
export async function openRemoval(page, name, publication = 'direct') {
  await page.getByRole('button', { name: 'Remove ' + name, exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Remove expense', exact: true });
  await dialog.getByRole('region', { name: 'Planning counts', exact: true }).waitFor();
  const text = await dialog.innerText();
  assert(text.includes('90071992547409.93 EUR'));
  assert(text.includes('Original receipt files stay available in Files.'));
  const planning = dialog.getByRole('region', { name: 'Planning counts', exact: true });
  assert.match(await planning.innerText(), /2/);
  assert.match(await planning.innerText(), /3/);
  const mode = dialog.getByRole('combobox', { name: 'Removal mode', exact: true });
  if (await mode.count()) await mode.selectOption(publication);
  await dialog.getByRole('button', { name: 'Review removal', exact: true }).click();
  await dialog
    .getByRole('button', { name: publication === 'direct' ? 'Remove expense' : 'Submit removal proposal', exact: true })
    .waitFor();
  return dialog;
}
export async function openProposal(page, name) {
  await page.getByRole('button', { name: 'Expense proposals', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Expense proposals', exact: true });
  await dialog.getByRole('button', { name: 'Reload proposals', exact: true }).waitFor();
  await until(() => dialog.getByRole('button', { name: 'Reload proposals', exact: true }).isEnabled());
  const buttons = dialog.getByRole('navigation', { name: 'Expense proposals', exact: true }).getByRole('button'),
    count = await buttons.count();
  for (let i = 0; i < count; i++) {
    await buttons.nth(i).click();
    const details = dialog.getByRole('region', { name: 'Expense proposal details', exact: true });
    await details.waitFor();
    if (await details.getByRole('heading', { name, exact: true }).count()) {
      assert((await details.innerText()).includes('90071992547409.93 EUR'));
      await details.getByRole('region', { name: 'Planning counts', exact: true }).waitFor();
      return dialog;
    }
  }
  throw Error('Observed exact removal proposal required');
}
export async function closeDialog(dialog) {
  await dialog.locator('footer').getByRole('button', { name: 'Close', exact: true }).click();
  await dialog.waitFor({ state: 'detached' });
}
export async function confirmReachable(page, dialog, button, viewport, output, file) {
  await button.scrollIntoViewIfNeeded();
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all(
      document
        .getAnimations()
        .filter((a) => a.effect?.getTiming().iterations !== Infinity)
        .map((a) => a.finished.catch(() => {}))
    );
  });
  const box = await button.boundingBox();
  assert(
    box &&
      box.x >= 0 &&
      box.y >= 0 &&
      box.x + box.width <= viewport.width + 1 &&
      box.y + box.height <= viewport.height + 1
  );
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await dialog.screenshot({ path: path.join(output, file) });
}
