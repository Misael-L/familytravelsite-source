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
assert.match(input ?? '', /^\/private\/tmp\/family-stay-browser-[^/]+\/browser-fixture-private\.json$/);
assert.equal(await realpath(input),input); const info=await stat(input); assert.equal(info.uid,process.getuid()); assert.equal(info.mode & 0o077,0);
const f = JSON.parse(await readFile(input,'utf8')), output = path.dirname(input);
assert.equal(f.format,'family-stay-management-browser-fixture.v1'); assert.equal(f.schema,207); assert.match(f.nonce,/^[a-f0-9]{32}$/);
assert.match(f.api,/^http:\/\/127\.0\.0\.1:59[89][0-9][0-9]$/);
assert.ok(Number(new URL(f.api).port)>=59840 && Number(new URL(f.api).port)<=59950);
const require = createRequire(path.join(client,'package.json'));
const { build, preview } = await import(require.resolve('vite'));
const react = (await import(require.resolve('@vitejs/plugin-react'))).default;
const { chromium, expect } = require('@playwright/test');
const { rtlTextAlias, plyrSpriteAlias } = await import(path.join(client,'rtlTextAlias.js'));
const hash = (v) => createHash('sha256').update(v).digest('hex');
const sources={};
for (const name of ['client/tests/browser/stay-management/fixture.tsx','client/tests/browser/stay-management/index.html','client/tests/browser/stay-management/run.mjs',
  'supabase/tests/stay_management_browser.py','supabase/tests/booking_creation_http.py','supabase/tests/booking_creation_http_fixture.py'])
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
  build:{outDir:dist,emptyOutDir:false,rolldownOptions:{input:path.join(client,'tests/browser/stay-management/index.html')}} });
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
const invoke = (page, method, ...args) => page.evaluate(async ({method,args}) => globalThis.stayFixture[method](...args), {method,args});
const model = (page) => invoke(page,'model');
const createdStays=[], independentBookings=[];
const login = (actor) => ({email:actor.email,password:actor.password,factor:actor.factor,code:code(actor.secret)});
const boot = async (page,config,actor,signin=false) => {
  await page.goto(site+'/tests/browser/stay-management/index.html');
  await page.waitForFunction(()=>globalThis.stayFixture?.ready,undefined,{timeout:45000});
  await invoke(page,'boot',config,signin?login(actor):undefined);
};
try {
  browser=await chromium.launch({headless:true,executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
  for(const profile of ['desktop','phone']) {
    const actor=f.actors[profile], config={...actor.config,user_id:actor.id,family_id:actor.family,person_id:actor.person};
    const context=await browser.newContext({viewport:profile==='phone'?{width:390,height:844}:{width:1440,height:1000},
      isMobile:profile==='phone',hasTouch:profile==='phone',serviceWorkers:'block'});
    let failure=null,saves=0;
    await context.route('**/*',async(route)=>{
      const req=route.request(),u=new URL(req.url());
      if(![site,f.api].includes(u.origin)){outside.push({profile,origin:u.origin});await route.abort('blockedbyclient');return;}
      if(u.origin===f.api&&req.method()==='POST'){
        const payload=req.postDataJSON();
        if(u.pathname.endsWith('/create_family_stay_companions_v1')){
          saves++;
          if(failure==='save-block'){failure=null;faults.push({profile,kind:'stay-blocked-before-send'});await route.abort('failed');return;}
          if(failure==='save-drop'){failure=null;const response=await route.fetch();assert.equal(response.status(),200);
            faults.push({profile,kind:'stay-response-lost'});await route.abort('failed');return;}
        }
        if(u.pathname.endsWith('/get_family_stay_creation_outcome_v1')&&payload.p_cancel===true&&failure==='cancel-drop'){
          failure=null;const response=await route.fetch();assert.equal(response.status(),200);
          faults.push({profile,kind:'cancellation-response-lost'});await route.abort('failed');return;
        }
      }
      await route.continue();
    });
    const page=await context.newPage();page.on('pageerror',error=>errors.push({profile,message:error.message}));
    await boot(page,config,actor,true);record(profile,'actual password/TOTP and Family sign-in');
    assert.equal((await model(page)).locks,true);record(profile,'real IndexedDB account database and Web Locks');
    const first=await invoke(page,'prepare',true);assert.equal(await invoke(page,'submit'),'committed');createdStays.push(first);
    let state=(await model(page)).current, row=state.stays.find(s=>s.calendar.stay_id===first);
    assert.equal(row.calendar.dates.kind,'trip_days');assert.equal(row.calendar.dates.arrival.civil_day,null);
    assert.equal(row.booking.dates.start_date,'2028-05-01');assert.equal(row.fields.notes,'Separate stay note');
    assert.equal(row.booking.record.notes,'Separate hotel note');independentBookings.push(row.booking.record);
    record(profile,'undated stay creation preserves independent hotel dates and notes');
    assert.equal(await invoke(page,'change','save'),'committed');row=(await model(page)).current.stays.find(s=>s.calendar.stay_id===first);
    assert.equal(row.booking,null);assert.equal(row.fields.notes,'Edited stay only');record(profile,'observed edit and explicit hotel unlink');
    assert.equal(await invoke(page,'change','trash'),'committed');state=(await model(page)).current;
    assert.ok(state.trash.items.some(s=>s.state.calendar.stay_id===first));record(profile,'coherent confirmed Trash read');
    assert.equal(await invoke(page,'change','restore'),'committed');state=(await model(page)).current;
    assert.ok(state.stays.some(s=>s.calendar.stay_id===first));record(profile,'restore keeps stable stay and numbered-day identities');
    assert.equal(await invoke(page,'change','save','propose'),'proposed');state=(await model(page)).current;
    assert.equal(state.stays.find(s=>s.calendar.stay_id===first).fields.notes,'Edited stay only');
    assert.equal(state.change_proposals.find(s=>s.status==='proposed').intent.payload.target.notes,'Proposed stay note');
    record(profile,'proposed changes remain separate from published stays');
    assert.equal(await invoke(page,'review','review_change',false),'committed');record(profile,'change review binds reviewer operation and original author acknowledgement');
    const second=await invoke(page,'prepare',true);assert.equal(await invoke(page,'submit','propose'),'proposed');
    assert.ok(!(await model(page)).current.stays.some(s=>s.calendar.stay_id===second));
    assert.equal(await invoke(page,'review','review_creation',true),'committed');createdStays.push(second);
    assert.ok((await model(page)).current.stays.some(s=>s.calendar.stay_id===second));record(profile,'whole creation proposal publishes only after Family approval');
    const lost=await invoke(page,'prepare',false);failure='save-drop';await assert.rejects(()=>invoke(page,'submit'));
    let original=(await model(page)).rows[0];assert.ok(original);record(profile,'lost committed reply retains complete original before dispatch');
    await invoke(page,'flush');assert.deepEqual((await model(page)).rows[0].body,original.body);record(profile,'generic replay leaves the new namespace opaque');
    const before=saves;await boot(page,config,actor);assert.equal(await invoke(page,'recover','retry'),'committed');
    assert.equal(saves,before);assert.equal((await model(page)).rows.length,0);createdStays.push(lost);
    assert.deepEqual((await model(page)).archive.find(e=>e.id===original.id).row,original);record(profile,'cold reload recovers lost commit without resending or rebasing');
    await invoke(page,'prepare',false);failure='save-block';await assert.rejects(()=>invoke(page,'submit'));
    original=(await model(page)).rows[0];assert.ok(original);
    const exported=await invoke(page,'export');assert.ok(exported.rows.some(r=>r.id===original.id));
    await assert.rejects(()=>invoke(page,'cleanup'));record(profile,'cleanup refuses unresolved originals and export preserves them');
    await boot(page,config,actor,true);assert.equal(await invoke(page,'recover','check'),'unknown');
    await assert.rejects(()=>invoke(page,'recover','retry'));record(profile,'successor sign-in checks but cannot send an earlier original');
    failure='cancel-drop';await assert.rejects(()=>invoke(page,'recover','cancel'));
    assert.equal((await model(page)).archive.find(e=>e.id===original.id).state,'pending');
    await boot(page,config,actor);const sends=saves;assert.equal(await invoke(page,'recover','retry'),'cancelled');assert.equal(saves,sends);
    assert.equal((await model(page)).rows.length,0);record(profile,'lost cancellation finishes after reload without creating a stay');
    const joined=await invoke(page,'prepare',false), count=saves;
    assert.deepEqual(await invoke(page,'joined'),['committed','committed']);assert.equal(saves,count+1);createdStays.push(joined);
    record(profile,'joined submissions dispatch one complete original');
    assert.deepEqual((await model(page)).nativeStays,[]);record(profile,'receipts never become optimistic native planner rows');
    await invoke(page,'prepare',false);await invoke(page,'close');await assert.rejects(()=>invoke(page,'submit'));
    assert.equal((await model(page)).rows.length,0);record(profile,'closed form cannot retain or send new intent');
    await context.close();
  }
  assert.equal(outside.length,0);assert.equal(errors.length,0);assert.equal(faults.length,6);
  const compiled={};for(const name of await readdir(dist,{recursive:true}))if(typeof name==='string'&&name.endsWith('.js'))compiled[name]=hash(await readFile(path.join(dist,name)));
  const currentDigest=createHash('sha256'),inputHashes={};for(const file of files){const data=await readFile(path.join(root,file));currentDigest.update(file+'\0');currentDigest.update(data);inputHashes[file]=hash(data);}
  assert.equal(currentDigest.digest('hex'),applicationInputsSha256);
  await writeFile(path.join(output,'verified-application-inputs-private.json'),JSON.stringify(inputHashes));
  const proof={format:'family-stay-website-browser-proof.v1',passed:cases.length,failed:0,skipped:0,cases,
    real_Auth_PostgREST:true,real_IndexedDB:true,real_Web_Locks:true,product_forms_qualified:false,default_App_qualified:false,
    real_browser:'Google Chrome',profiles:['desktop','phone'],faults,unexpected_origins:outside,uncaught_errors:errors,
    source_sha256:sources,application_inputs_sha256:applicationInputsSha256,compiled_artifacts_sha256:compiled,
    created_stays:createdStays,independent_bookings:independentBookings,hosted_mutations:0};
  await writeFile(path.join(output,'browser-proof.json'),JSON.stringify(proof,null,2)+'\n');
  process.stdout.write(JSON.stringify({passed:cases.length,failed:0,skipped:0,hosted_mutations:0})+'\n');
} finally {
  await browser?.close();await new Promise(resolve=>server.httpServer.close(resolve));
}
