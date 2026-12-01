import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile,realpath,stat,writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import path from 'node:path';
import process from 'node:process';
import {fileURLToPath,URL} from 'node:url';
const root=fileURLToPath(new URL('../../..',import.meta.url)),input=process.argv[2];
assert.match(input??'',/^\/private\/tmp\/family-transport-transfer-stay-span-creation-changes-[^/]+\/change-captures-private\.json$/);
assert.equal(await realpath(input),input);const info=await stat(input);assert.equal(info.uid,process.getuid());assert.equal(info.mode&0o077,0);
const data=JSON.parse(await readFile(input,'utf8'));assert.equal(data.format,'family-stay-change-producer.v1');assert.match(data.nonce,/^[0-9a-f]{32}$/);assert.ok(data.packets.length>=25);
const hash=b=>createHash('sha256').update(b).digest('hex');for(const[name,digest]of Object.entries(data.source_sha256)){assert.ok(!path.isAbsolute(name)&&!name.split('/').includes('..'));assert.equal(hash(await readFile(path.join(root,name))),digest);}
const require=createRequire(path.join(root,'package.json')),esbuild=require('esbuild'),out=path.join(path.dirname(input),'change-contract-private.cjs');
const built=await esbuild.build({entryPoints:[path.join(root,'client/src/integrations/family/stayChangeContract.ts')],bundle:true,platform:'node',format:'cjs',target:'node24',outfile:out,metafile:true,logLevel:'silent'});
const c=require(out),schemas={command:c.stayChangeCommand,context:c.stayChangeContext,receipt:c.stayChangeReceipt,outcome:c.stayChangeOutcome,review:c.stayChangeReview,view:c.stayManagementView,review_outcome:c.stayChangeReviewOutcome,creation_review_outcome:c.stayCreationReviewOutcome};
for(const {kind,body}of data.packets){assert.ok(schemas[kind]);assert.deepEqual(schemas[kind].parse(body),body);}
const inputs={};for(const name of Object.keys(built.metafile.inputs))inputs[name]=hash(await readFile(path.resolve(name)));
await writeFile(path.join(path.dirname(input),'change-contract-proof.json'),JSON.stringify({format:'family-stay-creation-producer-consumer-proof.v1',actual_SQL_Auth_HTTP_producer:true,actual_client_validator:true,packets:data.packets.length,compiled_contract_sha256:hash(await readFile(out)),producer_payload_sha256:hash(await readFile(input)),inputs_sha256:inputs,esbuild_version:esbuild.version,website_forms_qualified:false},null,2)+'\n',{mode:0o600});
