import assert from 'node:assert/strict';
import test from 'node:test';
import { familyMapDistribution } from './familyMapDistribution.mjs';

test('profile is explicit, rejects typos and keeps the default dual build', () => {
  assert.equal(familyMapDistribution('dual-v1').config().define.__FAMILY_MAPLIBRE_ONLY__, 'false');
  assert.equal(familyMapDistribution('maplibre-only-v1').config().define.__FAMILY_MAPLIBRE_ONLY__, 'true');
  assert.throws(() => familyMapDistribution('maplibre-onyl'), /Unknown/);
  assert.throws(() => familyMapDistribution('dual-v1', true), /release requires/);
  assert.equal(familyMapDistribution('maplibre-only-v1', true).config().define.__FAMILY_MAPLIBRE_ONLY__, 'true');
});
test('only the actual relative GL entry is replaced', () => {
  const plugin = familyMapDistribution('maplibre-only-v1');
  const importer = new URL('./src/components/Map/MapViewAuto.tsx', import.meta.url).pathname;
  assert.match(plugin.resolveId('./glLazy', importer), /glLazyMaplibre\.tsx$/);
  assert.equal(plugin.resolveId('./glLazy', '/different/src/file.tsx'), null);
  assert.equal(plugin.resolveId('mapbox-gl', importer), null);
  assert.equal(familyMapDistribution('dual-v1').resolveId('./glLazy', importer), null);
});
test('candidate refuses leaked SDK or RTL code, including transitive and Windows paths', () => {
  const plugin = familyMapDistribution('maplibre-only-v1');
  for (const id of [
    '/cache/node_modules/mapbox-gl/dist/mapbox-gl.js',
    '/cache/node_modules/@mapbox/mapbox-gl-rtl-text/dist/plugin.js',
    'C:\\cache\\node_modules\\mapbox-gl\\dist\\mapbox-gl.js',
  ]) {
    assert.throws(
      () =>
        plugin.generateBundle.call(
          { emitFile() {} },
          {},
          {
            chunk: { type: 'chunk', modules: { [id]: {} } },
          }
        ),
      /contains a Mapbox/
    );
  }
});
test('candidate accepts MapLibre and emits a truthful profile record', () => {
  let record;
  familyMapDistribution('maplibre-only-v1').generateBundle.call(
    {
      emitFile(value) {
        record = value;
      },
    },
    {},
    {
      chunk: { type: 'chunk', modules: { '/cache/node_modules/maplibre-gl/dist/maplibre-gl.js': {} } },
    }
  );
  assert.equal(record.fileName, 'family-map-profile.json');
  assert.equal(JSON.parse(record.source).engine_profile, 'maplibre-only-v1');
});
