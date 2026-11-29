import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, readdir, realpath, stat } from 'node:fs/promises';
import path from 'node:path';

// Independently retained live artifact, not a rebuild of the old source.
export async function priorArtifact(directory) {
  assert.ok(directory.startsWith('/private/tmp/'));
  assert.equal(await realpath(directory), directory);
  const files = [];
  async function walk(dir) {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      assert.ok(!entry.isSymbolicLink());
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) await walk(file);
      else { assert.ok(entry.isFile()); files.push(path.relative(directory, file)); }
    }
  }
  await walk(directory);
  const digest = createHash('sha256');
  // Match the retained Python pathlib manifest's component-wise ordering.
  files.sort((a,b) => {
    const left=a.split('/'),right=b.split('/');
    for(let i=0;i<Math.min(left.length,right.length);i++) {
      if(left[i]!==right[i])return left[i]<right[i]?-1:1;
    }
    return left.length-right.length;
  });
  for (const file of files) {
    digest.update(file+'\0');
    digest.update(createHash('sha256').update(await readFile(path.join(directory,file))).digest());
  }
  const sha = digest.digest('hex');
  assert.equal(files.length,3469);
  assert.equal(sha,'9f27f3cef8085552bb90575aa802669c6a919e9b2aa201493c57925122660fe3');
  const entry = path.join(directory,'assets/index-Btk94gYK.js');
  assert.ok((await stat(entry)).isFile());
  const bytes = await readFile(entry), hash = createHash('sha256').update(bytes).digest('hex');
  assert.equal(hash,'0188efd766cfbea51c3a92761d9e206c66a7257306e70a5acf5d8d1246f26d65');
  const keys = [...new Set(bytes.toString().match(/sb_publishable_[A-Za-z0-9_-]+/g))];
  assert.equal(keys.length,1);
  assert.equal(createHash('sha256').update(keys[0]).digest('hex'),'90ae29feabe0ad5704e3fbc53c0d24d7d75a87be156eddfa3050164916a83873');
  return { directory, publicKey: keys[0], proof: {
    source:'2380ecd614746041c1398a1d1789a8822b1e3686', version:'55b5e0a2-4d51-40cb-b6c7-e6d128344a3e',
    asset_tree_sha256:sha, asset_files:files.length, entry_sha256:hash,
  } };
}
