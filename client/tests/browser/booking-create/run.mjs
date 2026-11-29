// Compiled actual native forms -> actual SDK -> owned loopback GoTrue/PostgREST.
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
assert.match(input ?? '', /^\/private\/tmp\/family-booking-browser-[^/]+\/browser-fixture-private\.json$/);
assert.equal(await realpath(input),input); assert.equal((await stat(input)).mode & 0o077,0);
const f = JSON.parse(await readFile(input,'utf8')), output = path.dirname(input);
assert.equal(f.format,'family-booking-browser-fixture.v1'); assert.equal(f.schema,194); assert.match(f.nonce,/^[a-f0-9]{32}$/);
assert.match(f.api,/^http:\/\/127\.0\.0\.1:59[89][0-9][0-9]$/);
assert.ok(Number(new URL(f.api).port)>=59840 && Number(new URL(f.api).port)<=59950);
const require = createRequire(path.join(client,'package.json'));
const { build, preview } = await import(require.resolve('vite'));
const react = (await import(require.resolve('@vitejs/plugin-react'))).default;
const { chromium, expect } = require('@playwright/test');
const { rtlTextAlias, plyrSpriteAlias } = await import(path.join(client,'rtlTextAlias.js'));
const hash = (v) => createHash('sha256').update(v).digest('hex');
const sources={};
for (const name of ['client/tests/browser/booking-create/fixture.tsx','client/tests/browser/booking-create/index.html','client/tests/browser/booking-create/run.mjs',
  'supabase/tests/booking_creation_browser.py','supabase/tests/booking_creation_http.py','supabase/tests/booking_creation_http_fixture.py'])
  sources[name]=hash(await readFile(path.join(root,name)));
const files = execFileSync('git',['ls-files','-z','client/src','client/public','client/*.json','client/*.js','family-backend/src','shared/src','family-shared/src','package-lock.json'],{cwd:root}).toString().split('\0').filter(Boolean);
const digest = createHash('sha256');
for (const file of files) { digest.update(file+'\0'); digest.update(await readFile(path.join(root,file))); }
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
  build:{outDir:dist,emptyOutDir:false,rolldownOptions:{input:path.join(client,'tests/browser/booking-create/index.html')}} });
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
const model = (page) => page.evaluate(()=>globalThis.bookingFixture.model());
const boot = async (page,c,actor,login=false) => {
  await page.goto(site+'/tests/browser/booking-create/index.html');
  await page.waitForFunction(()=>globalThis.bookingFixture?.ready,undefined,{timeout:45000});
  await page.evaluate(({config,credentials})=>globalThis.bookingFixture.boot(config,credentials),{
    config:c,credentials:login?{email:actor.email,password:actor.password,factor:actor.factor,code:code(actor.secret)}:undefined});
  await expect(page.getByRole('button',{name:'New booking',exact:true})).toBeVisible();
};
const titleField = (page) => page.getByPlaceholder('e.g. Lufthansa LH123, Hotel Adlon, ...');
async function openForm(page,title) {
  await page.getByRole('button',{name:'New booking',exact:true}).click();
  await titleField(page).fill(title);
}
const submit = (page) => page.getByRole('button',{name:'Add',exact:true}).click();
const close = (page) => page.getByRole('button',{name:'Cancel',exact:true}).click();
const waitRows = (page,n) => expect.poll(async()=>(await model(page)).rows.length).toBe(n);
const waitClosed = (page) => expect(titleField(page)).toHaveCount(0);
try {
  browser=await chromium.launch({headless:true,executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
  for (const profile of ['desktop','phone']) {
    const actor=f.actors[profile],phone=profile==='phone';
    const c={trip_id:actor.trip_id,user_id:actor.id,family_id:actor.family,person_id:actor.person,phone};
    const context=await browser.newContext({viewport:phone?{width:390,height:844}:{width:1440,height:1000},isMobile:phone,hasTouch:phone,serviceWorkers:'block'});
    let failure=null,creates=0,cancels=0;
    await context.route('**/*',async(route)=>{
      const req=route.request(),u=new URL(req.url());
      if (![site,f.api].includes(u.origin)) {outside.push(u.origin+u.pathname);await route.abort();return;}
      if (u.origin===f.api && req.method()==='POST' && u.pathname.startsWith('/rest/v1/rpc/')) {
        const payload=req.postDataJSON();
        if (u.pathname.endsWith('/get_family_booking_creation_outcome_v1') && payload.p_cancel===true) cancels++;
        if (u.pathname.endsWith('/create_family_booking_v1')) {
          creates++;
          if (failure==='create-block') { failure=null;faults.push({profile,kind:'request-blocked-before-send'});await route.abort('failed');return; }
          if (failure==='create-drop') {
            failure=null;const response=await route.fetch();assert.equal(response.status(),200);
            faults.push({profile,kind:'committed-response-lost'});await route.abort('failed');return;
          }
        }
        if (failure==='cancel-drop' && u.pathname.endsWith('/get_family_booking_creation_outcome_v1') && payload.p_cancel===true) {
          failure=null;const response=await route.fetch();assert.equal(response.status(),200);
          faults.push({profile,kind:'cancelled-response-lost'});await route.abort('failed');return;
        }
      }
      await route.continue();
    });
    const page=await context.newPage();page.on('pageerror',(e)=>errors.push({profile,message:e.message}));
    page.on('response',async(response)=>{
      const u=new URL(response.url());
      if (u.origin!==f.api || response.status()<400) return;
      let code=null;
      try { const body=await response.json();if(typeof body.code==='string' && /^[a-zA-Z0-9_-]{1,80}$/.test(body.code)) code=body.code; } catch { /* Diagnostic metadata only. */ }
      httpFailures.push({profile,path:u.pathname,status:response.status(),code});
    });
    const failedSave = async (title,kind) => {
      const count=faults.length;
      failure=kind;await openForm(page,title);await submit(page);await waitRows(page,1);
      // Retention precedes execution. Do not close/abort before the intended HTTP fault actually happened.
      await expect.poll(()=>faults.length).toBe(count+1);
      assert.equal(failure,null);
      await expect(page.getByRole('button',{name:'Add',exact:true})).toBeEnabled();
      const row=(await model(page)).rows[0];await close(page);return row;
    };
    await boot(page,c,actor,true); record(profile,'real browser password/TOTP sign-in and Family bootstrap');
    const db=(await model(page)).db;
    const first='Normal booking '+profile;
    await openForm(page,first);await submit(page);await waitClosed(page);await waitRows(page,0);
    const original=(await model(page)).bookings.find((b)=>b.title===first);assert.ok(original);
    assert.equal(creates,1);record(profile,'actual native form creates an untimed booking and canonical reread supplies its row');
    await boot(page,c,actor);assert.equal((await model(page)).db,db);
    assert.equal((await model(page)).bookings.find((b)=>b.title===first).id,original.id);
    record(profile,'cold page reload restores real Auth session and identical canonical booking ID');
    const lost='Lost reply '+profile;
    const retained=await failedSave(lost,'create-drop');
    const sent=creates;await page.evaluate(()=>globalThis.bookingFixture.flush());assert.equal(creates,sent);
    assert.deepEqual((await model(page)).rows[0].body,retained.body);
    record(profile,'lost committed HTTP response retains the exact intent and generic flush never replays it');
    await boot(page,c,actor);await page.getByRole('button',{name:'retry retained booking',exact:true}).click();
    await expect(page.getByTestId('recovery-status')).toHaveText('committed');await waitRows(page,0);
    assert.equal(creates,sent);assert.equal((await model(page)).bookings.filter((b)=>b.title===lost).length,1);
    record(profile,'cold reload recovers committed outcome without another create or duplicate');
    const cancelled=await failedSave('Cancelled original '+profile,'create-block');failure='cancel-drop';
    await page.getByRole('button',{name:'cancel retained booking',exact:true}).click();
    await expect(page.getByTestId('recovery-status')).toContainText('refused:');
    let snapshot=await model(page);assert.equal(snapshot.rows.length,1);
    assert.equal(snapshot.journal.familyBookingCreationArchive.entries.find((e)=>e.id===cancelled.id).state,'pending');
    assert.deepEqual(snapshot.rows[0].body,cancelled.body);
    record(profile,'lost cancellation reply preserves its original queue row and durable pending decision');
    await boot(page,c,actor);await page.getByRole('button',{name:'check retained booking',exact:true}).click();
    await expect(page.getByTestId('recovery-status')).toHaveText('cancelled');await waitRows(page,0);
    snapshot=await model(page);assert.deepEqual(snapshot.journal.familyBookingCreationArchive.entries.find((e)=>e.id===cancelled.id).row.body,cancelled.body);
    record(profile,'cold reload settles cancellation atomically with a preserved original');
    const journal=globalThis.structuredClone(snapshot.journal);
    await page.evaluate(()=>globalThis.bookingFixture.cleanupCaches());assert.deepEqual((await model(page)).journal,journal);
    const exported=await page.evaluate(()=>globalThis.bookingFixture.exported());assert.ok(exported.includes('booking_creation_terminal_originals'));
    record(profile,'real cache cleanup and original-work export preserve booking decisions');
    const other=await context.newPage();other.on('pageerror',(e)=>errors.push({profile,message:e.message}));
    await boot(other,c,actor);
    await failedSave('Race original '+profile,'create-block');
    await Promise.all([page.evaluate(()=>globalThis.bookingFixture.prepare()),other.evaluate(()=>globalThis.bookingFixture.prepare())]);
    const terminal=await Promise.all([page.evaluate(()=>globalThis.bookingFixture.prepared('retry')),other.evaluate(()=>globalThis.bookingFixture.prepared('cancel'))]);
    assert.equal(terminal[0],terminal[1]);assert.ok(['committed','cancelled'].includes(terminal[0]));await waitRows(page,0);
    record(profile,'two real tabs serialize retry/cancel with Web Locks to one terminal decision');
    await other.close();
    await failedSave('Earlier sign-in '+profile,'create-block');
    const prior=(await model(page)).rows[0],priorJournal=(await model(page)).journal;
    await page.evaluate(()=>globalThis.bookingFixture.signOut());
    await boot(page,c,actor,true);
    assert.deepEqual((await model(page)).journal,priorJournal);assert.deepEqual((await model(page)).rows[0].body,prior.body);
    await page.getByRole('button',{name:'retry retained booking',exact:true}).click();
    await expect(page.getByTestId('recovery-status')).toContainText('earlier sign-in');await waitRows(page,1);
    assert.deepEqual((await model(page)).rows[0].body,prior.body);
    record(profile,'global sign-out preserves originals; successor real login refuses execution of an older-session intent');
    await page.getByRole('button',{name:'cancel retained booking',exact:true}).click();
    await expect(page.getByTestId('recovery-status')).toHaveText('cancelled');await waitRows(page,0);
    record(profile,'successor login can explicitly cancel its actor-owned original');
    const productLost='Product recovery lost reply '+profile;
    await failedSave(productLost,'create-drop');
    const productSent=creates;await boot(page,c,actor);
    await page.getByRole('button',{name:'Resolve original booking',exact:true}).click();
    await page.getByRole('button',{name:'Check retained booking save',exact:true}).click();
    await waitRows(page,0);await expect(page.getByRole('region',{name:'Retained booking recovery'})).toHaveCount(0);
    assert.equal(creates,productSent);assert.equal((await model(page)).bookings.filter((b)=>b.title===productLost).length,1);
    record(profile,'product Trip recovery Check settles a lost commit and performs a guarded current reread');
    const productOriginal=await failedSave('Product cancellation '+profile,'create-block'),productCreates=creates,productCancels=cancels;
    await page.getByRole('button',{name:'Resolve original booking',exact:true}).click();
    await page.getByRole('button',{name:'Check retained booking save',exact:true}).click();
    await expect(page.getByRole('status').filter({hasText:'original save is still unresolved'})).toBeVisible();
    assert.equal(creates,productCreates);assert.equal(cancels,productCancels);assert.deepEqual((await model(page)).rows[0],productOriginal);
    record(profile,'product recovery discovery and unknown Check leave the complete original untouched without execution or cancellation');
    await page.getByRole('button',{name:'Cancel original booking save…',exact:true}).click();
    await expect(page.getByRole('group',{name:'Confirm cancellation of original save'})).toBeVisible();
    await page.screenshot({path:path.join(output,profile+'-booking-recovery.png'),fullPage:true});
    await page.getByRole('button',{name:'Keep original save',exact:true}).click();
    assert.equal(cancels,productCancels);assert.deepEqual((await model(page)).rows[0],productOriginal);
    record(profile,'product cancellation requires a second confirmation; dismissal sends nothing');
    await page.getByRole('button',{name:'Cancel original booking save…',exact:true}).click();
    failure='cancel-drop';await page.getByRole('button',{name:'Confirm cancellation',exact:true}).click();
    await expect(page.getByRole('button',{name:'Retry original cancellation',exact:true})).toBeVisible();
    assert.deepEqual((await model(page)).rows[0],productOriginal);
    assert.equal((await model(page)).journal.familyBookingCreationArchive.entries.find((e)=>e.id===productOriginal.id).state,'pending');
    record(profile,'product UI preserves and rediscovers the pending cancellation after its real response is lost');
    await boot(page,c,actor);await page.getByRole('button',{name:'Resolve original booking',exact:true}).click();
    await page.getByRole('button',{name:'Retry original cancellation',exact:true}).click();
    await waitRows(page,0);await expect(page.getByRole('region',{name:'Retained booking recovery'})).toHaveCount(0);
    assert.equal(creates,productCreates);
    assert.deepEqual((await model(page)).journal.familyBookingCreationArchive.entries.find((e)=>e.id===productOriginal.id).row,productOriginal);
    record(profile,'cold product recovery repeats only the original cancellation and retains its full original before guarded refresh');
    await openForm(page,'Browser verification '+profile);
    await page.getByRole('dialog').evaluate(async(node)=>{
      await Promise.all(node.getAnimations({subtree:true}).filter((a)=>a.effect?.getComputedTiming().iterations!==Infinity).map((a)=>a.finished.catch(()=>{})));
    });
    await page.screenshot({path:path.join(output,profile+'-native-form.png'),fullPage:true});await close(page);
    assert.equal((await model(page)).legacyCalls,0);record(profile,'native callbacks never invoke the ordinary stock booking fallback');
    await page.evaluate(()=>globalThis.bookingFixture.signOut());await context.close();
  }
  assert.deepEqual(outside,[]);assert.deepEqual(errors,[]);
  const artifacts={};
  async function hashes(dir,prefix='') {
    for (const e of await readdir(dir,{withFileTypes:true})) {
      const file=path.join(dir,e.name),key=path.join(prefix,e.name);
      if (e.isDirectory())await hashes(file,key);else artifacts[key]=hash(await readFile(file));
    }
  }
  await hashes(dist);
  for(const [name,digest] of Object.entries(sources)) assert.equal(hash(await readFile(path.join(root,name))),digest,'Fixture source changed during verification');
  const proof={format:'family-booking-real-browser-proof.v1',passed:cases.length,failed:0,skipped:0,cases,faults,unexpected_origins:outside,unhandled_errors:errors,
    actual_native_desktop_phone:true,real_Auth_PostgREST:true,synthetic_SDK_responses:false,real_IndexedDB:true,real_Web_Locks:true,
    product_Trip_recovery_UI_exercised:true,service_worker_exercised:false,default_App_bootstrap_exercised:false,production_controls_enabled:false,hosted_mutations:0,
    application_inputs_sha256:digest.digest('hex'),fixture_source_sha256:sources,compiled_artifact_sha256:artifacts};
  await writeFile(path.join(output,'browser-proof.json'),JSON.stringify(proof,null,2)+'\n',{mode:0o600});
} catch(error) {
  await writeFile(path.join(output,'browser-failure-private.json'),JSON.stringify({cases,errors,outside,faults,httpFailures,message:error.message},null,2)+'\n',{mode:0o600});
  throw error;
} finally { if(browser)await browser.close();await server.close(); }
