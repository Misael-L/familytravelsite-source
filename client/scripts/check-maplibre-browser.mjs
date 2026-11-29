import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { labelFeatures } from '../tests/fixtures/basemapLabelsScene.ts';
import { buildingFeature } from '../tests/fixtures/maplibreBuildingsScene.ts';
import { buildMapFixture, openMapProbe, serveMapFixture } from './map-browser-fixture.mjs';
import { dem, probeDem } from './terrain-browser-data.mjs';

assert.ok(process.argv[2] && process.argv[3], 'Provide a fresh output and qualified distribution for its CSP');
const output = resolve(process.argv[2]);
const { modules, policy, moduleMap } = await buildMapFixture({
  output,
  qualifiedDist: process.argv[3],
  entry: 'client/tests/fixtures/maplibreBrowser.ts',
  fileName: 'assets/gl-fixture.js',
});
assert.ok(modules.some((name) => name.endsWith('/Map/engines/maplibre.ts')));
assert.ok(modules.some((name) => name.includes('/maplibre-gl-worker.mjs')));
assert.ok(
  moduleMap.some(
    (chunk) =>
      chunk.file.includes('maplibre-gl-worker') &&
      chunk.modules.some((name) => name.endsWith('/maplibre-gl-worker.mjs'))
  ),
  'Capture the generated worker graph, not only its URL import'
);
assert.ok(!modules.some((name) => /(?:\/mapbox-gl\/|react-leaflet)/.test(name)));
// Fixture generation uses the already pinned MapLibre dependencies, never provider data.
const { GeoJSONVT } = await import('@maplibre/geojson-vt');
const { fromGeojsonVt } = await import('@maplibre/vt-pbf');
const buildingIndex = new GeoJSONVT(buildingFeature, { maxZoom: 16 });
const labelsIndex = new GeoJSONVT(labelFeatures, { maxZoom: 16 });
const font = await readFile(new URL('../public/fonts/Poppins-Regular.ttf', import.meta.url));
const local = await serveMapFixture({
  output,
  policy,
  fileName: 'assets/gl-fixture.js',
  respond(name, response) {
    const terrainTile = /^\/(probe|ridge)-dem\/(\d+)\/(\d+)\/(\d+)\.png$/.exec(name);
    if (terrainTile) {
      response.writeHead(200, { 'Content-Type': 'image/png' });
      response.end(
        probeDem(Number(terrainTile[2]), Number(terrainTile[3]), Number(terrainTile[4]), terrainTile[1] === 'ridge')
      );
      return true;
    }
    const labelTile = /^\/labels\/(\d+)\/(\d+)\/(\d+)\.pbf$/.exec(name);
    if (labelTile) {
      const data = labelsIndex.getTile(...labelTile.slice(1).map(Number));
      response.writeHead(200, { 'Content-Type': 'application/x-protobuf' });
      response.end(data ? fromGeojsonVt({ place: data }) : new Uint8Array());
      return true;
    }
    const tile = /^\/buildings\/(\d+)\/(\d+)\/(\d+)\.pbf$/.exec(name);
    if (tile) {
      const data = buildingIndex.getTile(...tile.slice(1).map(Number));
      response.writeHead(200, { 'Content-Type': 'application/x-protobuf' });
      response.end(data ? fromGeojsonVt({ building: data }) : new Uint8Array());
      return true;
    }
    const body = name === '/fixture-font.ttf' ? font : name.startsWith('/dem/') ? dem : null;
    if (!body) return false;
    response.writeHead(200, { 'Content-Type': name.endsWith('.ttf') ? 'font/ttf' : 'image/png' });
    response.end(body);
    return true;
  },
});
let browser;
const results = [];
async function removeAndCheckWorkers(page) {
  const workers = page.workers();
  assert.ok(workers.length > 0, 'Real tile workers must have started');
  const closed = Promise.all(workers.map((worker) => worker.waitForEvent('close', { timeout: 5000 })));
  await page.getByRole('button', { name: 'Remove map', exact: true }).click();
  await closed;
  assert.equal(page.workers().length, 0);
  return workers.length;
}
try {
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  for (const phone of [false, true]) {
    const elevationFixtures = [];
    const { page, context, errors, external, violations } = await openMapProbe(browser, local.origin, phone, {
      respondExternal(url) {
        if (!/^https:\/\/elevation-tiles-prod\.s3\.amazonaws\.com\/terrarium\/\d+\/\d+\/\d+\.png$/.test(url))
          return null;
        elevationFixtures.push(url);
        return { status: 200, contentType: 'image/png', body: dem };
      },
    });
    const pinChecks = {};
    const snapshot = async () => JSON.parse(await page.getByTestId('gl-state').textContent());
    const wait = async (condition, argument) => {
      await page.waitForFunction(condition, argument, { timeout: 20000 });
      return snapshot();
    };
    try {
      await wait(() => JSON.parse(document.querySelector('[data-testid=gl-state]').textContent).ready);
      let state = await snapshot();
      assert.equal(state.webgl2, true);
      assert.equal(state.antialias, false);
      await page.getByRole('button', { name: 'Antialias on', exact: true }).click();
      state = await wait(() => {
        const s = JSON.parse(document.querySelector('[data-testid=gl-state]').textContent);
        return s.ready && s.antialias === true;
      });
      await page.getByRole('button', { name: 'Antialias off', exact: true }).click();
      state = await wait(() => {
        const s = JSON.parse(document.querySelector('[data-testid=gl-state]').textContent);
        return s.ready && s.antialias === false;
      });
      assert.equal(state.canvasCount, 1);
      assert.deepEqual(state.labels, ['Paris', 'ירושלים', 'القاهرة'].sort());
      assert.match(await page.locator('.maplibregl-ctrl-attrib').textContent(), /Synthetic qualification data/);
      const attribution = page.locator('.maplibregl-ctrl-attrib');
      const opened = await attribution.getAttribute('open');
      await page.locator('.maplibregl-ctrl-attrib-button').click();
      assert.notEqual(await attribution.getAttribute('open'), opened);
      await page.getByRole('button', { name: 'Open popup', exact: true }).click();
      assert.equal(
        await page.locator('.maplibregl-popup-content').evaluate((el) =>
          [...el.childNodes]
            .filter((n) => n.nodeType === Node.TEXT_NODE)
            .map((n) => n.textContent)
            .join('')
        ),
        '<img src=x onerror=alert(1)>'
      );
      assert.equal(await page.locator('.maplibregl-popup-content img').count(), 0);
      await page.locator('.maplibregl-popup-close-button').click();
      const pin = await page.locator('.gl-pin').boundingBox();
      assert.ok(pin);
      const x = pin.x + pin.width / 2,
        y = pin.y + pin.height / 2;
      if (phone) {
        const cdp = await context.newCDPSession(page);
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 1 }] });
        for (const d of [8, 18, 30])
          await cdp.send('Input.dispatchTouchEvent', {
            type: 'touchMove',
            touchPoints: [{ x: x + d, y: y + d / 2, id: 1 }],
          });
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await cdp.detach();
      } else {
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x + 30, y + 15, { steps: 10 });
        await page.mouse.up();
      }
      state = await wait(() => JSON.parse(document.querySelector('[data-testid=gl-state]').textContent).drags === 1);
      assert.notDeepEqual(state.pin, [2.3522, 48.8566]);
      const zoom = page.getByRole('button', { name: 'Zoom in', exact: true });
      await zoom.click();
      await wait(() => JSON.parse(document.querySelector('[data-testid=gl-state]').textContent).zoom > 14.8);
      await page.getByRole('button', { name: 'Mercator', exact: true }).click();
      await page.getByRole('button', { name: '3D buildings', exact: true }).click();
      await wait(() => {
        const s = JSON.parse(document.querySelector('[data-testid=gl-state]').textContent);
        return s.ready && s.pitch > 50 && s.buildingFeatures > 0;
      });
      await page.screenshot({ path: resolve(output, `${phone ? 'phone' : 'desktop'}-buildings.png`) });
      await page.getByRole('button', { name: 'Terrain', exact: true }).click();
      state = await wait(
        () => JSON.parse(document.querySelector('[data-testid=gl-state]').textContent).elevation > 1200
      );
      assert.equal(state.terrain, true);
      assert.ok(Math.abs(state.elevation - 1234) < 2);
      await page.getByRole('button', { name: 'Globe', exact: true }).click();
      await wait(() => {
        const s = JSON.parse(document.querySelector('[data-testid=gl-state]').textContent);
        return s.projection === 'globe' && s.zoom < 2 && s.ready;
      });
      await page.screenshot({ path: resolve(output, `${phone ? 'phone' : 'desktop'}-globe.png`) });
      await page.getByRole('button', { name: 'Mercator', exact: true }).click();
      state = await wait(
        () => JSON.parse(document.querySelector('[data-testid=gl-state]').textContent).projection === 'mercator'
      );
      await page.getByRole('button', { name: 'Probe globe pins', exact: true }).click();
      state = await wait(() => {
        const s = JSON.parse(document.querySelector('[data-testid=gl-state]').textContent);
        const pins = s.projectedPins?.pins;
        return s.ready && pins?.length === 2 && pins[0].visible && !pins[1].visible;
      });
      pinChecks.globe = state.projectedPins;
      assert.equal(await page.getByRole('button', { name: 'far', exact: true }).count(), 0);
      const identities = state.projectedPins.pins.map((p) => p.identity);
      await page.getByRole('button', { name: 'Reverse globe pins', exact: true }).click();
      state = await wait(() => {
        const s = JSON.parse(document.querySelector('[data-testid=gl-state]').textContent);
        const pins = s.projectedPins?.pins;
        return s.ready && pins?.length === 2 && !pins[0].visible && pins[1].visible;
      });
      pinChecks.reverse = state.projectedPins;
      assert.deepEqual(
        state.projectedPins.pins.map((p) => p.identity),
        identities
      );
      assert.equal(await page.getByRole('button', { name: 'near', exact: true }).count(), 0);
      for (const [button, id] of [
        ['Probe dateline pin', 'dateline'],
        ['Probe pole pin', 'pole'],
      ]) {
        await page.getByRole('button', { name: button, exact: true }).click();
        state = await wait((expectedId) => {
          const s = JSON.parse(document.querySelector('[data-testid=gl-state]').textContent);
          const pin = s.projectedPins?.pins[0];
          return (
            s.ready &&
            pin?.id === expectedId &&
            pin?.visible &&
            Math.hypot(pin.actual[0] - pin.projected[0], pin.actual[1] - pin.projected[1]) < 1
          );
        }, id);
        assert.equal(state.projectedPins.pins[0].id, id);
        pinChecks[id] = state.projectedPins;
      }
      await page.getByRole('button', { name: 'Probe pin cadence', exact: true }).click();
      state = await wait(() => {
        const s = JSON.parse(document.querySelector('[data-testid=gl-state]').textContent);
        return (
          s.ready && s.projectedPins?.cadence && s.projectedPins.pins[0].transform !== s.projectedPins.cadence.before
        );
      });
      assert.equal(state.projectedPins.cadence.before, state.projectedPins.cadence.immediate);
      pinChecks.cadence = state.projectedPins;
      for (const [button, terrain] of [
        ['Probe terrain pins', true],
        ['Probe flat pins', false],
        ['Restore terrain pins', true],
      ]) {
        await page.getByRole('button', { name: button, exact: true }).click();
        state = await wait((expectedTerrain) => {
          const s = JSON.parse(document.querySelector('[data-testid=gl-state]').textContent);
          const probe = s.projectedPins;
          if (!s.ready || s.terrain !== expectedTerrain || !probe?.reference || probe.pins.length !== 1) return false;
          if (s.terrain && (typeof s.elevation !== 'number' || typeof probe.groundElevation !== 'number')) return false;
          const p = probe.pins[0];
          return (
            Math.hypot(p.actual[0] - probe.reference[0], p.actual[1] - probe.reference[1]) < 1 &&
            probe.groundPixel?.[0] > 220 &&
            probe.groundPixel?.[1] < 40 &&
            probe.groundPixel?.[2] > 220
          );
        }, terrain);
        assert.equal(state.terrain, terrain);
        if (terrain) assert.ok(Math.abs(state.projectedPins.groundElevation - state.elevation) > 20);
        pinChecks[button] = state.projectedPins;
      }
      await page.screenshot({ path: resolve(output, `${phone ? 'phone' : 'desktop'}-ground-pins.png`) });
      await page.getByRole('button', { name: 'Probe ridge pins', exact: true }).click();
      state = await wait(() => {
        const s = JSON.parse(document.querySelector('[data-testid=gl-state]').textContent);
        const pins = s.projectedPins?.pins;
        return s.ready && s.terrain && pins?.length === 2 && pins[0].visible && !pins[1].visible;
      });
      await page.waitForFunction(() =>
        document.querySelector('.ridge-reference')?.classList.contains('maplibregl-marker-covered')
      );
      await page.getByRole('button', { name: 'Sample map', exact: true }).click();
      pinChecks.ridge = await snapshot();
      assert.equal(pinChecks.ridge.projectedPins.coveredReference, true);
      assert.equal(await page.getByRole('button', { name: 'behind-ridge', exact: true }).count(), 0);
      await page.screenshot({ path: resolve(output, `${phone ? 'phone' : 'desktop'}-ridge-pins.png`) });
      await page.getByRole('button', { name: 'Probe flat pins', exact: true }).click();
      state = await wait(() => {
        const s = JSON.parse(document.querySelector('[data-testid=gl-state]').textContent);
        return (
          s.ready && !s.terrain && s.projectedPins?.pins.length === 2 && s.projectedPins.pins.every((p) => p.visible)
        );
      });
      pinChecks.ridgeRemoved = state.projectedPins;

      await page.getByRole('button', { name: 'Mercator', exact: true }).click();
      state = await wait(() => {
        const s = JSON.parse(document.querySelector('[data-testid=gl-state]').textContent);
        return s.ready && !s.terrain && s.projectedPins?.pins[0]?.visible;
      });
      const width = state.canvas[0];
      await page.getByRole('button', { name: 'Resize map', exact: true }).click();
      await page.waitForFunction(
        (width) => JSON.parse(document.querySelector('[data-testid=gl-state]').textContent).canvas[0] < width,
        width
      );
      const initialWorkerCount = await removeAndCheckWorkers(page);
      assert.equal((await snapshot()).canvasCount, 0);
      await page.waitForFunction(() => document.querySelectorAll('canvas').length === 0);
      await page.getByRole('button', { name: 'Resize map', exact: true }).click();
      await page.getByRole('button', { name: 'Create map', exact: true }).click();
      await wait(() => JSON.parse(document.querySelector('[data-testid=gl-state]').textContent).ready);
      await page.getByRole('button', { name: 'Use cached style', exact: true }).click();
      await wait(() => {
        const s = JSON.parse(document.querySelector('[data-testid=gl-state]').textContent);
        return s.cached && s.ready;
      });
      state = await snapshot();
      assert.ok(
        state.protocolRequests.some((url) => url.endsWith('/fixture-font.ttf')),
        'Declared font must be read by the offline protocol'
      );
      assert.deepEqual(state.labels, ['Paris', 'ירושלים', 'القاهرة'].sort());
      await page.getByRole('button', { name: 'Terrain', exact: true }).click();
      state = await wait(
        () => JSON.parse(document.querySelector('[data-testid=gl-state]').textContent).elevation > 1200
      );
      assert.ok(Math.abs(state.elevation - 1234) < 2);
      assert.ok(state.protocolRequests.some((url) => url.endsWith('/dem/0/0/0.png')));
      await page.getByRole('button', { name: 'Probe missing resource', exact: true }).click();
      state = await wait(
        () => JSON.parse(document.querySelector('[data-testid=gl-state]').textContent).missingRejected
      );
      assert.equal(state.lateResizes, 0);
      assert.deepEqual(state.errors, []);
      assert.deepEqual(
        external.sort(),
        [
          'https://tiles.openfreemap.org/maplibre-fixture/style.json',
          'https://tiles.openfreemap.org/maplibre-fixture/missing.png',
        ].sort()
      );
      assert.deepEqual(errors, []);
      assert.deepEqual(violations, []);
      await page.getByRole('button', { name: 'Application buildings', exact: true }).click();
      const applicationState = await wait(() => {
        const s = JSON.parse(document.querySelector('[data-testid=gl-state]').textContent);
        return s.ready && s.applicationBuildings && s.buildingFeatures > 0 && s.pitch === 45;
      });
      assert.equal(applicationState.terrain, false);
      assert.deepEqual(applicationState.applicationHeight, ['max', 0, ['coalesce', ['get', 'render_height'], 0]]);
      assert.deepEqual(applicationState.errors, []);
      await page.screenshot({ path: resolve(output, `${phone ? 'phone' : 'desktop'}-application-buildings.png`) });
      await page.getByRole('button', { name: 'Language labels', exact: true }).click();
      const languageChecks = [];
      let translated = await wait(() => {
        const s = JSON.parse(document.querySelector('[data-testid=gl-state]').textContent);
        return s.ready && s.localizedLabels[0]?.labels.includes('Ville');
      });
      const labelCamera = translated.camera,
        labelEpoch = translated.epoch;
      assert.deepEqual(translated.localizedLabels, [
        { id: 'city', labels: ['Fallback city', 'Ville'] },
        { id: 'road-ref', labels: ['A12', 'B34'] },
      ]);
      languageChecks.push(translated.localizedLabels);
      for (const [language, expected] of [
        ['de', ['Ort', 'Stadt']],
        ['br', ['Fallback city', 'Local city']],
        ['zhTw', ['Fallback city', '繁體']],
      ]) {
        await page.getByRole('button', { name: `Label ${language}`, exact: true }).click();
        translated = await wait((expected) => {
          const s = JSON.parse(document.querySelector('[data-testid=gl-state]').textContent);
          return s.ready && JSON.stringify(s.localizedLabels[0]?.labels) === JSON.stringify(expected);
        }, expected);
        assert.deepEqual(translated.localizedLabels[1], { id: 'road-ref', labels: ['A12', 'B34'] });
        assert.deepEqual(translated.camera, labelCamera);
        assert.equal(translated.epoch, labelEpoch);
        languageChecks.push(translated.localizedLabels);
      }
      await page.getByRole('button', { name: 'Reload label style', exact: true }).click();
      translated = await wait(() => {
        const s = JSON.parse(document.querySelector('[data-testid=gl-state]').textContent);
        return s.ready && s.localizedLabels[0]?.labels.includes('繁體');
      });
      assert.deepEqual(translated.camera, labelCamera);
      assert.equal(translated.epoch, labelEpoch);
      languageChecks.push(translated.localizedLabels);
      await page.screenshot({ path: resolve(output, `${phone ? 'phone' : 'desktop'}-localized-labels.png`) });
      assert.deepEqual(translated.errors, []);
      assert.deepEqual(errors, []);
      assert.deepEqual(violations, []);
      const libraryChecks = [];
      await page.getByRole('button', { name: 'Library globe', exact: true }).click();
      await wait(() => {
        const s = JSON.parse(document.querySelector('[data-testid=gl-state]').textContent);
        return s.ready && s.library?.pins.length === 2 && s.library.pins[1].covered;
      });
      const nearLibrary = page.locator('[data-widget="library-near"]');
      const farLibrary = page.locator('[data-widget="library-far"]');
      assert.equal(await nearLibrary.isVisible(), true);
      assert.equal(await farLibrary.isVisible(), false, 'Covered SDK markers must leave hit testing and accessibility');
      assert.equal(await page.getByRole('button', { name: 'library-far', exact: true }).count(), 0);
      assert.equal(
        await farLibrary.evaluate((el) => {
          el.focus();
          return document.activeElement === el;
        }),
        false
      );
      if (phone) await nearLibrary.tap();
      else await nearLibrary.click();
      await page.getByRole('button', { name: 'Sample map', exact: true }).click();
      let libraryState = await snapshot();
      assert.ok(libraryState.library.clicks.includes('library-near'));
      const libraryIdentities = libraryState.library.pins.map((pin) => pin.identity);
      libraryChecks.push(libraryState.library);
      await page.getByRole('button', { name: 'Library reverse', exact: true }).click();
      await page.waitForFunction(
        () => getComputedStyle(document.querySelector('[data-widget="library-far"]')).visibility !== 'hidden'
      );
      assert.equal(await farLibrary.isVisible(), true);
      assert.equal(await nearLibrary.isVisible(), false);
      await page.getByRole('button', { name: 'Library hide', exact: true }).click();
      await page.getByRole('button', { name: 'Library reverse', exact: true }).click();
      assert.equal(await nearLibrary.isVisible(), false, 'Uncovering keeps the application layer hidden');
      await page.getByRole('button', { name: 'Library show', exact: true }).click();
      assert.equal(await nearLibrary.isVisible(), true);
      await page.getByRole('button', { name: 'Sample map', exact: true }).click();
      libraryState = await snapshot();
      assert.deepEqual(
        libraryState.library.pins.map((pin) => pin.identity),
        libraryIdentities
      );
      libraryChecks.push(libraryState.library);
      await page.getByRole('button', { name: 'Library terrain', exact: true }).click();
      libraryState = await wait(() => {
        const s = JSON.parse(document.querySelector('[data-testid=gl-state]').textContent);
        return (
          s.ready &&
          s.library?.bookings.length === 2 &&
          s.library.pins.length === 2 &&
          s.library.pins.every((pin) => pin.error <= 1) &&
          s.library.bookings.every((pin) => pin.error <= 1)
        );
      });
      assert.ok(libraryState.terrain);
      assert.ok(libraryState.library.pins.every((pin) => pin.visible));
      assert.ok(libraryState.library.bookings.every((pin) => pin.visible));
      const booking = page.locator('[title="Widget A"]');
      if (phone) await booking.tap();
      else await booking.click();
      await page.getByRole('button', { name: 'Sample map', exact: true }).click();
      libraryState = await snapshot();
      assert.ok(libraryState.library.clicks.includes(9001));
      libraryChecks.push(libraryState.library);
      await page.getByRole('button', { name: 'Clear bookings', exact: true }).click();
      await page.getByRole('button', { name: 'Sample map', exact: true }).click();
      libraryState = await snapshot();
      assert.equal(libraryState.library.bookingSource, false);
      assert.equal(libraryState.library.bookingLayer, false);
      assert.equal(libraryState.library.bookings.length, 0);
      libraryChecks.push(libraryState.library);
      await page.getByRole('button', { name: 'Library ridge', exact: true }).click();
      await page.waitForFunction(() =>
        document.querySelector('[data-widget="library-covered"]')?.classList.contains('maplibregl-marker-covered')
      );
      assert.equal(await page.locator('[data-widget="library-front"]').isVisible(), true);
      assert.equal(await page.locator('[data-widget="library-covered"]').isVisible(), false);
      await page.getByRole('button', { name: 'Sample map', exact: true }).click();
      const ridgeLibrary = await snapshot();
      await page.screenshot({ path: resolve(output, `${phone ? 'phone' : 'desktop'}-library-ridge.png`) });
      await page.getByRole('button', { name: 'Library flat', exact: true }).click();
      assert.equal(await page.locator('[data-widget="library-covered"]').isVisible(), true);
      await page.getByRole('button', { name: 'Sample map', exact: true }).click();
      libraryState = await snapshot();
      assert.deepEqual(
        libraryState.library.pins.map((pin) => pin.identity),
        ridgeLibrary.library.pins.map((pin) => pin.identity)
      );
      libraryChecks.push({ ridge: ridgeLibrary.library, flat: libraryState.library });
      assert.deepEqual(libraryState.errors, []);
      const surfaceChecks = [];
      await page.getByRole('button', { name: 'Application globe', exact: true }).click();
      let surfaceState = await wait(() => {
        const s = JSON.parse(document.querySelector('[data-testid=gl-state]').textContent);
        return s.ready && s.projection === 'globe' && !s.terrain && s.surfaceFlags.globe;
      });
      assert.equal(elevationFixtures.length, 0, 'Globe alone must not request elevation tiles');
      surfaceChecks.push(surfaceState);
      await page.getByRole('button', { name: 'Application relief', exact: true }).click();
      surfaceState = await wait(() => {
        const s = JSON.parse(document.querySelector('[data-testid=gl-state]').textContent);
        return s.ready && s.applicationTerrain && Math.abs(s.elevation - 1234) < 2;
      });
      assert.match(surfaceState.terrainAttribution, /\/legal\/DATA-NOTICE.md/);
      assert.equal(surfaceState.projection, 'mercator');
      assert.ok(elevationFixtures.length > 0);
      surfaceChecks.push(surfaceState);
      const reliefRequests = elevationFixtures.length;
      await page.getByRole('button', { name: 'Application flat', exact: true }).click();
      surfaceState = await wait(() => {
        const s = JSON.parse(document.querySelector('[data-testid=gl-state]').textContent);
        return s.ready && !s.terrain && !s.surfaceFlags.globe && !s.surfaceFlags.terrain;
      });
      await page.waitForLoadState('networkidle');
      assert.equal(elevationFixtures.length, reliefRequests, 'Turning terrain off stops elevation requests');
      surfaceChecks.push(surfaceState);
      await page.getByRole('button', { name: 'Application globe relief', exact: true }).click();
      surfaceState = await wait(() => {
        const s = JSON.parse(document.querySelector('[data-testid=gl-state]').textContent);
        return s.ready && s.projection === 'globe' && s.applicationTerrain && Math.abs(s.elevation - 1234) < 2;
      });
      surfaceChecks.push(surfaceState);
      await page.screenshot({ path: resolve(output, `${phone ? 'phone' : 'desktop'}-application-globe-terrain.png`) });
      const stylesBeforeReload = surfaceState.styleLoads;
      await page.getByRole('button', { name: 'Reload application surface', exact: true }).click();
      surfaceState = await wait((previous) => {
        const s = JSON.parse(document.querySelector('[data-testid=gl-state]').textContent);
        return (
          s.ready &&
          s.styleLoads > previous &&
          s.projection === 'globe' &&
          s.applicationTerrain &&
          Math.abs(s.elevation - 1234) < 2
        );
      }, stylesBeforeReload);
      surfaceChecks.push(surfaceState);
      assert.deepEqual(errors, []);
      assert.deepEqual(violations, []);
      const cachedWorkerCount = await removeAndCheckWorkers(page);
      const removedState = await snapshot();
      assert.equal(removedState.canvasCount, 0);
      assert.equal(removedState.lateResizes, 0);
      results.push({
        viewport: phone ? 'phone' : 'desktop',
        passed: true,
        checks: [
          'WebGL2 and actual worker',
          'application antialias on/off measured from real WebGL context',
          'application globe pin visibility and reversal without recreation',
          'application dateline and polar pins',
          'application render-frame pin cadence',
          'non-flat terrain pins match SDK and actual GPU ground pixels',
          'terrain off/on pin alignment',
          'nearer terrain ridge hides the pin and clearing terrain restores it',
          'clickable attribution',
          'literal popup content',
          'mouse/touch pin drag',
          'zoom control',
          '3D extrusion',
          'application OpenMapTiles building helper on real vector tiles',
          'translated names and empty/missing fallbacks on actual vector tiles',
          'repeated language changes preserve camera, map and road refs',
          'style reload reapplies the selected label language',
          'interpreter preserves coordinate validation under the strict CSP',
          'covered SDK markers leave click, focus and accessibility exposure',
          'camera reversal preserves SDK marker identity and application layer hiding',
          'passive SDK terrain anchors and actual booking manager align after idle',
          'actual booking callback and layer/source teardown',
          'SDK ridge hiding and terrain removal restoration',
          'terrain elevation 1234m',
          'globe round trip',
          'container resize',
          'map removal/recreation',
          'cached font and terrain',
          'uncached resource rejection',
          'application globe opt-in without elevation requests',
          'application terrain opt-in with exact source encoding and credit',
          'terrain-off rebuild stops elevation requests',
          'combined application globe and terrain rendering',
          'application surface preferences restored after style reload',
        ],
        state,
        applicationState,
        languageChecks,
        libraryChecks,
        surfaceChecks,
        synthetic_elevation_responses: elevationFixtures.length,
        pinChecks,
        initialWorkerCount,
        cachedWorkerCount,
        final_worker_count: page.workers().length,
        final_canvas_count: removedState.canvasCount,
        blocked_fixture_requests: external,
        page_errors: errors,
        csp_violations: violations,
      });
    } catch (error) {
      await writeFile(
        resolve(output, 'failure.json'),
        JSON.stringify({ error: String(error), errors, external, violations, state: await snapshot() }, null, 2)
      );
      throw error;
    } finally {
      await context.close();
    }
  }
} finally {
  await browser?.close();
  await local.close();
}
await writeFile(
  resolve(output, 'browser-results.json'),
  JSON.stringify({ qualification_only: true, application_integration: false, results }, null, 2)
);
console.log(JSON.stringify(results));
