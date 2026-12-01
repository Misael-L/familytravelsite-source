// Actual owned SQL/Auth snapshots, including the same JSON encoding used by the export worker.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile,realpath,stat,writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import path from 'node:path';
import process from 'node:process';
import {fileURLToPath,URL} from 'node:url';
const root=fileURLToPath(new URL('../../..',import.meta.url)),input=process.argv[2];
assert.match(input??'',/^\/private\/tmp\/family-transport-transfer-[^/]+\/read-captures-private\.json$/);
assert.equal(await realpath(input),input);const info=await stat(input);assert.equal(info.uid,process.getuid());assert.equal(info.mode&0o077,0);
const data=JSON.parse(await readFile(input,'utf8'));assert.equal(data.format,'family-transport-transfer-local-producer.v1');assert.match(data.nonce,/^[0-9a-f]{32}$/);assert.ok(data.packets.length>=100);
const hash=b=>createHash('sha256').update(b).digest('hex');
for(const [name,digest]of Object.entries(data.source_sha256)){assert.ok(!path.isAbsolute(name)&&!name.split('/').includes('..'));assert.equal(hash(await readFile(path.join(root,name))),digest);}
const require=createRequire(path.join(root,'package.json')),esbuild=require('esbuild'),out=path.join(path.dirname(input),'transfer-contract-private.cjs');
const names=['transportConversionContract','transportConversionOperations','transportConversionRead','transportTransferContract','transportTransferRead'];
const contents=names.map(n=>'export * from '+JSON.stringify(path.join(root,'client/src/integrations/family',n+'.ts'))+';').join('\n');
const built=await esbuild.build({stdin:{contents,resolveDir:root,sourcefile:'owned-transfer-contract-entry.ts'},bundle:true,platform:'node',format:'cjs',target:'node24',outfile:out,metafile:true,logLevel:'silent'});
const c=require(out),schemas={state:c.transportConversionState,snapshot:c.transportLegacySnapshot,observation:c.transportConversionObservation,command:c.transportConversionCommand,context:c.transportConversionContext,receipt:c.transportConversionReceipt,outcome:c.transportConversionOutcome,view:c.transportConversionBookingView,view3:c.transportTransferBookingView};
let exportArtifacts=0,portableRows=0;
for(const {kind,body}of data.packets){
 if(kind==='export'){
  const snapshot=body.snapshot,bytes=new TextEncoder().encode(JSON.stringify(snapshot));assert.ok(bytes.byteLength<=8388608);
  const artifact=JSON.parse(new TextDecoder().decode(bytes)),trips=new Set(artifact.tables.trips.map(t=>t.id)),originals=artifact.tables.transport_conversion_provenance;
  for(const name of ['trip_reservation_schedules','trip_reservation_leg_events','transport_conversion_provenance','transport_copy_provenance'])assert.equal(body.row_counts[name],artifact.tables[name].length);
  for(const p of originals){assert.ok(trips.has(p.trip_id));assert.deepEqual(await c.checkedTransportConversionExport(p),p);portableRows++;}
  for(const p of artifact.tables.transport_copy_provenance){assert.deepEqual(c.transportCopyExport.parse(p),p);assert.ok(trips.has(p.trip_id));if(p.original){assert.ok(trips.has(p.original.trip_id));assert.ok(originals.some(o=>o.trip_id===p.original.trip_id&&o.reservation_id===p.original.reservation_id));}}
  exportArtifacts++;continue;
 }
 assert.ok(schemas[kind]);assert.deepEqual(schemas[kind].parse(body),body);
 if(kind==='context')assert.deepEqual(await c.checkedTransportConversionContext(body),body);
 if(kind==='state')assert.deepEqual(await c.checkedTransportConversionState(body),body);
 if(kind==='view')await c.checkedTransportConversionBookingView(body);
 if(kind==='view3'){const v=await c.checkedTransportTransferBookingView(body);assert.deepEqual(v.packet,body.booking_view);for(const o of body.copy_origins)assert.deepEqual(v.origins.get(o.reservation_id),o);}
}
const inputs={};for(const name of Object.keys(built.metafile.inputs)){if(name==='owned-transfer-contract-entry.ts')continue;inputs[name]=hash(await readFile(path.resolve(name)));}
await writeFile(path.join(path.dirname(input),'contract-proof.json'),JSON.stringify({format:'family-transport-transfer-producer-consumer-proof.v1',actual_Auth_HTTP_SQL_producer:true,actual_client_validator:true,
 facts_preserved:true,portable_text_digests_verified_after_worker_serialization:true,export_artifacts:exportArtifacts,portable_rows:portableRows,packets:data.packets.length,packet_kinds:Object.fromEntries([...new Set(data.packets.map(p=>p.kind))].map(k=>[k,data.packets.filter(p=>p.kind===k).length])),compiled_contract_sha256:hash(await readFile(out)),producer_payload_sha256:hash(await readFile(input)),inputs_sha256:inputs,
 esbuild_version:esbuild.version,primary_website_qualified:false,live_worker_storage_qualified:false},null,2)+'\n',{mode:0o600});
