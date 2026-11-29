import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const lazyEntry = resolve(root, 'src/components/Map/glLazy');
const restricted = /\/node_modules\/(?:mapbox-gl|@mapbox\/mapbox-gl-rtl-text)\//;

/** Explicit candidate profile; an omitted setting retains the existing dual build. */
export function familyMapDistribution(
  profile = process.env.FAMILY_MAP_DISTRIBUTION || 'dual-v1',
  release = process.env.FAMILY_RELEASE_BUILD === '1'
) {
  if (!['dual-v1', 'maplibre-only-v1'].includes(profile)) throw new Error('Unknown Family map distribution profile');
  const only = profile === 'maplibre-only-v1';
  if (release && !only) throw new Error('Family release requires the reviewed MapLibre-only profile');
  return {
    name: 'family-map-distribution',
    enforce: 'pre',
    config: () => ({ define: { __FAMILY_MAPLIBRE_ONLY__: JSON.stringify(only) } }),
    resolveId(source, importer) {
      if (!only || !importer || !source.startsWith('.')) return null;
      const target = resolve(dirname(importer), source.replace(/\.tsx$/, ''));
      return target === lazyEntry ? resolve(root, 'src/components/Map/glLazyMaplibre.tsx') : null;
    },
    generateBundle(_options, bundle) {
      if (only) {
        for (const output of Object.values(bundle)) {
          if (output.type !== 'chunk') continue;
          if (Object.keys(output.modules).some((id) => restricted.test(id.replaceAll('\\', '/')))) {
            throw new Error('MapLibre-only candidate contains a Mapbox runtime module');
          }
        }
      }
      this.emitFile({
        type: 'asset',
        fileName: 'family-map-profile.json',
        source:
          JSON.stringify({
            format: 'family-map-profile-v1',
            engine_profile: profile,
          }) + '\n',
      });
    },
  };
}
