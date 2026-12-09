import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
// Real renderer/IndexedDB/Web Locks; modeled HTTP and cached synthetic Auth.
// This does not qualify a compiled whole App, hosted services or competing tabs.
const out = resolve(process.argv[2]);
await mkdir(out, { recursive: true, mode: 0o700 });
const r = JSON.parse(
  await readFile(
    new URL('../../family-backend/tests/expensePlanningGovernanceSqlFixture.json', import.meta.url),
    'utf8'
  )
).records;
const browser = await chromium.launch({ channel: 'chrome', headless: true }),
  results = [];
const cases = [
  'submit',
  'withdraw',
  'approve',
  'reject',
  'superseded',
  'lost',
  'unknown',
  'stop',
  'unknownStop',
  'refresh',
  'invalid',
  'stale',
  'close',
  'offline',
  'keyboard',
  'es',
  'ar',
];
try {
  for (const [device, viewport] of [
    ['desktop', { width: 1440, height: 1000 }],
    ['phone', { width: 390, height: 844 }],
  ])
    for (const mode of cases) {
      const context = await browser.newContext({ viewport, serviceWorkers: 'block' }),
        page = await context.newPage(),
        calls = [],
        errors = [],
        external = [];
      page.setDefaultTimeout(15000);
      page.on('pageerror', (e) => errors.push(e.message));
      const reviewer = ['approve', 'reject', 'superseded'].includes(mode),
        scope = reviewer ? r.review_proposal.scope : r.proposal_context.scope,
        business = structuredClone(r.proposal_context.business),
        operations = new Map();
      let proposal = { ...structuredClone(r.review_proposal), scope: structuredClone(scope) },
        seeded = reviewer,
        readFails = mode === 'refresh',
        held = false,
        release;
      const gate = new Promise((r) => (release = r)),
        snapshot = () => page.evaluate(() => window.__planningGovernanceProbe.snapshot());
      await page.route('**/*', async (route) => {
        const req = route.request(),
          url = new URL(req.url());
        if (url.origin === 'http://127.0.0.1:5797') return route.continue();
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
        if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
        const name = url.pathname.split('/').pop(),
          a = req.postDataJSON();
        calls.push({ name, body: a });
        const send = (v) => route.fulfill({ status: 200, headers, body: JSON.stringify(v) });
        if (name === 'get_family_planning_proposal_context_v1') {
          const b = structuredClone(business);
          b.desired = a.p_desired;
          if (mode === 'stale' && calls.filter((c) => c.name === name).length > 1)
            b.observation.receipts_sha256 = 'f'.repeat(64);
          return send({
            format: 'family.expense-planning-proposal-context.v1',
            scope,
            business: b,
            admission: { commands: true, native_controls: false },
          });
        }
        if (name === 'get_family_planning_proposals_v1')
          return send({
            format: 'family.expense-planning-proposals.v1',
            scope,
            complete: true,
            pending:
              seeded && proposal.resolution === null
                ? [
                    {
                      proposal_id: proposal.proposal_id,
                      expense_id: business.expense_id,
                      author_person_id: proposal.author_person_id,
                      command_sha256: proposal.command_sha256,
                    },
                  ]
                : [],
          });
        if (name === 'get_family_planning_proposal_v1') {
          if (readFails && operations.size) return route.abort('failed');
          return send({
            ...proposal,
            scope,
            can_review: proposal.resolution === null && proposal.author_person_id !== scope.person_id,
          });
        }
        const c = a.p_command,
          n = calls.filter((x) => x.name === 'save_family_planning_governance_v1').length;
        let outcome = operations.get(c.operation_id);
        if (name === 'save_family_planning_governance_v1') {
          if (['unknown', 'stop', 'unknownStop'].includes(mode) && n === 1) return route.abort('failed');
          if (mode === 'superseded') {
            proposal = {
              ...proposal,
              resolution: 'rejected',
              resolved_by_person_id: 'fc294000-0000-4000-8000-000000000001',
              resolution_note: 'Independent peer decision',
              can_review: false,
            };
            return route.fulfill({
              status: 409,
              headers,
              body: JSON.stringify({ code: 'PT409', message: 'Proposal resolved' }),
            });
          }
          if (!outcome) {
            const decision =
              c.kind === 'propose'
                ? 'proposed'
                : c.kind === 'withdraw'
                  ? 'withdrawn'
                  : c.accept
                    ? 'approved'
                    : 'rejected';
            let result = null;
            if (c.kind === 'propose') {
              seeded = true;
              proposal = {
                ...proposal,
                original_business: structuredClone(c.context.business),
                author_person_id: scope.person_id,
                resolution: null,
                resolution_note: null,
                resolved_by_person_id: null,
                current_planning: structuredClone(business.planning),
              };
            } else {
              if (c.accept) {
                const b = proposal.original_business,
                  changed = JSON.stringify(b.planning.desired) !== JSON.stringify(b.desired);
                result = {
                  format: 'family.expense-planning-governance-effect.v1',
                  operation_id: c.operation_id,
                  trip_id: scope.trip_id,
                  expense_id: business.expense_id,
                  changed,
                  state_before: b.planning,
                  state_after: {
                    ...b.planning,
                    planning_revision: (BigInt(b.planning.planning_revision) + (changed ? 1n : 0n)).toString(),
                    desired: b.desired,
                  },
                  trip_revision_after: b.financial.observation.trip_revision + (changed ? 1 : 0),
                  business_sha256: 'a'.repeat(64),
                  read_current_required: true,
                };
                proposal.current_planning = result.state_after;
              }
              proposal = {
                ...proposal,
                resolution: decision,
                resolution_note: c.kind === 'review' ? c.note : null,
                resolved_by_person_id: scope.person_id,
                can_review: false,
              };
            }
            outcome = {
              status: c.kind === 'propose' ? 'proposed' : 'committed',
              acknowledgement: {
                format: 'family.expense-planning-governance-ack.v1',
                operation_id: c.operation_id,
                trip_id: scope.trip_id,
                kind: c.kind,
                expense_id: business.expense_id,
                proposal_id: proposal.proposal_id,
                decision,
                result,
                read_current_required: true,
              },
            };
            operations.set(c.operation_id, outcome);
          }
          if (mode === 'close') {
            held = true;
            await gate;
          }
          if (mode === 'lost' && n === 1) return route.abort('failed');
          return send(outcome.acknowledgement);
        }
        if (name === 'get_family_planning_governance_outcome_v1') {
          if (!outcome && a.p_cancel) {
            if (mode === 'unknownStop') return route.abort('failed');
            outcome = { status: 'cancelled', acknowledgement: null };
            operations.set(c.operation_id, outcome);
          }
          outcome ??= {
            status: c.kind !== 'propose' && proposal.resolution !== null ? 'superseded' : 'unknown',
            acknowledgement: null,
          };
          return send({
            format: 'family.expense-planning-governance-outcome.v1',
            current_scope: scope,
            operation_id: c.operation_id,
            kind: c.kind,
            ...outcome,
          });
        }
        throw Error('Unexpected RPC ' + name);
      });
      try {
        await page.goto(
          'http://127.0.0.1:5797/tests/browser/planning-governance.html' + (reviewer ? '?role=reviewer' : '')
        );
        await page.getByRole('button', { name: 'Open planning', exact: true }).waitFor();
        if (mode === 'offline') await page.evaluate(() => window.__planningGovernanceProbe.prepare());
        const open = () => page.getByRole('button', { name: 'Open planning', exact: true }).click();
        await open();
        const panel = page.getByRole('region', { name: 'Planning proposals', exact: true }),
          button = (name) => panel.getByRole('button', { name, exact: true });
        await panel.waitFor();
        if (mode !== 'offline') assert.equal(calls.length, 0);
        if (mode === 'offline') {
          await button('Withdraw unsent request').waitFor();
          await page.evaluate(() => window.__planningGovernanceProbe.offline(true));
          assert(await button('Send saved request').isDisabled());
          await button('Withdraw unsent request').click();
          await panel.getByText('Change stopped. Its history is preserved.', { exact: true }).waitFor();
          assert.deepEqual(await snapshot(), { queue: 0, phases: ['withdrawn'] });
        } else if (reviewer) {
          await button('Load pending proposals').click();
          await button('Open proposal').click();
          await panel.getByRole('textbox', { name: 'Review note (optional)', exact: true }).fill('Browser review');
          await button(mode === 'reject' ? 'Reject proposal' : 'Approve counts').click();
          if (mode === 'superseded') {
            await panel.getByRole('alert').waitFor();
            await button('Check saved result').click();
            await panel
              .getByText('Another request resolved the proposal. This request did not apply.', { exact: true })
              .waitFor();
            assert.deepEqual(await snapshot(), { queue: 0, phases: ['superseded'] });
          } else {
            await panel.getByText(mode === 'reject' ? 'Rejected' : 'Approved', { exact: true }).waitFor();
            assert.deepEqual(await snapshot(), { queue: 0, phases: ['committed'] });
          }
        } else {
          await button('Load proposal form').click();
          const persons = panel.getByRole('textbox', { name: 'Persons', exact: true }),
            days = panel.getByRole('textbox', { name: 'Days', exact: true });
          await persons.fill(mode === 'invalid' ? '0' : '2');
          await days.fill('3');
          if (mode === 'keyboard') await days.press('Enter');
          else await button('Submit proposal').click();
          if (['invalid', 'stale'].includes(mode)) {
            await panel.getByRole('alert').waitFor();
            assert.deepEqual(await snapshot(), { queue: 0, phases: [] });
          } else {
            if (mode === 'close') {
              const limit = Date.now() + 10000;
              while (!held && Date.now() < limit) await new Promise((r) => setTimeout(r, 20));
              assert(held);
              await page.getByRole('button', { name: 'Close planning', exact: true }).click();
              release();
              await page.waitForTimeout(100);
              await open();
              await button('Check saved result').click();
            } else if (['lost', 'unknown', 'stop', 'unknownStop'].includes(mode)) {
              await panel.getByRole('alert').waitFor();
              if (mode === 'lost') {
                await page.reload();
                await open();
                await button('Check saved result').waitFor();
                const before = calls.length;
                await page.waitForTimeout(100);
                assert.equal(calls.length, before);
                await button('Check saved result').click();
              } else if (mode === 'unknown') {
                await button('Check saved result').click();
                await panel
                  .getByText('No confirmed result is available. The saved change is unchanged.', { exact: true })
                  .waitFor();
                await button('Retry saved change').click();
              } else {
                await button('Stop saved change').click();
                if (mode === 'unknownStop') {
                  await panel.getByRole('alert').waitFor();
                  await button('Check saved result').click();
                  await panel
                    .getByText('No confirmed result is available. The saved change is unchanged.', { exact: true })
                    .waitFor();
                  assert.deepEqual(await snapshot(), { queue: 1, phases: ['cancellation_pending'] });
                  assert.equal(await button('Retry saved change').count(), 0);
                } else {
                  await panel.getByText('Change stopped. Its history is preserved.', { exact: true }).waitFor();
                  assert.deepEqual(await snapshot(), { queue: 0, phases: ['cancelled'] });
                }
              }
            } else if (mode === 'refresh') {
              await panel.getByRole('alert').waitFor();
              assert.deepEqual(await snapshot(), { queue: 0, phases: ['proposed'] });
              readFails = false;
              await button('Refresh proposal status').click();
            }
            if (!['stop', 'unknownStop'].includes(mode)) {
              await panel.getByText('Awaiting review', { exact: true }).waitFor();
              assert.deepEqual(await snapshot(), { queue: 0, phases: ['proposed'] });
              if (mode === 'withdraw') {
                await button('Withdraw proposal').click();
                await panel.getByText('Withdrawn', { exact: true }).waitFor();
                assert.deepEqual((await snapshot()).phases, ['proposed', 'committed']);
              }
            }
          }
        }
        const box = await panel.boundingBox();
        assert(box.x >= 0 && box.x + box.width <= viewport.width + 1);
        assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        if (['submit', 'approve', 'superseded'].includes(mode))
          await page.screenshot({ path: resolve(out, device + '-' + mode + '.png'), fullPage: true });
        if (mode === 'es' || mode === 'ar') {
          await page.evaluate((language) => window.__planningGovernanceProbe.language(language), mode);
          const localized = page.getByRole('region', {
            name: mode === 'es' ? 'Propuestas de planificación' : 'مقترحات التخطيط',
            exact: true,
          });
          await localized.waitFor();
          assert.equal(await page.locator('html').getAttribute('dir'), mode === 'ar' ? 'rtl' : 'ltr');
          const localizedBox = await localized.boundingBox();
          assert(localizedBox.x >= 0 && localizedBox.x + localizedBox.width <= viewport.width + 1);
          assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
          await page.screenshot({ path: resolve(out, device + '-' + mode + '.png'), fullPage: true });
        }
        assert.deepEqual(errors, []);
        assert.deepEqual(external, []);
        const saves = calls.filter((c) => c.name === 'save_family_planning_governance_v1');
        if (mode === 'unknown') {
          assert.equal(saves.length, 2);
          assert.deepEqual(saves[0].body, saves[1].body);
        }
        results.push({ device, mode, passed: true, requests: calls.map((c) => c.name) });
        console.log(JSON.stringify({ device, mode, passed: true }));
      } catch (error) {
        await page.screenshot({ path: resolve(out, device + '-' + mode + '-failure.png'), fullPage: true });
        await writeFile(
          resolve(out, device + '-' + mode + '-failure.json'),
          JSON.stringify(
            { error: String(error), calls, errors, external, body: await page.locator('body').innerText() },
            null,
            2
          )
        );
        throw error;
      } finally {
        release();
        await context.close();
      }
    }
  await writeFile(
    resolve(out, 'browser-results.json'),
    JSON.stringify(
      {
        complete: true,
        cases: results.length,
        results,
        real_renderer_IndexedDB_WebLocks: true,
        modeled_HTTP_and_synthetic_cached_Auth: true,
        whole_App: false,
        competing_tabs: false,
        hosted_changes: false,
      },
      null,
      2
    ) + '\n'
  );
} finally {
  await browser.close();
}
