// Compiled complete document protocol harness and product recovery -> real SDK -> owned local services.
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { createHash, createHmac } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { readFile, realpath, stat, writeFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';

const root = fileURLToPath(new URL('../../../..', import.meta.url)), client = path.join(root,'client');
const input = process.argv[2];
assert.match(input ?? '', /^\/private\/tmp\/family-transport-browser-[^/]+\/browser-fixture-private\.json$/);
assert.equal(await realpath(input),input); const info=await stat(input); assert.equal(info.uid,process.getuid()); assert.equal(info.mode & 0o077,0);
const f = JSON.parse(await readFile(input,'utf8')), output = path.dirname(input);
assert.equal(f.format,'family-transport-document-browser-fixture.v1'); assert.equal(f.schema,201); assert.match(f.nonce,/^[a-f0-9]{32}$/);
assert.match(f.api,/^http:\/\/127\.0\.0\.1:59[89][0-9][0-9]$/);
assert.ok(Number(new URL(f.api).port)>=59840 && Number(new URL(f.api).port)<=59950);
const require = createRequire(path.join(client,'package.json'));
const { build, preview } = await import(require.resolve('vite'));
const react = (await import(require.resolve('@vitejs/plugin-react'))).default;
const { chromium, expect } = require('@playwright/test');
const { rtlTextAlias, plyrSpriteAlias } = await import(path.join(client,'rtlTextAlias.js'));
const hash = (v) => createHash('sha256').update(v).digest('hex');
const sources={};
for (const name of ['client/tests/browser/transport-document/fixture.tsx','client/tests/browser/transport-document/index.html','client/tests/browser/transport-document/run.mjs',
  'supabase/tests/transport_documents_browser.py','supabase/tests/booking_creation_http.py','supabase/tests/booking_creation_http_fixture.py'])
  sources[name]=hash(await readFile(path.join(root,name)));
const files = execFileSync('git',['ls-files','--cached','--others','--exclude-standard','-z','client/src','client/public','client/*.json','client/*.js','family-backend/src','shared/src','family-shared/src','package-lock.json'],{cwd:root}).toString().split('\0').filter(Boolean);
const digest = createHash('sha256');
for (const file of files) { digest.update(file+'\0'); digest.update(await readFile(path.join(root,file))); }
const applicationInputsSha256 = digest.digest('hex');
const dist = path.join(output,'fixture-dist');
await writeFile(path.join(output,'.env.production'), 'VITE_DATA_PLANE=supabase\nVITE_SUPABASE_URL='+f.api+'\nVITE_SUPABASE_ANON_KEY='+f.anon_key+'\n',{mode:0o600});
process.chdir(client);
await build({ configFile:false, root:client, envDir:output, mode:'production', plugins:[react()],
  resolve:{alias:[rtlTextAlias,plyrSpriteAlias,{find:/^@family\/backend\/supabase\/(.+)$/,replacement:path.join(root,'family-backend/src/data/supabase/$1.ts')}]},
  define:{__TREK_UI_VERSION__:JSON.stringify(JSON.parse(await readFile(path.join(client,'package.json'),'utf8')).version),
    __FAMILY_MAPLIBRE_ONLY__:'true',__FAMILY_MEXICO_PREVIEW_TRIP__:'null',__FAMILY_HOSTED_DEVICE_RECOVERY__:'false',
    'import.meta.env.VITE_DATA_PLANE':JSON.stringify('supabase'),
    'import.meta.env.VITE_SUPABASE_URL':JSON.stringify(f.api),
    'import.meta.env.VITE_SUPABASE_ANON_KEY':JSON.stringify(f.anon_key)},
  build:{outDir:dist,emptyOutDir:false,rolldownOptions:{input:path.join(client,'tests/browser/transport-document/index.html')}} });
const server = await preview({configFile:false,root:client,envDir:output,build:{outDir:dist},preview:{host:'127.0.0.1',port:0,strictPort:true,open:false}});
const site = 'http://127.0.0.1:'+server.httpServer.address().port;
const cases = [], outside = [], errors = [], faults = [], httpFailures = [];
let browser;
const record = (profile,label) => { cases.push({profile,label,passed:true}); process.stdout.write(profile+': '+label+'\n'); };
const code = (secret) => {
  const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'; let bits='';
  for (const c of secret.toUpperCase().replace(/=+$/,'')) bits+=alphabet.indexOf(c).toString(2).padStart(5,'0');
  const bytes=Buffer.from(bits.match(/.{8}/g).map((n)=>parseInt(n,2)));
  const time=Buffer.alloc(8);time.writeBigUInt64BE(BigInt(Math.floor(Date.now()/30000)));
  const value=createHmac('sha1',bytes).update(time).digest(),offset=value.at(-1)&15;
  return String((value.readUInt32BE(offset)&0x7fffffff)%1000000).padStart(6,'0');
};
const model = (page) => page.evaluate(()=>globalThis.transportFixture.model());
const boot = async (page,c,actor,login=false) => {
  await page.goto(site+'/tests/browser/transport-document/index.html');
  await page.waitForFunction(()=>globalThis.transportFixture?.ready,undefined,{timeout:45000});
  await page.evaluate(({config,credentials})=>globalThis.transportFixture.boot(config,credentials),{
    config:c,credentials:login?{email:actor.email,password:actor.password,factor:actor.factor,code:code(actor.secret)}:undefined});
  await expect(page.getByRole('button',{name:'Edit transport',exact:true})).toBeVisible();
};
const waitRows = (page,n) => expect.poll(async()=>(await model(page)).rows.length).toBe(n);
async function openForm(page,title) {
  await page.getByRole('button',{name:'Edit transport',exact:true}).click();
  await page.getByRole('textbox',{name:'Stop 1',exact:true}).fill(title);
}
const close = (page) => page.getByRole('button',{name:'Close transport',exact:true}).click();
try {
  browser=await chromium.launch({headless:true,executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
  for (const profile of ['desktop','phone']) {
    const actor=f.actors[profile],phone=profile==='phone';
    const c={trip_id:actor.trip_id,reservation_id:actor.reservation_id,user_id:actor.id,family_id:actor.family,person_id:actor.person,phone};
    const context=await browser.newContext({viewport:phone?{width:390,height:844}:{width:1440,height:1000},isMobile:phone,hasTouch:phone,serviceWorkers:'block'});
    let failure=null,saves=0,cancels=0;
    await context.route('**/*',async(route)=>{
      const req=route.request(),u=new URL(req.url());
      if (![site,f.api].includes(u.origin)) { outside.push({profile,origin:u.origin});await route.abort('blockedbyclient');return; }
      if (u.origin===f.api && req.method()==='POST') {
        const payload=req.postDataJSON();
        if (u.pathname.endsWith('/save_family_transport_document_v1')) {
          saves++;
          if (failure==='save-block') {failure=null;faults.push({profile,kind:'save-blocked-before-send'});await route.abort('failed');return;}
          if (failure==='save-drop') {failure=null;const response=await route.fetch();assert.equal(response.status(),200);faults.push({profile,kind:'committed-response-lost'});await route.abort('failed');return;}
        }
        if (u.pathname.endsWith('/get_family_transport_document_outcome_v1') && payload.p_cancel===true) {
          cancels++;
          if (failure==='cancel-drop') {failure=null;const response=await route.fetch();assert.equal(response.status(),200);faults.push({profile,kind:'cancelled-response-lost'});await route.abort('failed');return;}
        }
      }
      await route.continue();
    });
    const page=await context.newPage();page.on('pageerror',(e)=>errors.push({profile,message:e.message}));
    const routeRow=async()=>(await model(page)).bookings.find((b)=>b.record.id===actor.reservation_id);
    const failedSave=async(title,kind)=>{
      const before=faults.length;failure=kind;await openForm(page,title);
      await page.getByRole('button',{name:'Save transport',exact:true}).click();
      await expect.poll(()=>faults.length).toBe(before+1);
      await expect(page.getByTestId('recovery-status')).toContainText('refused:');await waitRows(page,1);
      const row=(await model(page)).rows[0];await close(page);return row;
    };
    await boot(page,c,actor,true);record(profile,'real browser password/TOTP and Family bootstrap');
    const canonicalDocument=(await model(page)).reservations.find(r=>r.family_transport_document)?.family_transport_document;
    assert.ok(canonicalDocument?.document.route.legs[0].carrier.kind==='airline');assert.equal(canonicalDocument.document.route.legs[0].confirmation_code,'LEG-REF');assert.equal(canonicalDocument.document.schedule.legs[0].departure.local_time,'13:00:00.123456');record(profile,'complete reader retains catalog UUIDs, per-leg code and microsecond clock');
    const db=(await model(page)).db,ids=(await routeRow()).endpoints.map((e)=>e.id);
    await openForm(page,'Saved departure');await page.getByRole('button',{name:'Save transport',exact:true}).click();
    await expect(page.getByTestId('recovery-status')).toHaveText('saved');await waitRows(page,0);
    assert.equal((await routeRow()).endpoints[0].name,'Saved departure');assert.deepEqual((await routeRow()).endpoints.map((e)=>e.id),ids);
    record(profile,'qualified coordinator saves through actual Axios/SDK and rereads the same canonical child IDs');
    await boot(page,c,actor);assert.equal((await model(page)).db,db);assert.deepEqual((await routeRow()).endpoints.map((e)=>e.id),ids);
    record(profile,'cold page reload restores real Auth and browser IndexedDB with stable route identities');
    await openForm(page,'Unused draft');const count=saves;await page.evaluate(()=>globalThis.transportFixture.doubleSave());
    assert.equal(saves,count+1);await waitRows(page,0);await close(page);record(profile,'concurrent same-form submits join one original execution');
    const lost=await failedSave('Lost committed departure','save-drop'),sent=saves;
    await page.evaluate(()=>globalThis.transportFixture.flush());assert.equal(saves,sent);assert.deepEqual((await model(page)).rows[0].body,lost.body);
    record(profile,'lost real commit acknowledgement retains exact original and generic flush never executes it');
    await boot(page,c,actor);await page.getByRole('button',{name:'Resolve original transport',exact:true}).click();
    await page.getByRole('button',{name:'Check retained booking save',exact:true}).click();await waitRows(page,0);
    await expect(page.getByRole('region',{name:'Retained booking recovery'})).toHaveCount(0);
    assert.equal(saves,sent);assert.equal((await routeRow()).endpoints[0].name,'Lost committed departure');
    record(profile,'cold product recovery Check settles real lost commit without another route save');
    const pending=await failedSave('Cancelled departure','save-block'),beforeSaves=saves,beforeCancels=cancels;
    await page.getByRole('button',{name:'Resolve original transport',exact:true}).click();
    await page.getByRole('button',{name:'Check retained booking save',exact:true}).click();
    await expect(page.getByRole('status').filter({hasText:'original save is still unresolved'})).toBeVisible();
    assert.equal(saves,beforeSaves);assert.equal(cancels,beforeCancels);assert.deepEqual((await model(page)).rows[0],pending);
    record(profile,'product discovery and unknown Check leave original untouched');
    await page.getByRole('button',{name:'Cancel original booking save…',exact:true}).click();
    await expect(page.getByRole('group',{name:'Confirm cancellation of original save'})).toBeVisible();
    await page.screenshot({path:path.join(output,profile+'-route-recovery.png'),fullPage:true});
    await page.getByRole('button',{name:'Keep original save',exact:true}).click();assert.equal(cancels,beforeCancels);
    record(profile,'product cancellation requires second confirmation and dismissal sends nothing');
    await page.getByRole('button',{name:'Cancel original booking save…',exact:true}).click();failure='cancel-drop';
    await page.getByRole('button',{name:'Confirm cancellation',exact:true}).click();
    await expect(page.getByRole('button',{name:'Retry original cancellation',exact:true})).toBeVisible();
    assert.deepEqual((await model(page)).rows[0],pending);
    assert.equal((await model(page)).journal.familyBookingCreationArchive.transport_document.find((e)=>e.id===pending.id).state,'pending');
    record(profile,'lost real cancellation response preserves queue row and durable original decision');
    await boot(page,c,actor);await page.getByRole('button',{name:'Resolve original transport',exact:true}).click();
    await page.getByRole('button',{name:'Retry original cancellation',exact:true}).click();await waitRows(page,0);
    await expect(page.getByRole('region',{name:'Retained booking recovery'})).toHaveCount(0);
    assert.equal(saves,beforeSaves);assert.deepEqual((await model(page)).journal.familyBookingCreationArchive.transport_document.find((e)=>e.id===pending.id).row,pending);
    record(profile,'cold product recovery repeats only original cancellation with preserved original');
    const journal=(await model(page)).journal;await page.evaluate(()=>globalThis.transportFixture.cleanupCaches());
    assert.deepEqual((await model(page)).journal,journal);
    assert.ok((await page.evaluate(()=>globalThis.transportFixture.exported())).includes('family.transport-document-intent.v1'));
    record(profile,'real cache cleanup and export preserve shared booking/transport journal');
    const other=await context.newPage();other.on('pageerror',(e)=>errors.push({profile,message:e.message}));await boot(other,c,actor);
    await failedSave('Two-tab original','save-block');
    await Promise.all([page.evaluate(()=>globalThis.transportFixture.prepare()),other.evaluate(()=>globalThis.transportFixture.prepare())]);
    const terminal=await Promise.all([page.evaluate(()=>globalThis.transportFixture.prepared('retry')),other.evaluate(()=>globalThis.transportFixture.prepared('cancel'))]);
    assert.equal(terminal[0],terminal[1]);assert.ok(['committed','cancelled'].includes(terminal[0]));await waitRows(page,0);
    record(profile,'two real tabs serialize original retry/cancel through Web Locks');await other.close();
    const prior=await failedSave('Earlier sign-in','save-block'),priorJournal=(await model(page)).journal;
    await page.evaluate(()=>globalThis.transportFixture.signOut());await boot(page,c,actor,true);
    assert.deepEqual((await model(page)).journal,priorJournal);assert.deepEqual((await model(page)).rows[0],prior);
    await page.getByRole('button',{name:'retry retained transport',exact:true}).click();
    await expect(page.getByTestId('recovery-status')).toContainText('earlier sign-in');assert.deepEqual((await model(page)).rows[0],prior);
    record(profile,'real global sign-out preserves original and successor session cannot execute it');
    await page.getByRole('button',{name:'cancel retained transport',exact:true}).click();
    await expect(page.getByTestId('recovery-status')).toHaveText('cancelled');await waitRows(page,0);
    record(profile,'successor real sign-in may cancel actor-owned original');
    await page.evaluate(()=>globalThis.transportFixture.signOut());await context.close();
  }
  assert.deepEqual(outside,[]);assert.deepEqual(errors,[]);
  const artifacts={};
  async function hashes(dir,prefix='') {for (const e of await readdir(dir,{withFileTypes:true})) {const file=path.join(dir,e.name),key=path.join(prefix,e.name);if(e.isDirectory())await hashes(file,key);else artifacts[key]=hash(await readFile(file));}}
  await hashes(dist);
  for (const [name,digest] of Object.entries(sources)) assert.equal(hash(await readFile(path.join(root,name))),digest,'Fixture source changed during verification');
  const finalDigest=createHash('sha256');
  for (const file of files) { finalDigest.update(file+'\0'); finalDigest.update(await readFile(path.join(root,file))); }
  assert.equal(finalDigest.digest('hex'),applicationInputsSha256,'Application source changed during browser verification');
  const proof={format:'family-transport-document-real-browser-proof.v1',passed:cases.length,failed:0,skipped:0,cases,faults,unexpected_origins:outside,unhandled_errors:errors,
    desktop_phone_viewports:true,actual_full_transport_forms:false,real_Auth_PostgREST:true,synthetic_SDK_responses:false,real_IndexedDB:true,real_Web_Locks:true,
    product_Trip_recovery_UI_exercised:true,service_worker_exercised:false,default_App_bootstrap_exercised:false,production_controls_enabled:false,hosted_mutations:0,
    application_inputs_sha256:applicationInputsSha256,fixture_source_sha256:sources,compiled_artifact_sha256:artifacts};
  await writeFile(path.join(output,'browser-proof.json'),JSON.stringify(proof,null,2)+'\n',{mode:0o600});
} catch(error) {await writeFile(path.join(output,'browser-failure-private.json'),JSON.stringify({cases,errors,outside,faults,httpFailures,message:error.message},null,2)+'\n',{mode:0o600});throw error;}
finally {if(browser)await browser.close();await server.close();}
