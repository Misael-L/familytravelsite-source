import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
// Actual renderer, IndexedDB and Web Locks; modeled HTTP and synthetic cached
// Auth only. This never contacts or qualifies a real GoTrue/Storage service.
const out = resolve(process.argv[2]);
await mkdir(out, { recursive: true, mode: 0o700 });
const fixture = JSON.parse(
  await readFile(new URL('../../family-backend/tests/expenseFxCopySqlFixture.json', import.meta.url), 'utf8')
).records;
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const results = [];
const deferred = () => {
  let resolve;
  const promise = new Promise((r) => (resolve = r));
  return { resolve, promise };
};
try {
  for (const [device, viewport] of [
    ['desktop', { width: 1440, height: 1000 }],
    ['phone', { width: 390, height: 844 }],
  ]) {
    for (const mode of ['happy', 'lost', 'absent', 'list', 'close', 'keyboard', 'withdraw', 'expire']) {
      const context = await browser.newContext({ viewport, serviceWorkers: 'block' }),
        page = await context.newPage(),
        errors = [],
        external = [],
        calls = [],
        gate = deferred();
      let held = false;
      page.on('pageerror', (e) => errors.push(e.message));
      await page.route('**/*', async (route) => {
        const request = route.request(),
          url = new URL(request.url());
        if (url.origin === 'http://127.0.0.1:5794') return route.continue();
        if (url.origin !== 'http://127.0.0.1:58071') {
          external.push(url.origin);
          return route.abort();
        }
        const headers = {
          'access-control-allow-origin': '*',
          'access-control-allow-headers':
            'apikey,authorization,content-type,x-client-info,accept-profile,content-profile,prefer',
          'access-control-allow-methods': 'POST,OPTIONS',
          'content-type': 'application/json',
        };
        if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
        const name = url.pathname.split('/').pop(),
          body = request.postDataJSON();
        calls.push({ name, body });
        if (name === 'copy_family_trip_with_fx_v2') {
          const n = calls.filter((c) => c.name === name).length;
          if (mode === 'absent' && n === 1) return route.abort('failed');
          if (mode === 'close' && n === 1) {
            held = true;
            await gate.promise;
          }
          await page.evaluate(() => (window.__copyProbe.state.committed = true));
          if (mode === 'lost' && n === 1) return route.abort('failed');
          return route.fulfill({ status: 200, headers, body: JSON.stringify(fixture.copy_receipt) });
        }
        if (name === 'get_family_trip_fx_copy_outcome_v2') {
          if (!(await page.evaluate(() => window.__copyProbe.state.committed)))
            return route.fulfill({
              status: 403,
              headers,
              body: JSON.stringify({ code: '42501', message: 'Scoped outcome unavailable' }),
            });
          const o = structuredClone(fixture.copy_outcome);
          o.operation_id = body.p_operation_id;
          o.scope = body.p_scope;
          o.origins.forEach((v) => (v.operation_id = body.p_operation_id));
          return route.fulfill({ status: 200, headers, body: JSON.stringify(o) });
        }
        throw Error('Unexpected local RPC ' + name);
      });
      try {
        await page.goto('http://127.0.0.1:5794/tests/browser/trip-copy.html');
        await page.getByRole('button', { name: 'Open copy dialog', exact: true }).waitFor();
        if (mode === 'withdraw') await page.evaluate(() => window.__copyProbe.prepare());
        if (mode === 'list') await page.evaluate(() => (window.__copyProbe.state.rejectList = true));
        await page.getByRole('button', { name: 'Open copy dialog', exact: true }).click();
        const dialog = page.getByRole('dialog', { name: 'Copy this trip?', exact: true });
        await dialog.waitFor();
        const close = () => dialog.getByRole('button', { name: 'Close', exact: true }).last().click();
        if (mode === 'happy') {
          await dialog.getByRole('button', { name: 'Copy trip', exact: true }).waitFor();
          const box = await dialog.boundingBox();
          assert(box.width <= 449 && box.x >= 0 && box.x + box.width <= viewport.width + 1);
          await page.waitForTimeout(200);
          await page.screenshot({ path: resolve(out, device + '-initial.png') });
        }
        if (mode === 'keyboard') {
          await page.keyboard.press('Tab');
          assert(await dialog.evaluate((el) => el.contains(document.activeElement)));
          await page.keyboard.press('Escape');
          await dialog.waitFor({ state: 'detached' });
          assert.equal(calls.length, 0);
        } else if (mode === 'withdraw') {
          await page.evaluate(() => window.__copyProbe.offline(true));
          assert(await dialog.getByRole('button', { name: 'Send saved copy', exact: true }).isDisabled());
          await dialog.getByRole('button', { name: 'Withdraw unsubmitted copy', exact: true }).click();
          await dialog.getByText('This unsubmitted request was withdrawn.', { exact: false }).waitFor();
          assert.deepEqual(await page.evaluate(() => window.__copyProbe.snapshot()), {
            queue: 0,
            phases: ['withdrawn'],
          });
          assert.equal(calls.length, 0);
        } else if (mode === 'expire') {
          await page.evaluate(() => window.__copyProbe.expire());
          await dialog.getByText('This view ended.', { exact: false }).waitFor();
          assert.equal(await dialog.getByText('Iceland', { exact: true }).count(), 0);
          assert.equal(calls.length, 0);
        } else {
          await dialog.getByRole('button', { name: 'Copy trip', exact: true }).click();
          if (mode === 'close') {
            await page.waitForFunction(() => window.__copyProbe.state !== undefined);
            while (!held) await new Promise((r) => setTimeout(r, 20));
            await close();
            gate.resolve();
            await page.waitForTimeout(200);
            await page.getByRole('button', { name: 'Open copy dialog', exact: true }).click();
            await dialog.waitFor();
            await dialog.getByRole('button', { name: 'Check saved result', exact: true }).click();
          } else if (mode === 'lost' || mode === 'absent') {
            await dialog.getByRole('alert').waitFor();
            await dialog.getByRole('button', { name: 'Check saved result', exact: true }).waitFor();
            if (mode === 'lost') {
              await page.screenshot({ path: resolve(out, device + '-held.png') });
              await close();
              await page.getByRole('button', { name: 'Open copy dialog', exact: true }).click();
              await dialog.waitFor();
            }
            const before = calls.length;
            await page.waitForTimeout(75);
            assert.equal(calls.length, before);
            await dialog.getByRole('button', { name: 'Check saved result', exact: true }).click();
            if (mode === 'absent') {
              await dialog.getByRole('alert').waitFor();
              await dialog.getByRole('button', { name: 'Retry saved copy', exact: true }).click();
            }
          } else if (mode === 'list') {
            await dialog.getByRole('alert').waitFor();
            await dialog.getByRole('button', { name: 'Refresh copied trip', exact: true }).waitFor();
            assert.equal(await page.evaluate(() => window.__copyProbe.state.published), 0);
            await page.evaluate(() => (window.__copyProbe.state.rejectList = false));
            await dialog.getByRole('button', { name: 'Refresh copied trip', exact: true }).click();
          }
          await page.getByRole('status').filter({ hasText: 'Copied trip confirmed' }).waitFor();
          assert.equal(await page.evaluate(() => window.__copyProbe.state.published), 1);
          assert.deepEqual(await page.evaluate(() => window.__copyProbe.snapshot()), {
            queue: 0,
            phases: ['committed'],
          });
          const copies = calls.filter((c) => c.name === 'copy_family_trip_with_fx_v2');
          assert.equal(copies.length, mode === 'absent' ? 2 : 1);
          if (mode === 'absent') assert.deepEqual(copies[0].body, copies[1].body);
          assert(
            calls.every((c) => ['copy_family_trip_with_fx_v2', 'get_family_trip_fx_copy_outcome_v2'].includes(c.name))
          );
        }
        assert.deepEqual(errors, []);
        assert.deepEqual(external, []);
        results.push({ device, mode, passed: true, requests: calls.map((c) => c.name) });
        console.log(JSON.stringify({ device, mode, passed: true }));
      } catch (error) {
        await page.screenshot({ path: resolve(out, device + '-' + mode + '-failure.png') });
        await writeFile(
          resolve(out, device + '-' + mode + '-failure.json'),
          JSON.stringify(
            { error: String(error), errors, external, calls, body: await page.locator('body').innerText() },
            null,
            2
          )
        );
        throw error;
      } finally {
        gate.resolve();
        await context.close();
      }
    }
  }
  await writeFile(
    resolve(out, 'browser-results.json'),
    JSON.stringify(
      {
        complete: true,
        cases: results.length,
        real_renderer_IndexedDB_and_WebLocks: true,
        controlled_HTTP: true,
        synthetic_cached_Auth: true,
        real_GoTrue_Storage_HTTP: false,
        production_release_artifact: false,
        results,
      },
      null,
      2
    ) + '\n'
  );
} finally {
  await browser.close();
}
