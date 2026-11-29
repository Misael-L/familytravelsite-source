import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { openMapProbe, serveMapFixture } from './map-browser-fixture.mjs';

assert.ok(process.argv[2] && process.argv[3], 'Provide a fresh output and local qualified build root');
const output = resolve(process.argv[2]),
  build = resolve(process.argv[3]);
const metadata = JSON.parse(await readFile(resolve(build, 'context.json'), 'utf8'));
assert.equal(metadata.representative_family_fixture, true);
assert.equal(metadata.production_release_build, false);
assert.equal(metadata.external_runtime_services_invoked, false);
assert.equal(metadata.profile, 'isolated-task-planner-packing-v1');
await mkdir(output, { mode: 0o700 });
const headers = await readFile(resolve(build, 'dist/_headers'), 'utf8');
const policy = headers.match(/^  Content-Security-Policy: (.+)$/m)?.[1];
assert.ok(policy && !policy.includes("'unsafe-eval'"));
const local = await serveMapFixture({
  output: build,
  policy,
  html: await readFile(resolve(build, 'dist/index.html'), 'utf8'),
});
let browser;
try {
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  const { page, context, errors, external, violations } = await openMapProbe(browser, local.origin, false, {
    serviceWorkers: 'block',
  });
  try {
    await page.getByRole('button', { name: 'Sign In', exact: true }).first().waitFor({ state: 'visible' });
    await page.waitForLoadState('networkidle');
    // Retain exact fixture-origin verification without publishing an endpoint.
    const blockedOriginSha256 = [...new Set(external.map((url) => new URL(url).origin))].map((origin) =>
      createHash('sha256').update(origin).digest('hex')
    );
    const result = {
      scope: 'cold sign-in rendering from the compiled fixture build; not authentication, hosted or native acceptance',
      source_commit: metadata.source_commit,
      service_workers_blocked: true,
      page_errors: errors,
      csp_violations: violations,
      blocked_external_origin_sha256: blockedOriginSha256,
      sign_in_visible: await page.getByRole('button', { name: 'Sign In', exact: true }).first().isVisible(),
    };
    await writeFile(resolve(output, 'bootstrap-results.json'), JSON.stringify(result, null, 2));
    assert.deepEqual(errors, []);
    assert.deepEqual(violations, []);
    assert.deepEqual(blockedOriginSha256, ['0b2c84084990656dbdcc2bb2254f68421b75a4d3f6369b2e192ed56692c4b1e6']);
    assert.equal(result.sign_in_visible, true);
    console.log(JSON.stringify(result));
  } finally {
    await context.close();
  }
} finally {
  await browser?.close();
  await local.close();
}
