import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, readdir, realpath } from 'node:fs/promises';
import path from 'node:path';
import { scanApprovedPublicConfig } from '../../../publicClientConfig.mjs';

const hash=(body)=>createHash('sha256').update(body).digest('hex');
/** Bind an immutable release artifact to the actual App inputs, not a rebuilt test bundle. */
export async function releaseArtifact(directory,appInputs,publicKey,origin,writerProfile) {
  assert.ok(directory.startsWith('/private/tmp/family-booking-release-'));
  assert.equal(await realpath(directory),directory);
  const proof=JSON.parse(await readFile(path.join(directory,'build-proof.json'),'utf8'));
  assert.equal(proof.format,'family-booking-frozen-build.v1');
  assert.match(proof.source_commit,/^[a-f0-9]{40}$/);
  assert.equal(proof.App_inputs_sha256,appInputs);
  assert.equal(proof.full_release_admission,false);
  const dist=path.join(directory,'candidate/build/client/dist');
  assert.equal(await realpath(dist),dist);
  const manifest={};let bytes=0;
  async function walk(dir) {
    for(const e of await readdir(dir,{withFileTypes:true})) {
      assert.ok(!e.isSymbolicLink());const file=path.join(dir,e.name);
      if(e.isDirectory())await walk(file);
      else {
        assert.ok(e.isFile());const body=await readFile(file);bytes+=body.length;
        assert.ok(body.length<=32*1024**2&&bytes<=512*1024**2);
        manifest[path.relative(dist,file)]=hash(body);assert.ok(Object.keys(manifest).length<=10000);
      }
    }
  }
  await walk(dist);
  const ordered=Object.fromEntries(Object.keys(manifest).sort().map((name)=>[name,manifest[name]]));
  assert.equal(Object.keys(manifest).length,proof.files);
  assert.equal(hash(JSON.stringify(ordered)+'\n'),proof.asset_manifest_sha256);
  const approved=scanApprovedPublicConfig(dist,proof.source_commit);
  assert.ok(approved);assert.equal(approved.pair.originSha256,hash(origin));assert.equal(approved.pair.keySha256,hash(publicKey));
  const config=JSON.parse(await readFile(path.join(dist,'family-public-config.json'),'utf8'));
  assert.equal(config.writerProfile,writerProfile);assert.equal(config.version,proof.release_id);
  return {dist,proof:{source_commit:proof.source_commit,release_id:proof.release_id,
    files:proof.files,asset_manifest_sha256:proof.asset_manifest_sha256,App_inputs_sha256:proof.App_inputs_sha256}};
}
