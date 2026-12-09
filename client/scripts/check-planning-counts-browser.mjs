import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
// Actual renderer, IndexedDB and Web Locks. HTTP responses and cached Auth are
// controlled fixtures; this does not qualify the compiled whole App or real tabs.
const out = resolve(process.argv[2]);
await mkdir(out, { recursive: true, mode: 0o700 });
const records = JSON.parse(
  await readFile(new URL('../../family-backend/tests/expensePlanningCommandSqlFixture.json', import.meta.url), 'utf8')
).records;
const command = records.command,
  browser = await chromium.launch({ channel: 'chrome', headless: true }),
  results = [];
const deferred = () => {
  let resolve;
  const promise = new Promise((r) => (resolve = r));
  return { promise, resolve };
};
try {
  for (const [device, viewport] of [
    ['desktop', { width: 1440, height: 1000 }],
    ['phone', { width: 390, height: 844 }],
  ])
    for (const mode of [
      'happy',
      'clear',
      'lost',
      'absent',
      'stop',
      'lostStop',
      'unknownStop',
      'refresh',
      'close',
      'offline',
      'readonly',
      'invalid',
      'stale',
      'keyboard',
    ]) {
      const context = await browser.newContext({ viewport, serviceWorkers: 'block' }),
        page = await context.newPage(),
        calls = [],
        errors = [],
        external = [],
        gate = deferred();
      page.setDefaultTimeout(15000);
      page.on('pageerror', (e) => errors.push(e.message));
      let currentDesired = structuredClone(
          mode === 'clear' ? command.context.desired : command.context.planning.desired
        ),
        revision = mode === 'clear' ? '1' : '0',
        last = null,
        ack = null,
        committed = false,
        cancelled = false,
        held = false,
        rejectRead = mode === 'refresh';
      const snapshot = () => page.evaluate(() => window.__planningCountsProbe.snapshot());
      await page.route('**/*', async (route) => {
        const request = route.request(),
          url = new URL(request.url());
        if (url.origin === 'http://127.0.0.1:5796') return route.continue();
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
        if (
          name === 'get_family_expense_planning_context_v1' ||
          name === 'get_family_expense_planning_write_context_v1'
        ) {
          const read = name === 'get_family_expense_planning_context_v1';
          if (read && rejectRead && calls.filter((c) => c.name === name).length > 1) return route.abort('failed');
          const c = structuredClone(command.context);
          c.desired = structuredClone(body.p_desired);
          c.planning.desired = structuredClone(currentDesired);
          c.planning.planning_revision = revision;
          if (mode === 'readonly') c.money.authority.direct = false;
          if (mode === 'stale' && !read)
            c.observation.expense_collection_revision = (
              BigInt(c.observation.expense_collection_revision) + 1n
            ).toString();
          return send(
            read
              ? c
              : {
                  format: 'family.expense-planning-write-context.v1',
                  context: c,
                  admission: { commands: true, native_controls: false },
                }
          );
        }
        if (name === 'save_family_expense_planning_command_v1') {
          last = body.p_command;
          const n = calls.filter((c) => c.name === name).length;
          if (['absent', 'stop', 'lostStop', 'unknownStop'].includes(mode) && n === 1) return route.abort('failed');
          if (mode === 'close') {
            held = true;
            await gate.promise;
          }
          const changed =
            last.context.desired.person_count !== currentDesired.person_count ||
            last.context.desired.day_count !== currentDesired.day_count;
          currentDesired = structuredClone(last.context.desired);
          revision = (BigInt(revision) + (changed ? 1n : 0n)).toString();
          committed = true;
          ack = {
            ...structuredClone(records.ack),
            operation_id: last.operation_id,
            changed,
            state_before: structuredClone(last.context.planning),
            state_after: {
              format: 'family.expense-planning-state.v1',
              expense_id: last.expense_id,
              planning_revision: revision,
              desired: structuredClone(currentDesired),
            },
            trip_revision_after: last.context.money.observation.trip_revision + (changed ? 1 : 0),
          };
          if (mode === 'lost' && n === 1) return route.abort('failed');
          return send(ack);
        }
        if (name === 'get_family_expense_planning_outcome_v1') {
          if (last) assert.deepEqual(body.p_command, last);
          else last = body.p_command;
          if (body.p_cancel && !committed) {
            if (mode === 'unknownStop') return route.abort('failed');
            cancelled = true;
            if (mode === 'lostStop') return route.abort('failed');
          }
          return send({
            format: 'family.expense-planning-outcome.v1',
            operation_id: last.operation_id,
            expense_id: last.expense_id,
            current_scope: last.scope,
            status: committed ? 'committed' : cancelled ? 'cancelled' : 'unknown',
            acknowledgement: committed ? ack : null,
          });
        }
        throw Error('Unexpected local RPC ' + name);
      });
      try {
        await page.goto('http://127.0.0.1:5796/tests/browser/planning-counts.html');
        await page.getByRole('button', { name: 'Open planning', exact: true }).waitFor();
        if (mode === 'offline') await page.evaluate(() => window.__planningCountsProbe.prepare());
        const open = () => page.getByRole('button', { name: 'Open planning', exact: true }).click();
        await open();
        const panel = page.getByRole('region', { name: 'Planning counts', exact: true }),
          button = (name) => panel.getByRole('button', { name, exact: true });
        await panel.waitFor();
        if (mode === 'offline') {
          await button('Withdraw unsubmitted change').waitFor();
          await page.evaluate(() => window.__planningCountsProbe.offline(true));
          assert(await button('Save counts').isDisabled());
          await button('Withdraw unsubmitted change').click();
          await panel.getByText('Change stopped. Its history is preserved.').waitFor();
          assert.deepEqual(await snapshot(), { queue: 0, phases: ['withdrawn'] });
          assert.deepEqual(
            calls.map((c) => c.name),
            ['get_family_expense_planning_write_context_v1']
          );
        } else {
          await button('Load current counts').click();
          await panel.getByRole('textbox', { name: 'Persons', exact: true }).waitFor();
          if (mode === 'readonly') {
            await panel.getByText('Direct changes are unavailable for this account.').waitFor();
            assert(await panel.getByRole('textbox', { name: 'Persons', exact: true }).isDisabled());
            assert.equal(await button('Save counts').count(), 0);
            assert.equal(calls.length, 1);
          } else {
            const persons = panel.getByRole('textbox', { name: 'Persons', exact: true }),
              days = panel.getByRole('textbox', { name: 'Days', exact: true });
            await persons.fill(mode === 'invalid' ? '0' : mode === 'clear' ? '' : '2');
            await days.fill(mode === 'clear' ? '' : '3');
            if (mode === 'happy') {
              await panel.getByText('45035996273704.97 USD', { exact: true }).waitFor();
              assert(await panel.getByText('30023997515803.31 USD', { exact: true }).count());
              assert(await panel.getByText('15011998757901.66 USD', { exact: true }).count());
              const box = await panel.boundingBox();
              assert(box.x >= 0 && box.x + box.width <= viewport.width + 1);
              assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
              await page.screenshot({ path: resolve(out, device + '-draft.png'), fullPage: true });
            }
            if (mode === 'keyboard') await days.press('Enter');
            else await button('Save counts').click();
            if (mode === 'invalid' || mode === 'stale') {
              await panel.getByRole('alert').waitFor();
              assert.deepEqual(await snapshot(), { queue: 0, phases: [] });
              assert.equal(calls.filter((c) => c.name === 'save_family_expense_planning_command_v1').length, 0);
            } else {
              if (mode === 'close') {
                const limit = Date.now() + 10000;
                while (!held && Date.now() < limit) await new Promise((r) => setTimeout(r, 20));
                assert(held);
                await page.getByRole('button', { name: 'Close planning', exact: true }).click();
                gate.resolve();
                await page.waitForTimeout(200);
                await open();
                await button('Check saved result').click();
              } else if (['lost', 'absent', 'stop', 'lostStop', 'unknownStop'].includes(mode)) {
                await panel.getByRole('alert').waitFor();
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
                  await panel.getByText('No confirmed result is available. The saved change is unchanged.').waitFor();
                  assert.equal(await panel.getByRole('alert').count(), 0);
                  await button('Retry saved change').click();
                } else {
                  await button('Stop saved change').click();
                  if (mode !== 'stop') {
                    await panel.getByRole('alert').waitFor();
                    assert.equal(await button('Retry saved change').count(), 0);
                    await page.reload();
                    await open();
                    await button('Check saved result').click();
                  }
                  if (mode === 'unknownStop') {
                    await panel.getByText('No confirmed result is available. The saved change is unchanged.').waitFor();
                    assert.deepEqual(await snapshot(), { queue: 1, phases: ['cancellation_pending'] });
                    assert.equal(await button('Retry saved change').count(), 0);
                    assert.equal(await button('New planning change').count(), 0);
                  } else {
                    await panel.getByText('Change stopped. Its history is preserved.').waitFor();
                    assert.deepEqual(await snapshot(), { queue: 0, phases: ['cancelled'] });
                  }
                }
              } else if (mode === 'refresh') {
                await panel.getByRole('alert').waitFor();
                assert.deepEqual(await snapshot(), { queue: 0, phases: ['committed'] });
                rejectRead = false;
                await button('Refresh current counts').click();
              }
              if (!['stop', 'lostStop', 'unknownStop'].includes(mode)) {
                await button('New planning change').waitFor();
                await page.waitForFunction(() => !document.querySelector('[role=alert]'));
                assert.deepEqual(await snapshot(), { queue: 0, phases: ['committed'] });
                assert.equal(await persons.inputValue(), mode === 'clear' ? '' : '2');
                assert.equal(await days.inputValue(), mode === 'clear' ? '' : '3');
                assert(await persons.isDisabled());
              }
              const saves = calls.filter((c) => c.name === 'save_family_expense_planning_command_v1');
              assert.equal(saves.length, mode === 'absent' ? 2 : 1);
              if (mode === 'absent') assert.deepEqual(saves[0].body, saves[1].body);
              assert.equal(calls.filter((c) => c.name === 'get_family_expense_planning_write_context_v1').length, 1);
            }
          }
        }
        assert.deepEqual(errors, []);
        assert.deepEqual(external, []);
        results.push({ device, mode, passed: true, requests: calls.map((c) => c.name) });
        console.log(JSON.stringify({ device, mode, passed: true }));
      } catch (error) {
        await page.screenshot({ path: resolve(out, device + '-' + mode + '-failure.png'), fullPage: true });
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
        competing_tabs: false,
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
