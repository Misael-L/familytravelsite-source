// Local qualification only: compile the actual contract and parse synthetic SQL-produced states.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { readFile, realpath, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';
const root = fileURLToPath(new URL('../../..', import.meta.url));
const input = process.argv[2];
assert.match(input ?? '', /^\/private\/tmp\/family-transport-document-[^/]+\/producer-states-private\.json$/);
assert.equal(await realpath(input), input);
const info = await stat(input); assert.equal(info.uid, process.getuid()); assert.equal(info.mode & 0o077, 0);
const data = JSON.parse(await readFile(input, 'utf8'));
assert.equal(data.format, 'family-transport-document-local-producer.v1');
assert.match(data.nonce, /^[a-f0-9]{32}$/); assert.ok(data.states.length >= 10);
const hash = v => createHash('sha256').update(v).digest('hex');
for (const [name, digest] of Object.entries(data.source_sha256)) {
  assert.ok(!path.isAbsolute(name) && !name.split('/').includes('..'));
  assert.equal(hash(await readFile(path.join(root, name))), digest);
}
const require = createRequire(path.join(root, 'package.json'));
const esbuild = require('esbuild');
const out = path.join(path.dirname(input), 'document-contract-private.cjs');
const built = await esbuild.build({ entryPoints: [path.join(root, 'client/src/integrations/family/transportDocumentContract.ts')],
  bundle: true, platform: 'node', format: 'cjs', target: 'node24', outfile: out, metafile: true, logLevel: 'silent' });
const { transportDocumentState } = require(out);
for (const capture of data.states) {
  const parsed = transportDocumentState.parse(capture.state);
  assert.equal(parsed.trip_id, capture.trip_id);
  assert.equal(parsed.document.reservation_id, capture.reservation_id);
  assert.deepEqual(parsed, capture.state);
}
const inputs = {};
for (const name of Object.keys(built.metafile.inputs)) inputs[name] = hash(await readFile(path.resolve(name)));
const proof = { format: 'family-transport-document-producer-consumer-proof.v1', states: data.states.length,
  actual_SQL_producer: true, actual_client_contract: true, scope_matched: true, facts_preserved: true,
  native_browser_or_public_writer_qualified: false, esbuild_version: esbuild.version,
  producer_payload_sha256: hash(await readFile(input)), compiled_contract_sha256: hash(await readFile(out)), inputs_sha256: inputs };
await writeFile(path.join(path.dirname(input), 'contract-proof.json'), JSON.stringify(proof, null, 2) + '\n', { mode: 0o600 });
process.stdout.write(JSON.stringify({ states: proof.states, scope_matched: true, facts_preserved: true }) + '\n');
