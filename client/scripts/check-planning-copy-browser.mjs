import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
// Real Chrome renderer, IndexedDB and Web Locks; isolated component, modeled HTTP
// and synthetic cached Auth. This is not whole-App or real-service qualification.
const out = resolve(process.argv[2]);
await mkdir(out, { recursive: true, mode: 0o700 });
const fixture = JSON.parse(
  await readFile(new URL('../../family-backend/tests/tripPlanningCopySqlFixture.json', import.meta.url), 'utf8')
).records;
const cancelFixture = JSON.parse(
  await readFile(
    new URL('../../family-backend/tests/tripPlanningCopyCancellationSqlFixture.json', import.meta.url),
    'utf8'
  )
).records.cancelled_outcome.cancellation;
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
    for (const mode of [
      'happy',
      'lost',
      'absent',
      'stop',
      'lostStop',
      'unknownStop',
      'list',
      'close',
      'keyboard',
      'withdraw',
      'expire',
    ]) {
      const context = await browser.newContext({ viewport, serviceWorkers: 'block' }),
        page = await context.newPage(),
        errors = [],
        external = [],
        calls = [],
        gate = deferred();
      page.setDefaultTimeout(15000);
      let held = false,
        committed = false,
        cancelled = false,
        original;
      page.on('pageerror', (e) => errors.push(e.message));
      const outcome = (command) => {
        const ack = structuredClone(fixture.ack);
        ack.operation_id = command.operation_id;
        [...ack.financial_origins, ...ack.planning_origins].forEach((v) => (v.operation_id = command.operation_id));
        return {
          format: 'family.trip-planning-copy-outcome.v2',
          operation_id: command.operation_id,
          current_scope: command.scope,
          status: committed ? 'committed' : cancelled ? 'cancelled' : 'unknown',
          acknowledgement: committed ? ack : null,
          cancellation:
            cancelled && !committed
              ? {
                  ...cancelFixture,
                  operation_id: command.operation_id,
                  source_trip_id: command.source_trip_id,
                  original_session_id: command.scope.session_id,
                }
              : null,
        };
      };
      await page.route('**/*', async (route) => {
        const request = route.request(),
          url = new URL(request.url());
        if (url.origin === 'http://127.0.0.1:5795') return route.continue();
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
        const send = (value) => route.fulfill({ status: 200, headers, body: JSON.stringify(value) });
        if (name === 'get_family_trip_planning_copy_write_context_v1')
          return send({
            format: 'family.trip-planning-copy-write-context.v1',
            context: fixture.original.command.context,
            admission: { commands: true, native_controls: false },
          });
        if (name === 'copy_family_trip_with_planning_v1') {
          original = body.p_command;
          const n = calls.filter((c) => c.name === name).length;
          if (['absent', 'stop', 'lostStop', 'unknownStop'].includes(mode) && n === 1) return route.abort('failed');
          if (mode === 'close' && n === 1) {
            held = true;
            await gate.promise;
          }
          committed = true;
          await page.evaluate(() => (window.__planningCopyProbe.state.committed = true));
          if (mode === 'lost' && n === 1) return route.abort('failed');
          return send(outcome(body.p_command).acknowledgement);
        }
        if (name === 'get_family_trip_planning_copy_outcome_v2') {
          assert.deepEqual(body.p_command, original);
          if (body.p_cancel && !committed) {
            if (mode === 'unknownStop') return route.abort('failed');
            cancelled = true;
            if (mode === 'lostStop') return route.abort('failed');
          }
          if (committed) await page.evaluate(() => (window.__planningCopyProbe.state.committed = true));
          return send(outcome(body.p_command));
        }
        throw Error('Unexpected local RPC ' + name);
      });
      try {
        await page.goto('http://127.0.0.1:5795/tests/browser/planning-copy.html');
        await page.getByRole('button', { name: 'Open copy dialog', exact: true }).waitFor();
        const open = () => page.getByRole('button', { name: 'Open copy dialog', exact: true }).click();
        const dialog = page.getByRole('dialog', { name: 'Copy this trip?', exact: true });
        const button = (name) => dialog.getByRole('button', { name, exact: true });
        const close = () => button('Close').last().click();
        const snapshot = () => page.evaluate(() => window.__planningCopyProbe.snapshot());
        if (mode === 'withdraw') await page.evaluate(() => window.__planningCopyProbe.prepare());
        if (mode === 'list') await page.evaluate(() => (window.__planningCopyProbe.state.rejectList = true));
        await open();
        await dialog.waitFor();
        if (mode === 'happy') {
          await button('Copy trip').waitFor();
          await dialog.evaluate(async (el) => {
            await Promise.all(el.getAnimations().map((animation) => animation.finished));
          });
          const box = await dialog.boundingBox();
          assert(box.width <= 449 && box.x >= 0 && box.x + box.width <= viewport.width + 1);
          assert(box.y >= 0 && box.y + box.height <= viewport.height + 1);
          await page.screenshot({ path: resolve(out, device + '-initial.png') });
        }
        if (mode === 'keyboard') {
          await page.keyboard.press('Tab');
          assert(await dialog.evaluate((el) => el.contains(document.activeElement)));
          await page.keyboard.press('Escape');
          await dialog.waitFor({ state: 'detached' });
          assert.equal(calls.length, 0);
        } else if (mode === 'withdraw') {
          await page.evaluate(() => window.__planningCopyProbe.offline(true));
          assert(await button('Send saved copy').isDisabled());
          await button('Withdraw unsubmitted copy').click();
          await dialog.getByText('This unsubmitted request was withdrawn.', { exact: false }).waitFor();
          assert.deepEqual(await snapshot(), { queue: 0, phases: ['withdrawn'] });
          assert.deepEqual(
            calls.map((c) => c.name),
            ['get_family_trip_planning_copy_write_context_v1']
          );
        } else if (mode === 'expire') {
          await page.evaluate(() => window.__planningCopyProbe.expire());
          await dialog.getByText('This view ended.', { exact: false }).waitFor();
          assert.equal(await dialog.getByText('Iceland', { exact: true }).count(), 0);
          assert.equal(calls.length, 0);
        } else {
          await button('Copy trip').click();
          if (mode === 'close') {
            const limit = Date.now() + 10000;
            while (!held && Date.now() < limit) await new Promise((r) => setTimeout(r, 20));
            assert(held);
            await close();
            gate.resolve();
            await page.waitForTimeout(200);
            await open();
            await button('Check saved result').click();
          } else if (['lost', 'absent', 'stop', 'lostStop', 'unknownStop'].includes(mode)) {
            await dialog.getByRole('alert').waitFor();
            await button('Check saved result').waitFor();
            if (mode === 'lost') {
              await page.reload();
              await open();
              await button('Check saved result').waitFor();
              const before = calls.length;
              await page.waitForTimeout(100);
              assert.equal(calls.length, before);
              await button('Check saved result').click();
            } else if (mode === 'absent') {
              await button('Check saved result').click();
              await dialog.getByText('No confirmed result is available.', { exact: false }).waitFor();
              assert.equal(await dialog.getByRole('alert').count(), 0);
              assert.equal(await button('Prepare another copy').count(), 0);
              await button('Retry saved copy').click();
            } else {
              await button('Stop saved copy').click();
              if (mode !== 'stop') {
                await dialog.getByRole('alert').waitFor();
                await button('Check saved result').waitFor();
                assert.equal(await button('Retry saved copy').count(), 0);
                assert.equal(await button('Prepare another copy').count(), 0);
                await page.reload();
                await open();
                await button('Check saved result').click();
              }
              if (mode === 'unknownStop') {
                await dialog.getByText('No confirmed result is available.', { exact: false }).waitFor();
                assert.equal(await dialog.getByRole('alert').count(), 0);
                assert.deepEqual(await snapshot(), { queue: 1, phases: ['cancellation_pending'] });
                assert.equal(await button('Retry saved copy').count(), 0);
                assert.equal(await button('Prepare another copy').count(), 0);
              } else {
                await dialog
                  .getByText('This request was cancelled and cannot create a new trip.', { exact: false })
                  .waitFor();
                assert.deepEqual(await snapshot(), { queue: 0, phases: ['cancelled'] });
              }
              assert.equal(await page.evaluate(() => window.__planningCopyProbe.state.published), 0);
            }
          } else if (mode === 'list') {
            await dialog.getByRole('alert').waitFor();
            await button('Refresh copied trip').waitFor();
            assert.equal(await page.evaluate(() => window.__planningCopyProbe.state.published), 0);
            await page.evaluate(() => (window.__planningCopyProbe.state.rejectList = false));
            await button('Refresh copied trip').click();
          }
          if (!['stop', 'lostStop', 'unknownStop'].includes(mode)) {
            await page.getByRole('status').filter({ hasText: 'Copied trip confirmed' }).waitFor();
            assert.equal(await page.evaluate(() => window.__planningCopyProbe.state.published), 1);
            assert.deepEqual(await snapshot(), { queue: 0, phases: ['committed'] });
          }
          const saves = calls.filter((c) => c.name === 'copy_family_trip_with_planning_v1');
          assert.equal(saves.length, mode === 'absent' ? 2 : 1);
          if (mode === 'absent') assert.deepEqual(saves[0].body, saves[1].body);
          assert.equal(calls.filter((c) => c.name === 'get_family_trip_planning_copy_write_context_v1').length, 1);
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
        whole_App: false,
        production_release_artifact: false,
        competing_tabs: false,
        results,
      },
      null,
      2
    ) + '\n'
  );
} finally {
  await browser.close();
}
