import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { lstatSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { codecSourceArchive } from '../heic-codec/source-archive.mjs';
import { FAMILY_LEGAL_ASSETS, FAMILY_LEGAL_INDEX, FAMILY_HEIC_LICENSE_NOTICE, FAMILY_CLUSTER_LICENSE_NOTICE } from './familyLegalAssets.mjs';

export function verifyLegalAssets(directory) {
  const root = resolve(directory),
    hashes = {};
  const read = (relative) => {
    const parts = relative.split('/');
    for (let i = 1; i <= parts.length; i++)
      assert.equal(lstatSync(resolve(root, ...parts.slice(0, i))).isSymbolicLink(), false, 'Legal asset symlink');
    const path = resolve(root, relative);
    assert.ok(lstatSync(path).isFile(), 'Legal asset must be a file');
    return readFileSync(path);
  };
  for (const [file, source] of FAMILY_LEGAL_ASSETS) {
    const actual = read(file),
      expected = readFileSync(new URL(source, import.meta.url));
    assert.deepEqual(actual, expected, `Missing or changed legal document: ${file}`);
    hashes[file] = createHash('sha256').update(actual).digest('hex');
  }
  assert.equal(read('legal/index.html').toString(), FAMILY_LEGAL_INDEX, 'Legal navigation changed');
  const notices = read('third-party-licenses.md').toString();
  assert.ok(notices.includes(FAMILY_CLUSTER_LICENSE_NOTICE), 'The complete markercluster MIT notice is required');
  assert.ok(
    !/heic-to - (?:1\.5\.2|1\.6\.7)(?:\s|$)/.test(notices) &&
      notices.endsWith(FAMILY_HEIC_LICENSE_NOTICE) &&
      read('legal/HEIC-NOTICE.md').toString().includes('1.6.7-family.1'),
    'The maintained fork needs its notice; retired stock decoders must not be emitted'
  );
  assert.deepEqual(
    read('legal/heic-codec-source.tar.gz'),
    codecSourceArchive(),
    'Complete decoder source download changed'
  );
  const headers = read('_headers').toString();
  for (const path of [...FAMILY_LEGAL_ASSETS.map(([path]) => path), 'third-party-licenses.md'])
    assert.ok(
      headers.includes(`/${path}\n  Content-Type: text/plain; charset=utf-8`),
      'Legal text requires its explicit UTF-8 header'
    );
  return {
    verified_legal_documents: FAMILY_LEGAL_ASSETS.length,
    verified_legal_index: true,
    decoder_versions_in_notices: 1,
    utf8_text_rules: FAMILY_LEGAL_ASSETS.length + 1,
    sha256: hashes,
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  assert.ok(process.argv[2], 'Provide the built distribution directory');
  console.log(JSON.stringify(verifyLegalAssets(process.argv[2])));
}
