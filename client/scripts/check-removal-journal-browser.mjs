import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createServer } from 'vite';
const out = resolve(process.argv[2]);
assert(out.startsWith('/private/tmp/'));
await mkdir(out, { recursive: true, mode: 0o700 });
const flags = {
  VITE_SUPABASE_URL: 'http://127.0.0.1:58071',
  VITE_FAMILY_EXPENSE_READ_QUALIFICATION: 'local-v5',
  VITE_FAMILY_EXPENSE_COMMAND_QUALIFICATION: 'local-original-v1',
  VITE_FAMILY_EXPENSE_FX_RECOVERY_QUALIFICATION: 'local-original-v1',
  VITE_FAMILY_EXPENSE_PLANNING_DELETE_QUALIFICATION: 'local-journal-v2',
};
const define = Object.fromEntries(Object.entries(flags).map(([k, v]) => ['import.meta.env.' + k, JSON.stringify(v)]));
const server = await createServer({
  root: resolve('client'),
  configFile: resolve('client/vite.config.js'),
  define,
  server: { host: '127.0.0.1', port: 0, strictPort: false },
  clearScreen: false,
});
await server.listen();
const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
const browser = await chromium.launch({ channel: 'chrome', headless: true }),
  results = [];
async function page(context) {
  const p = await context.newPage();
  p.setDefaultTimeout(15000);
  await p.goto(origin + '/tests/browser/removal-journal.html');
  await p.waitForFunction(() => !!window.__removalJournal);
  return p;
}
const call = (p, name, ...args) =>
  p.evaluate(async ({ name, args }) => window.__removalJournal[name](...args), { name, args });
try {
  for (const kind of ['direct', 'propose', 'review'])
    for (const lost of [false, true]) {
      const c = await browser.newContext({ serviceWorkers: 'block' }),
        external = [];
      await c.route('**/*', (r) => {
        if (new URL(r.request().url()).origin === origin) return r.continue();
        external.push(r.request().url());
        return r.abort();
      });
      const p = await page(c);
      await call(p, 'init', kind);
      const e = await call(p, 'retain');
      if (lost) await call(p, 'mode', 'lost');
      const result = await call(p, 'action', 'submit', e);
      assert.equal(result.ok, !lost);
      let state = await call(p, 'snapshot');
      assert.equal(state.phase, lost ? 'attempted' : kind === 'propose' ? 'proposed' : 'committed');
      await p.reload();
      await p.waitForFunction(() => !!window.__removalJournal);
      await call(p, 'init', kind, lost ? (kind === 'propose' ? 'proposed' : 'committed') : 'unknown');
      state = await call(p, 'snapshot');
      assert.deepEqual(state.entry.row.body, e.row.body);
      if (lost) {
        const recovered = await call(p, 'action', 'inspect', state.entry);
        assert(recovered.ok);
        state = await call(p, 'snapshot');
        assert.equal(state.phase, kind === 'propose' ? 'proposed' : 'committed');
        assert.deepEqual(state.calls, ['inspect']);
      }
      assert.equal(state.rows, 0);
      assert.equal(state.version, 18);
      assert.equal(external.length, 0);
      results.push({ case: kind + (lost ? '-lost-and-reloaded' : '-committed-reload'), passed: true });
      await c.close();
    }
  for (const scenario of [
    'unknown',
    'stop',
    'offline-withdraw',
    'no-lock',
    'successor',
    'capacity',
    'source-account',
    'export',
  ]) {
    const c = await browser.newContext({ serviceWorkers: 'block' });
    await c.route('**/*', (r) => (new URL(r.request().url()).origin === origin ? r.continue() : r.abort()));
    const p = await page(c);
    await call(p, 'init');
    if (scenario === 'capacity') {
      await call(p, 'capacity');
      await assert.rejects(call(p, 'retain'));
      const s = await call(p, 'snapshot');
      assert.equal(s.rows, 0);
      assert.equal(s.meta.familyBookingCreationArchive.expense_commands.length, 1000);
    } else {
      const e = await call(p, 'retain');
      if (scenario === 'unknown') {
        const s = await call(p, 'action', 'inspect', e);
        assert(s.ok);
        assert.equal((await call(p, 'snapshot')).phase, 'prepared');
      }
      if (scenario === 'stop') {
        await call(p, 'mode', 'lostCancel');
        assert.equal((await call(p, 'action', 'cancel', e)).ok, false);
        assert.equal((await call(p, 'snapshot')).phase, 'cancellation_pending');
        await call(p, 'mode', '');
        const s = await call(p, 'action', 'inspect', (await call(p, 'snapshot')).entry);
        assert(s.ok);
        assert.equal((await call(p, 'snapshot')).phase, 'cancelled');
      }
      if (scenario === 'offline-withdraw') {
        await call(p, 'offline', true);
        assert((await call(p, 'action', 'withdraw', e)).ok);
        const s = await call(p, 'snapshot');
        assert.equal(s.phase, 'withdrawn');
        assert.deepEqual(s.calls, []);
      }
      if (scenario === 'no-lock') {
        await call(p, 'noLocks');
        assert.equal((await call(p, 'action', 'submit', e)).ok, false);
        assert.deepEqual((await call(p, 'snapshot')).calls, []);
      }
      if (scenario === 'successor') {
        await call(p, 'session');
        assert.equal((await call(p, 'action', 'submit', e)).ok, false);
        assert((await call(p, 'action', 'cancel', e)).ok);
        assert.deepEqual((await call(p, 'snapshot')).calls, ['cancel']);
      }
      if (scenario === 'source-account') {
        const before = await call(p, 'snapshot'),
          other = await call(p, 'switchAccount');
        assert.notEqual(other.db, before.db);
        assert.equal(other.rows, 0);
        assert.equal((await call(p, 'action', 'inspect', e)).ok, false);
        await call(p, 'switchAccount', true);
        assert.deepEqual((await call(p, 'snapshot')).entry, e);
      }
      if (scenario === 'export') {
        const saved = await call(p, 'export');
        assert.equal(JSON.parse(saved.payload).automatic_replay, false);
        assert(saved.payload.includes('family.original-command-archive.v23'));
        assert.equal((await call(p, 'snapshot')).phase, 'prepared');
      }
    }
    results.push({ case: scenario, passed: true });
    await c.close();
  }
  const c = await browser.newContext({ serviceWorkers: 'block' });
  await c.route('**/*', (r) => (new URL(r.request().url()).origin === origin ? r.continue() : r.abort()));
  const a = await page(c);
  await call(a, 'init');
  const e = await call(a, 'retain');
  const b = await page(c);
  await call(b, 'init');
  const other = (await call(b, 'snapshot')).entry;
  await call(a, 'mode', 'pause');
  await call(a, 'start', 'submit', e);
  await a.waitForFunction(() => window.__removalJournal.snapshot().then((s) => s.calls.length === 1));
  await call(b, 'start', 'submit', other);
  assert.deepEqual((await call(b, 'snapshot')).calls, []);
  await call(a, 'release');
  assert((await call(a, 'result')).ok);
  assert.equal((await call(b, 'result')).ok, false);
  assert.deepEqual((await call(b, 'snapshot')).calls, []);
  assert.equal((await call(b, 'snapshot')).phase, 'committed');
  results.push({ case: 'two-tabs-real-Web-Locks-and-IndexedDB', passed: true });
  await c.close();
  await writeFile(
    out + '/proof.json',
    JSON.stringify(
      {
        complete: true,
        real_Chrome_IndexedDB_and_WebLocks: true,
        modeled_transport: true,
        whole_App_qualified: false,
        hosted_calls: false,
        checks: results,
        checks_count: results.length,
      },
      null,
      2
    ) + '\n'
  );
  console.log(JSON.stringify({ complete: true, checks: results.length, out }));
} finally {
  await browser.close();
  await server.close();
}
