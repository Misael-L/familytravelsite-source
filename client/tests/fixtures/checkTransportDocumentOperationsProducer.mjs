// Local qualification only: parse actual owned Auth/HTTP messages with the shipped contract.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { readFile, realpath, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';
const root = fileURLToPath(new URL('../../..', import.meta.url));
const input = process.argv[2];
assert.match(input ?? '', /^\/private\/tmp\/family-transport-document-operations-[^/]+\/operation-captures-private\.json$/);
assert.equal(await realpath(input), input);
const info = await stat(input); assert.equal(info.uid, process.getuid()); assert.equal(info.mode & 0o077, 0);
const data = JSON.parse(await readFile(input, 'utf8'));
assert.equal(data.format, 'family-transport-document-operations-local-producer.v1');
assert.match(data.nonce, /^[a-f0-9]{32}$/); assert.ok(data.captures.length >= 50);
const hash = v => createHash('sha256').update(v).digest('hex');
for (const [name, digest] of Object.entries(data.source_sha256)) {
  assert.ok(!path.isAbsolute(name) && !name.split('/').includes('..'));
  assert.equal(hash(await readFile(path.join(root, name))), digest);
}
const require = createRequire(path.join(root, 'package.json'));
const esbuild = require('esbuild');
const out = path.join(path.dirname(input), 'operation-contract-private.cjs');
const built = await esbuild.build({ entryPoints: [path.join(root, 'client/src/integrations/family/transportDocumentOperations.ts')],
  bundle: true, platform: 'node', format: 'cjs', target: 'node24', outfile: out, metafile: true, logLevel: 'silent' });
const contracts = require(out);
const schemas = {command:contracts.transportDocumentCommand, context:contracts.transportDocumentContext,
  receipt:contracts.transportDocumentReceipt, outcome:contracts.transportDocumentOutcome};
const counts = {};
for (const capture of data.captures) {
  assert.ok(Object.hasOwn(schemas, capture.kind));
  const parsed = schemas[capture.kind].parse(capture.body);
  assert.equal(parsed.scope?.trip_id ?? parsed.trip_id, capture.trip_id);
  assert.deepEqual(parsed, capture.body);
  counts[capture.kind]=(counts[capture.kind]??0)+1;
}
for (const key of Object.keys(schemas)) assert.ok(counts[key] > 0);
const inputs = {};
for (const name of Object.keys(built.metafile.inputs)) inputs[name] = hash(await readFile(path.resolve(name)));
await writeFile(path.join(path.dirname(input), 'contract-proof.json'), JSON.stringify({
  format:'family-transport-document-operations-producer-consumer-proof.v1',actual_Auth_HTTP_producer:true,
  actual_client_contract:true,scope_matched:true,facts_preserved:true,counts,
  native_browser_or_retained_queue_qualified:false,esbuild_version:esbuild.version,
  producer_payload_sha256:hash(await readFile(input)),compiled_contract_sha256:hash(await readFile(out)),inputs_sha256:inputs,
},null,2)+'\n',{mode:0o600});
