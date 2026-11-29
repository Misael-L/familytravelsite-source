import { readFileSync } from 'node:fs';
import { codecSourceArchive } from '../heic-codec/source-archive.mjs';

export const FAMILY_LEGAL_ASSETS = Object.freeze([
  ['legal/AGPL-3.0.txt', '../LICENSE'],
  ['legal/GPL-3.0.txt', '../licenses/GPL-3.0.txt'],
  ['legal/LGPL-3.0.txt', '../licenses/LGPL-3.0.txt'],
  ['legal/DATA-NOTICE.md', '../NOTICE.md'],
  ['legal/HEIC-NOTICE.md', '../licenses/HEIC-NOTICE.md'],
  ['legal/HEIC-LICENSE.txt', '../heic-codec/LICENSE'],
]);

export const FAMILY_LEGAL_INDEX = `<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Licenses and credits</title>
<main><h1>Licenses and credits</h1>
<ul>
<li><a href="/legal/AGPL-3.0.txt">Application license — GNU AGPLv3</a></li>
<li><a href="/legal/GPL-3.0.txt">GNU GPLv3</a></li>
<li><a href="/legal/LGPL-3.0.txt">GNU LGPLv3</a></li>
<li><a href="/third-party-licenses.md">Third-party software notices</a></li>
<li><a href="/legal/DATA-NOTICE.md">Data attributions</a></li>
<li><a href="/legal/HEIC-NOTICE.md">HEIC decoder notices and source</a></li>
<li><a href="/legal/HEIC-LICENSE.txt">HEIC wrapper license</a></li>
<li><a href="/legal/heic-codec-source.tar.gz">HEIC decoder source and rebuild tools</a></li>
</ul></main></html>\n`;

// Vite inventories node_modules only, so retain this modified workspace's
// original license explicitly alongside the generated external notices.
export const FAMILY_HEIC_LICENSE_NOTICE = '\n## heic-to - 1.6.7-family.1 (LGPL-3.0-or-later)\n\n' +
  'Derived from heic-to 1.6.7 by Hopper Gee and contributors. Modified in 2026 for single-use workers and maintained codecs.\n\n' +
  readFileSync(new URL('../heic-codec/LICENSE', import.meta.url), 'utf8') + '\n';

const CLUSTER_HEADING = '\n## leaflet.markercluster - 1.5.3 (MIT)\n';
const CLUSTER_LICENSE = readFileSync(new URL('../licenses/leaflet.markercluster-1.5.3.LICENSE.txt', import.meta.url), 'utf8');
export const FAMILY_CLUSTER_LICENSE_NOTICE = CLUSTER_HEADING + '\n' + CLUSTER_LICENSE + '\n';

// Vite identifies this dependency but misses its nonstandard MIT-LICENCE.txt.
// Fill only that verified empty section; never replace unfamiliar license text.
export function completeClusterNotice(source) {
  const start = source.indexOf(CLUSTER_HEADING);
  if (start < 0 || source.indexOf(CLUSTER_HEADING, start + 1) >= 0)
    throw Error('Exactly one pinned markercluster notice is required');
  const bodyStart = start + CLUSTER_HEADING.length;
  const next = source.indexOf('\n## ', bodyStart);
  const end = next < 0 ? source.length : next;
  const body = source.slice(bodyStart, end);
  if (body.trim()) {
    if (body.trim() !== CLUSTER_LICENSE.trim()) throw Error('Unfamiliar markercluster license text');
    return source;
  }
  return source.slice(0, start) + FAMILY_CLUSTER_LICENSE_NOTICE + source.slice(end);
}

export function familyLegalAssets() {
  return {
    name: 'family-software-license-assets',
    apply: 'build',
    generateBundle: { order: 'post', handler(_options, bundle) {
      const notices = bundle['third-party-licenses.md'];
      if (notices?.type !== 'asset') throw Error('Bundled dependency notices are required');
      notices.source = completeClusterNotice(Buffer.from(notices.source).toString('utf8')) + FAMILY_HEIC_LICENSE_NOTICE;
      for (const [fileName, source] of FAMILY_LEGAL_ASSETS)
        this.emitFile({ type: 'asset', fileName, source: readFileSync(new URL(source, import.meta.url)) });
      this.emitFile({ type: 'asset', fileName: 'legal/index.html', source: FAMILY_LEGAL_INDEX });
      this.emitFile({ type: 'asset', fileName: 'legal/heic-codec-source.tar.gz', source: codecSourceArchive() });
    } },
  };
}
