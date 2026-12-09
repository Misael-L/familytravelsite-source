import { existsSync, lstatSync, realpathSync, writeFileSync } from 'node:fs';
import { basename, dirname, isAbsolute, relative, resolve, sep } from 'node:path';

const within = (path, root) => {
  const rel = relative(root, path);
  return rel === '' || (!isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + sep));
};

const physical = (path) => (existsSync(path) ? realpathSync(path) : resolve(physical(dirname(path)), basename(path)));
const occupied = (path) => {
  try {
    lstatSync(path);
    return true;
  } catch (error) {
    if (error.code === 'ENOENT') return false;
    throw error;
  }
};
const fresh = (path) => {
  if (realpathSync(dirname(path)) !== dirname(path) || occupied(path))
    throw Error('Runtime inventory requires a fresh path in a real existing directory');
};

/** Optional private provenance sidecar. This plugin never emits a browser asset. */
export function familyRuntimeInventory(destination = process.env.FAMILY_RUNTIME_INVENTORY_PATH) {
  if (!destination) return false;
  let target;
  return {
    name: 'family-private-runtime-inventory',
    apply: 'build',
    configResolved(config) {
      if (!isAbsolute(destination) || resolve(destination) !== destination)
        throw Error('Runtime inventory requires an absolute normalized private path');
      fresh(destination);
      const project = resolve(realpathSync(config.root), '..');
      const publicRoots = [project, resolve(config.root, config.build.outDir)];
      if (config.publicDir) publicRoots.push(resolve(config.publicDir));
      if (publicRoots.some((root) => within(destination, physical(root))))
        throw Error('Runtime inventory must stay outside source and public output');
      target = destination;
    },
    writeBundle: {
      order: 'post',
      handler(_options, bundle) {
        if (!target) throw Error('Runtime inventory configuration was not resolved');
        const chunks = Object.values(bundle)
          .filter((entry) => entry.type === 'chunk')
          .map((entry) => ({
            file: entry.fileName,
            entry: entry.isEntry,
            imports: entry.imports,
            dynamicImports: entry.dynamicImports,
            modules: Object.keys(entry.modules),
          }));
        if (!chunks.length) throw Error('Runtime inventory requires emitted JavaScript chunks');
        fresh(target);
        writeFileSync(target, JSON.stringify(chunks, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
      },
    },
  };
}
