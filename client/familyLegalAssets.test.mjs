import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { familyLegalAssets, completeClusterNotice, FAMILY_CLUSTER_LICENSE_NOTICE } from './familyLegalAssets.mjs';
import { verifyLegalAssets } from './verifyLegalAssets.mjs';

function built() {
  const root = mkdtempSync(join(tmpdir(), 'family-legal-assets-'));
  const bundle = { 'third-party-licenses.md': { type: 'asset', source: '# External dependency notices\n\n## leaflet.markercluster - 1.5.3 (MIT)\n\n' } };
  familyLegalAssets().generateBundle.handler.call({
    emitFile(asset) {
      mkdirSync(join(root, 'legal'), { recursive: true });
      writeFileSync(join(root, asset.fileName), asset.source);
    },
  }, {}, bundle);
  writeFileSync(join(root, 'third-party-licenses.md'), bundle['third-party-licenses.md'].source);
  writeFileSync(join(root, '_headers'), readFileSync(new URL('./public/_headers', import.meta.url)));
  return root;
}

test('distributed legal documents preserve exact source bytes', () => {
  const root = built();
  try {
    assert.equal(verifyLegalAssets(root).verified_legal_documents, 6);
  } finally {
    rmSync(root, { recursive: true });
  }
});
for (const kind of [
  'missing-GPL',
  'changed-LGPL',
  'SPA-fallback',
  'symlink',
  'missing-decoder-notice',
  'missing-UTF8-headers',
  'retired-decoder',
  'missing-embedded-notice',
  'missing-workspace-license',
  'missing-cluster-copyright',
]) {
  test('legal distribution refuses ' + kind, () => {
    const root = built();
    try {
      if (kind === 'missing-GPL') rmSync(join(root, 'legal/GPL-3.0.txt'));
      if (kind === 'changed-LGPL') writeFileSync(join(root, 'legal/LGPL-3.0.txt'), 'Modified license');
      if (kind === 'SPA-fallback') writeFileSync(join(root, 'legal/index.html'), '<html>Application shell</html>');
      if (kind === 'symlink') {
        rmSync(join(root, 'legal/AGPL-3.0.txt'));
        symlinkSync(join(root, 'legal/GPL-3.0.txt'), join(root, 'legal/AGPL-3.0.txt'));
      }
      if (kind === 'missing-decoder-notice') writeFileSync(join(root, 'legal/HEIC-NOTICE.md'), 'No decoder notice');
      if (kind === 'missing-workspace-license') writeFileSync(join(root, 'third-party-licenses.md'), '# External notices only');
      if (kind === 'missing-cluster-copyright') writeFileSync(join(root, 'third-party-licenses.md'), readFileSync(join(root, 'third-party-licenses.md'), 'utf8').replace('Copyright 2012 David Leaver', 'Copyright omitted'));
      if (kind === 'retired-decoder')
        writeFileSync(join(root, 'third-party-licenses.md'), 'heic-to - 1.6.7 (LGPL-3.0)');
      if (kind === 'missing-embedded-notice') rmSync(join(root, 'legal/HEIC-NOTICE.md'));
      if (kind === 'missing-UTF8-headers') writeFileSync(join(root, '_headers'), '/*\n  X-Frame-Options: DENY');
      assert.throws(() => verifyLegalAssets(root));
    } finally {
      rmSync(root, { recursive: true });
    }
  });
}

test('cluster notice completion preserves unrelated packages and a complete upstream notice', () => {
  const prefix = '# Packages\n\n## other - 1.0 (MIT)\n\nKeep this notice.\n';
  const suffix = '\n## following - 2.0 (BSD)\n\nKeep that notice.\n';
  assert.equal(completeClusterNotice(prefix + '\n## leaflet.markercluster - 1.5.3 (MIT)\n\n' + suffix), prefix + FAMILY_CLUSTER_LICENSE_NOTICE + suffix);
  const complete = prefix + FAMILY_CLUSTER_LICENSE_NOTICE + suffix;
  assert.equal(completeClusterNotice(complete), complete);
});

for (const [name, source] of [
  ['missing', '# Packages\n'],
  ['version drift', '\n## leaflet.markercluster - 2.0.0 (MIT)\n\n'],
  ['duplicate', '\n## leaflet.markercluster - 1.5.3 (MIT)\n\n## leaflet.markercluster - 1.5.3 (MIT)\n'],
  ['changed terms', '\n## leaflet.markercluster - 1.5.3 (MIT)\n\nDifferent license text.\n'],
  ['additional terms', FAMILY_CLUSTER_LICENSE_NOTICE + 'Additional restrictions.\n'],
]) test('cluster notice completion refuses ' + name, () => assert.throws(() => completeClusterNotice(source)));
