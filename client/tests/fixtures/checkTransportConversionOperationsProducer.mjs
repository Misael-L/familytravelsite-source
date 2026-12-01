// Bind actual local Auth/REST conversions and coherent reads to current client contracts.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile,realpath,stat,writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import path from 'node:path';
import process from 'node:process';
import {fileURLToPath,URL} from 'node:url';
const root=fileURLToPath(new URL('../../..',import.meta.url)),input=process.argv[2];
assert.match(input??'',/^\/private\/tmp\/family-transport-conversion-operations-[^/]+\/read-captures-private\.json$/);
assert.equal(await realpath(input),input);const info=await stat(input);assert.equal(info.uid,process.getuid());assert.equal(info.mode&0o077,0);
const data=JSON.parse(await readFile(input,'utf8'));assert.equal(data.format,'family-transport-conversion-operations-local-producer.v1');assert.match(data.nonce,/^[0-9a-f]{32}$/);assert.ok(data.packets.length>=50);
const hash=b=>createHash('sha256').update(b).digest('hex');
for(const [name,digest]of Object.entries(data.source_sha256)){assert.ok(!path.isAbsolute(name)&&!name.split('/').includes('..'));assert.equal(hash(await readFile(path.join(root,name))),digest);}
const require=createRequire(path.join(root,'package.json')),esbuild=require('esbuild'),out=path.join(path.dirname(input),'conversion-operations-contract-private.cjs');
const names=['transportConversionContract','transportConversionOperations','transportConversionRead'];
const contents=names.map(n=>'export * from '+JSON.stringify(path.join(root,'client/src/integrations/family',n+'.ts'))+';').join('\n');
const built=await esbuild.build({stdin:{contents,resolveDir:root,sourcefile:'owned-conversion-contract-entry.ts'},bundle:true,platform:'node',format:'cjs',target:'node24',outfile:out,metafile:true,logLevel:'silent'});
const c=require(out),schemas={state:c.transportConversionState,snapshot:c.transportLegacySnapshot,observation:c.transportConversionObservation,command:c.transportConversionCommand,context:c.transportConversionContext,receipt:c.transportConversionReceipt,outcome:c.transportConversionOutcome,view:c.transportConversionBookingView};
for(const {kind,body}of data.packets){assert.ok(schemas[kind]);assert.deepEqual(schemas[kind].parse(body),body);
 if(kind==='context')assert.deepEqual(await c.checkedTransportConversionContext(body),body);
 if(kind==='state')assert.deepEqual(await c.checkedTransportConversionState(body),body);
 if(kind==='view'){const checked=await c.checkedTransportConversionBookingView(body);assert.deepEqual(checked.packet,body.booking_view);for(const original of body.conversions)assert.deepEqual(checked.conversions.get(original.reservation_id),original);}}
const inputs={};for(const name of Object.keys(built.metafile.inputs)){if(name==='owned-conversion-contract-entry.ts')continue;inputs[name]=hash(await readFile(path.resolve(name)));}
await writeFile(path.join(path.dirname(input),'contract-proof.json'),JSON.stringify({format:'family-observed-transport-conversion-producer-consumer-proof.v1',actual_Auth_HTTP_SQL_producer:true,actual_client_validator:true,
 facts_preserved:true,exact_original_text_digests_verified:true,packets:data.packets.length,packet_kinds:Object.fromEntries([...new Set(data.packets.map(p=>p.kind))].map(k=>[k,data.packets.filter(p=>p.kind===k).length])),compiled_contract_sha256:hash(await readFile(out)),producer_payload_sha256:hash(await readFile(input)),inputs_sha256:inputs,
 esbuild_version:esbuild.version,primary_website_qualified:false,copy_export_qualified:false},null,2)+'\n',{mode:0o600});
