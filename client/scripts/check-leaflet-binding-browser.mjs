// Isolated real-browser prototype qualification. No app/Auth/backend is opened.
import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { readdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { buildMapFixture, openMapProbe, serveMapFixture } from './map-browser-fixture.mjs';

assert.ok(process.argv[2] && process.argv[3], 'Provide a fresh output and qualified distribution for its CSP');
const output = resolve(process.argv[2]);
const { policy, modules } = await buildMapFixture({
  output,
  qualifiedDist: process.argv[3],
  entry: 'client/tests/fixtures/leafletBindingBrowser.tsx',
  fileName: 'assets/binding-fixture.js',
});
assert.ok(modules.some((name) => name.includes('/leaflet/dist/leaflet-src.js')));
assert.deepEqual((await readdir(resolve(output, 'dist'))).sort(), ['assets']);
assert.deepEqual((await readdir(resolve(output, 'dist/assets'))).sort(), ['binding-fixture.js', 'client.css']);
assert.ok(
  !modules.some((name) => /(?:react-leaflet|mapbox-gl|maplibre-gl)/.test(name)),
  'Prototype must have no restricted binding or GL engine'
);
await writeFile(resolve(output, 'modules.json'), JSON.stringify(modules, null, 2));
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jXTYAAAAASUVORK5CYII=',
  'base64'
);
const local = await serveMapFixture({
  output,
  policy,
  fileName: 'assets/binding-fixture.js',
  respond(name, response) {
    if (!name.startsWith('/tiles/')) return false;
    response.writeHead(200, { 'Content-Type': 'image/png' });
    response.end(png);
    return true;
  },
});
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const results = [];
try {
  for (const phone of [false, true]) {
    const { context, page, external, errors, violations } = await openMapProbe(browser, local.origin, phone);
    try {
      await page.waitForSelector('.leaflet-marker-icon', { timeout: 10000 });
    } catch (error) {
      await writeFile(
        resolve(output, 'failure.json'),
        JSON.stringify({ errors, violations, external, html: await page.content() }, null, 2)
      );
      throw error;
    }
    assert.equal(await page.locator('.leaflet-map-pane').count(), 1);
    assert.equal(await page.locator('path.leaflet-interactive').count(), 5);
    assert.equal(await page.getByTestId('position').textContent(), '[0,181]');
    assert.match(await page.locator('.leaflet-control-attribution').textContent(), /Local fixture tiles/);
    await page.getByRole('button', { name: 'Open popup', exact: true }).click();
    await page.waitForSelector('.leaflet-popup');
    await page.getByRole('button', { name: 'Change label', exact: true }).click();
    assert.equal(await page.locator('.leaflet-popup-content').textContent(), '<img src=x onerror=alert(1)>');
    assert.equal(await page.locator('.leaflet-popup-content img').count(), 0);
    assert.equal(await page.locator('.leaflet-tooltip').textContent(), '<img src=x onerror=alert(1)>');
    // Close the popup through Leaflet's real UI, then exercise its real drag path.
    await page.locator('.leaflet-popup-close-button').click();
    const pin = await page.locator('.binding-pin').boundingBox();
    assert.ok(pin);
    const x = pin.x + pin.width / 2,
      y = pin.y + pin.height / 2;
    if (phone) {
      const cdp = await context.newCDPSession(page);
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ x, y }],
      });
      for (let step = 1; step <= 8; step++)
        await cdp.send('Input.dispatchTouchEvent', {
          type: 'touchMove',
          touchPoints: [{ x: x + step * 5, y: y - step * 2 }],
        });
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchEnd',
        touchPoints: [],
      });
      await cdp.detach();
    } else {
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + 40, y - 16, { steps: 8 });
      await page.mouse.up();
    }
    await page.waitForFunction(() => document.querySelector('[data-testid="drags"]').textContent === '1');
    assert.notEqual(await page.getByTestId('position').textContent(), '[0,181]');
    await page.getByRole('button', { name: 'Move marker', exact: true }).click();
    assert.equal(await page.getByTestId('position').textContent(), '[1,182]');
    await page.getByRole('button', { name: 'Pan map', exact: true }).click();
    await page.waitForFunction(() => Number(document.querySelector('[data-testid="moves"]').textContent) > 0);
    await page.getByRole('button', { name: 'Resize map', exact: true }).click();
    const resized = await page.locator('.binding-map').boundingBox();
    assert.ok(resized && resized.width < (phone ? 390 : 1280) * 0.8);
    await page.getByRole('button', { name: 'Toggle layers', exact: true }).click();
    assert.equal(await page.locator('.leaflet-marker-icon,.leaflet-tooltip,path.leaflet-interactive').count(), 0);
    await page.getByRole('button', { name: 'Toggle layers', exact: true }).click();
    assert.equal(await page.locator('.binding-pin').count(), 1);
    await page.getByRole('button', { name: 'Remount map', exact: true }).click();
    assert.equal(await page.locator('.leaflet-map-pane').count(), 1);
    await page.waitForFunction(() => document.querySelector('[data-testid="cluster-progress"]').textContent === '2');
    await page.waitForSelector('.binding-cluster');
    await page.getByRole('button', { name: 'Reveal cluster', exact: true }).click();
    assert.equal(await page.getByTestId('reveals').textContent(), '1');
    assert.equal(await page.locator('.binding-cluster-child').count(), 2);
    // A parent redraw must not collapse temporarily spiderfied marker positions.
    const fan = await page
      .locator('.binding-cluster-child')
      .evaluateAll((nodes) => nodes.map((node) => node.style.transform));
    await page.getByRole('button', { name: 'Change label', exact: true }).click();
    assert.deepEqual(
      await page.locator('.binding-cluster-child').evaluateAll((nodes) => nodes.map((node) => node.style.transform)),
      fan
    );
    await page.getByRole('button', { name: 'Load many pins', exact: true }).click();
    await page.waitForFunction(() => {
      const count = Number(document.querySelector('[data-testid="cluster-progress"]').textContent);
      return count > 0 && count < 1200;
    });
    await page.getByRole('button', { name: 'Toggle map', exact: true }).click();
    assert.equal(await page.locator('.leaflet-pane').count(), 0);
    const stoppedAt = await page.getByTestId('cluster-progress').textContent();
    await page.waitForTimeout(100); // exceed one pending chunk delay after map disposal
    assert.equal(await page.getByTestId('cluster-progress').textContent(), stoppedAt);
    await page.getByRole('button', { name: 'Toggle map', exact: true }).click();
    assert.equal(await page.locator('.leaflet-map-pane').count(), 1);
    await page.waitForFunction(() => document.querySelector('[data-testid="cluster-progress"]').textContent === '1200');
    assert.equal(await page.locator('.binding-cluster').textContent(), '1200');
    assert.deepEqual(errors, []);
    assert.deepEqual(external, []);
    assert.deepEqual(violations, []);
    results.push({
      viewport: phone ? 'phone' : 'desktop',
      real_drag: phone ? 'touch' : 'mouse',
      passed: true,
      page_errors: 0,
      external_requests: 0,
      csp_violations: 0,
      counted_cluster_reveal_and_redraw: true,
      pending_chunk_cancellation_and_remount: true,
    });
    await context.close();
  }
} finally {
  await browser.close();
  await local.close();
}
await writeFile(
  resolve(output, 'browser-results.json'),
  JSON.stringify({ qualification_only: true, application_integration: false, results }, null, 2) + '\n'
);
console.log(JSON.stringify(results));
