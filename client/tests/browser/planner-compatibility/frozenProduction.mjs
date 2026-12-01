import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { releaseArtifact } from '../booking-app/releaseArtifact.mjs';
const hash = (body) => createHash('sha256').update(body).digest('hex');
const expected = Object.freeze({
  source: 'b40122dc79384a07d10b3f5198b3319969f0d9ff',
  inputs: '2fbb1890bc893166033ceb11f1410c7fad44d99e43e2b624aea5b0226a56eb2b',
  manifest: '5528b5ffbc535f7c523d62c38b1b274b54d2daa7df81ce2948efcb127c8cc584',
  entry: '/assets/index-qLQc71i1.js',
  entrySha: '16ca8e8cfc145cf4cddd4a48500f3e1533e06c447333986d1fd4db90952be22a',
  entryBytes: 1255430,
  files: 3798,
});
/** The retained deployed build, never a rebuild or modified bundle. */
export async function frozenProduction(directory, origin) {
  assert.equal(await realpath(directory), directory);
  assert.equal((await stat(directory)).uid, process.getuid());
  const p = JSON.parse(await readFile(path.join(directory, 'build-proof.json'), 'utf8'));
  assert.equal(p.source_commit, expected.source);
  assert.equal(p.asset_manifest_sha256, expected.manifest);
  assert.equal(p.App_inputs_sha256, expected.inputs);
  assert.equal(p.files, expected.files);
  assert.equal(p.writer_profile, 'primary-core-production-v1');
  assert.equal(p.descriptor_entry.path, expected.entry);
  const body = await readFile(path.join(directory, 'candidate/build/client/dist', expected.entry));
  assert.equal(body.length, expected.entryBytes);
  assert.equal(hash(body), expected.entrySha);
  const keys = [...new Set(body.toString().match(/sb_publishable_[A-Za-z0-9_-]+/g))];
  assert.equal(keys.length, 1);
  const checked = await releaseArtifact(directory, expected.inputs, keys[0], origin, 'primary-core-production-v1');
  return {
    directory,
    dist: checked.dist,
    publicKey: keys[0],
    proof: { ...checked.proof, entry_sha256: expected.entrySha },
  };
}
