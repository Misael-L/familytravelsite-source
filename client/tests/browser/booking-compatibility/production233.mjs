import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, readdir, realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { scanApprovedPublicConfig } from '../../../publicClientConfig.mjs';
const hash = (body) => createHash('sha256').update(body).digest('hex');
const expected = Object.freeze({
  source: '1e1c0d74547b324779b9433637965627bfe06658',
  version: '4725b6ee-d540-4b42-8b7f-0190c5bf9358',
  files: 3802,
  manifest: '2047ca75f407313a9d410423a2cfc437199ff937b1733208780baa9e4b65db27',
  entry: '/assets/index-Bkl11cxh.js',
  entryBytes: 1436129,
  entrySha: 'db5468af032a0b5f7ee196e7c695e4b6b35a6d1b8f3f87c555453ea5c1f6d319',
  profile: 'primary-complete-booking-production-v1',
});
/** Independently pinned deployed bytes, never a rebuild or modified test bundle. */
export async function production233(directory, origin) {
  assert.ok(directory.startsWith('/private/tmp/'));
  assert.equal(await realpath(directory), directory);
  assert.equal((await stat(directory)).uid, process.getuid());
  const manifest = {};
  let bytes = 0;
  async function walk(dir) {
    for (const e of await readdir(dir, { withFileTypes: true })) {
      assert.ok(!e.isSymbolicLink());
      const file = path.join(dir, e.name);
      if (e.isDirectory()) await walk(file);
      else {
        assert.ok(e.isFile());
        const body = await readFile(file);
        bytes += body.length;
        assert.ok(body.length <= 32 * 1024 ** 2 && bytes <= 512 * 1024 ** 2);
        manifest[path.relative(directory, file)] = hash(body);
        assert.ok(Object.keys(manifest).length <= 10000);
      }
    }
  }
  await walk(directory);
  assert.equal(Object.keys(manifest).length, expected.files);
  const ordered = Object.fromEntries(
    Object.keys(manifest)
      .sort()
      .map((k) => [k, manifest[k]])
  );
  assert.equal(hash(JSON.stringify(ordered) + '\n'), expected.manifest);
  const entry = await readFile(path.join(directory, expected.entry));
  assert.equal(entry.length, expected.entryBytes);
  assert.equal(hash(entry), expected.entrySha);
  const keys = [...new Set(entry.toString().match(/sb_publishable_[A-Za-z0-9_-]+/g))];
  assert.equal(keys.length, 1);
  const config = JSON.parse(await readFile(path.join(directory, 'family-public-config.json'), 'utf8'));
  assert.equal(config.sourceCommit, expected.source);
  assert.equal(config.writerProfile, expected.profile);
  const approved = scanApprovedPublicConfig(directory, expected.source);
  assert.ok(approved);
  assert.equal(approved.pair.originSha256, hash(origin));
  assert.equal(approved.pair.keySha256, hash(keys[0]));
  return { directory, publicKey: keys[0], proof: { ...expected, rebuilt: false, modified: false } };
}
