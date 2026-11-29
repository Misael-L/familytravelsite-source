import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { buildMapFixture, openMapProbe, serveMapFixture } from './map-browser-fixture.mjs';
import { dem } from './terrain-browser-data.mjs';

assert.ok(process.argv[2] && process.argv[3], 'Provide a fresh output and qualified distribution for its CSP');
const output = resolve(process.argv[2]);
const { modules, policy } = await buildMapFixture({
  output,
  qualifiedDist: process.argv[3],
  entry: 'client/tests/fixtures/terrainBrowserEntry.ts',
  fileName: 'assets/terrain-fixture.js',
});
assert.ok(modules.some((name) => name.endsWith('/terrain/useTerrainMap.ts')));
assert.ok(modules.some((name) => name.endsWith('/terrain/terrainLayers.ts')));
assert.ok(!modules.some((name) => name.includes('/mapbox-gl/')));
const notice = await readFile(new URL('../../NOTICE.md', import.meta.url), 'utf8');
const local = await serveMapFixture({
  output,
  policy,
  fileName: 'assets/terrain-fixture.js',
  respond(name, response) {
    if (name !== '/legal/DATA-NOTICE.md') return false;
    response.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    response.end(notice);
    return true;
  },
});
const syntheticStyle = JSON.stringify({
  version: 8,
  sources: {},
  layers: [{ id: 'background', type: 'background', paint: { 'background-color': 'aliceblue' } }],
});
const results = [];
let browser;
try {
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  for (const phone of [false, true]) {
    const fulfilled = [];
    const { page, context, errors, external, violations } = await openMapProbe(browser, local.origin, phone, {
      respondExternal(url) {
        if (url === 'https://tiles.openfreemap.org/styles/liberty') {
          fulfilled.push({ kind: 'style', url });
          return { status: 200, contentType: 'application/json', body: syntheticStyle };
        }
        const elevation = /^https:\/\/elevation-tiles-prod\.s3\.amazonaws\.com\/terrarium\/\d+\/\d+\/\d+\.png$/.test(
          url
        );
        const raster = /^https:\/\/[abc]\.tile\.opentopomap\.org\/\d+\/\d+\/\d+\.png$/.test(url);
        if (!elevation && !raster) return null;
        fulfilled.push({ kind: elevation ? 'elevation' : 'raster', url });
        return { status: 200, contentType: 'image/png', body: dem };
      },
    });
    try {
      const state = async () => JSON.parse(await page.getByTestId('terrain-state').textContent());
      const loaded = (baseLayer = 'default', afterGeneration = 0) =>
        page.waitForFunction(
          ({ baseLayer, afterGeneration }) => {
            const state = JSON.parse(document.querySelector('[data-testid=terrain-state]')?.textContent || '{}');
            return (
              state.ready &&
              state.elevation > 1200 &&
              state.baseLayer === baseLayer &&
              state.styleGeneration > afterGeneration
            );
          },
          { baseLayer, afterGeneration }
        );
      await loaded();
      const initial = await state();
      assert.equal(initial.canvasCount, 1);
      assert.equal(initial.source.encoding, 'terrarium');
      assert.equal(initial.source.tileSize, 256);
      assert.equal(initial.source.maxzoom, 15);
      assert.match(initial.source.attribution, /\/legal\/DATA-NOTICE.md/);
      assert.ok(Math.abs(initial.elevation - 1234 * 1.5) < 3);
      const credit = page.locator('.maplibregl-ctrl-attrib a', { hasText: 'Mapzen Terrain Tiles' });
      const attribution = page.locator('.maplibregl-ctrl-attrib');
      if ((await attribution.getAttribute('open')) === null)
        await page.locator('.maplibregl-ctrl-attrib-button').click();
      await credit.waitFor({ state: 'visible' });
      assert.equal(await credit.getAttribute('href'), '/legal/DATA-NOTICE.md');
      const credits = await context.request.get(local.origin + '/legal/DATA-NOTICE.md');
      assert.equal(credits.status(), 200);
      assert.equal(await credits.text(), notice);
      await page.getByRole('button', { name: 'Change relief', exact: true }).click();
      await page.waitForFunction(() => {
        const state = JSON.parse(document.querySelector('[data-testid=terrain-state]').textContent);
        return state.ready && state.terrain.exaggeration === 2.5 && state.elevation > 3000;
      });
      await page.getByRole('button', { name: 'Topographic tour', exact: true }).click();
      await loaded('topo', initial.styleGeneration);
      const topo = await state();
      assert.equal(topo.baseLayer, 'topo');
      assert.equal(topo.terrain.exaggeration, 2.5);
      assert.equal(topo.canvasCount, 1);
      assert.ok(topo.styleGeneration > initial.styleGeneration);
      for (const id of ['tour-terrain-hillshade', 'tour-terrain-casing', 'tour-terrain-line']) {
        assert.equal(topo.layers.filter((layer) => layer === id).length, 1);
      }
      assert.equal(await credit.count(), 1);
      await page.screenshot({ path: resolve(output, `${phone ? 'phone' : 'desktop'}-tour-terrain.png`) });
      await page.getByRole('button', { name: 'Vector tour', exact: true }).click();
      await loaded('default', topo.styleGeneration);
      assert.equal((await state()).baseLayer, 'default');
      const workers = page.workers();
      assert.ok(workers.length > 0);
      const closed = Promise.all(workers.map((worker) => worker.waitForEvent('close', { timeout: 5000 })));
      await page.getByRole('button', { name: 'Remove tour map', exact: true }).click();
      await closed;
      assert.equal(await page.locator('canvas').count(), 0);
      assert.equal(page.workers().length, 0);
      await page.getByRole('button', { name: 'Create tour map', exact: true }).click();
      await loaded();
      assert.equal((await state()).terrain.exaggeration, 1.5);
      assert.ok(fulfilled.some(({ kind }) => kind === 'elevation'));
      assert.ok(fulfilled.some(({ kind }) => kind === 'raster'));
      assert.deepEqual(external, []);
      assert.deepEqual(errors, []);
      assert.deepEqual(violations, []);
      results.push({
        viewport: phone ? 'phone' : 'desktop',
        passed: true,
        checks: [
          'actual-hook-startup',
          'terrarium-source',
          'elevation-credit',
          'exact-notice',
          'relief-change',
          'raster-style-swap',
          'restored-terrain-layers',
          'single-credit',
          'vector-style-swap',
          'worker-teardown',
          'remount',
        ],
        initial,
        topo,
        synthetic_responses: fulfilled.length,
        external_requests: external,
        page_errors: errors,
        csp_violations: violations,
      });
    } catch (error) {
      await writeFile(
        resolve(output, 'failure.json'),
        JSON.stringify(
          {
            error: String(error),
            page_errors: errors,
            csp_violations: violations,
            external,
            fulfilled,
            body: await page.locator('body').innerText(),
          },
          null,
          2
        )
      );
      await page.screenshot({ path: resolve(output, 'failure.png') });
      throw error;
    } finally {
      await context.close();
    }
  }
  await writeFile(
    resolve(output, 'terrain-results.json'),
    JSON.stringify(
      {
        scope:
          'actual production terrain hook; generated provider data and viewport emulation, not hosted or native-device acceptance',
        results,
      },
      null,
      2
    )
  );
  console.log(JSON.stringify(results.map(({ viewport, checks }) => ({ viewport, checks: checks.length }))));
} finally {
  await browser?.close();
  await local.close();
}
