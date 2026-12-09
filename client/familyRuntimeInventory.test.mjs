import assert from 'node:assert/strict';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { familyRuntimeInventory } from './familyRuntimeInventory.mjs';

function fixture(fn) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'family-runtime-plugin-')));
  try {
    for (const path of ['source/client', 'private', 'public-output', 'public-input'])
      mkdirSync(join(dir, path), { recursive: true });
    const config = {
      root: join(dir, 'source/client'),
      publicDir: join(dir, 'public-input'),
      build: { outDir: join(dir, 'public-output') },
    };
    fn({ dir, config, output: join(dir, 'private/modules.json') });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
test('does nothing without an explicit private destination', () => assert.equal(familyRuntimeInventory(''), false));
test('records final chunks privately, leaves public assets untouched, and never overwrites', () =>
  fixture(({ config, output }) => {
    const p = familyRuntimeInventory(output);
    p.configResolved(config);
    const bundle = {
      'index.html': { type: 'asset', source: 'original HTML' },
      'assets/main-hash.js': {
        type: 'chunk',
        fileName: 'assets/main-hash.js',
        isEntry: true,
        imports: ['assets/lazy.js'],
        dynamicImports: [],
        modules: { '/source/client/App.tsx': {} },
      },
    };
    const before = JSON.stringify(bundle);
    p.writeBundle.handler({}, bundle);
    assert.deepEqual(JSON.parse(readFileSync(output)), [
      {
        file: 'assets/main-hash.js',
        entry: true,
        imports: ['assets/lazy.js'],
        dynamicImports: [],
        modules: ['/source/client/App.tsx'],
      },
    ]);
    assert.equal(statSync(output).mode & 0o777, 0o600);
    assert.equal(JSON.stringify(bundle), before);
    assert.throws(() => p.writeBundle.handler({}, bundle), /fresh/);
  }));
test('refuses source, public directory and separately configured output destinations', () =>
  fixture(({ dir, config }) => {
    for (const output of ['source/modules.json', 'public-input/modules.json', 'public-output/modules.json'])
      assert.throws(
        () => familyRuntimeInventory(join(dir, output)).configResolved(config),
        /outside source and public output/
      );
  }));
test('refuses relative, non-normalized, existing and linked destinations', () =>
  fixture(({ dir, config, output }) => {
    assert.throws(() => familyRuntimeInventory('modules.json').configResolved(config), /absolute/);
    assert.throws(
      () => familyRuntimeInventory(join(dir, 'private') + '/../private/map.json').configResolved(config),
      /normalized/
    );
    writeFileSync(output, 'preserved');
    assert.throws(() => familyRuntimeInventory(output).configResolved(config), /fresh/);
    symlinkSync(join(dir, 'private'), join(dir, 'alias'));
    assert.throws(() => familyRuntimeInventory(join(dir, 'alias/map.json')).configResolved(config), /real existing/);
    assert.equal(readFileSync(output, 'utf8'), 'preserved');
  }));
test('refuses unresolved configuration and empty output instead of reporting incomplete provenance', () =>
  fixture(({ config, output }) => {
    const p = familyRuntimeInventory(output);
    assert.throws(() => p.writeBundle.handler({}, {}), /not resolved/);
    p.configResolved(config);
    assert.throws(() => p.writeBundle.handler({}, {}), /requires emitted/);
  }));

test('refuses an output alias and a parent changed after configuration', () =>
  fixture(({ dir, config, output }) => {
    symlinkSync(join(dir, 'public-output'), join(dir, 'output-alias'));
    config.build.outDir = join(dir, 'output-alias');
    assert.throws(
      () => familyRuntimeInventory(join(dir, 'public-output/modules.json')).configResolved(config),
      /outside source/
    );
    const p = familyRuntimeInventory(output);
    p.configResolved(config);
    rmSync(join(dir, 'private'), { recursive: true });
    symlinkSync(join(dir, 'public-output'), join(dir, 'private'));
    assert.throws(
      () =>
        p.writeBundle.handler(
          {},
          { x: { type: 'chunk', fileName: 'x.js', modules: {}, imports: [], dynamicImports: [] } }
        ),
      /real existing/
    );
  }));
