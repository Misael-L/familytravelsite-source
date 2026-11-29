// Ordinary index/main/App, production profile and installed SDK; owned local services only.
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { createHash, createHmac } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { readFile, realpath, stat, writeFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';
import { priorArtifact } from './priorArtifact.mjs';
import { releaseArtifact } from './releaseArtifact.mjs';

const root = fileURLToPath(new URL('../../../..', import.meta.url)), client = path.join(root,'client');
const input = process.argv[2];
assert.match(input ?? '', /^\/private\/tmp\/family-booking-app-[^/]+\/browser-fixture-private\.json$/);
assert.equal(await realpath(input),input); assert.equal((await stat(input)).mode & 0o077,0);
const f = JSON.parse(await readFile(input,'utf8')), output = path.dirname(input);
assert.equal(f.format,'family-booking-app-fixture.v1');assert.equal(f.schema,195);assert.match(f.nonce,/^[a-f0-9]{32}$/);
assert.match(f.api,/^http:\/\/127\.0\.0\.1:59[89][0-9][0-9]$/);
const hash = (v) => createHash('sha256').update(v).digest('hex');
const prior = f.prior_artifact ? await priorArtifact(f.prior_artifact) : null;
const policy = JSON.parse(await readFile(path.join(client,'corePrimaryProfiles.json'),'utf8'));
assert.equal(hash(f.logical_api),policy.originSha256);assert.equal(hash(f.logical_site),policy.productionSiteSha256);
const require = createRequire(path.join(client,'package.json'));
const { build } = await import(require.resolve('vite'));
const { chromium, expect } = require('@playwright/test');
const files = execFileSync('git',['ls-files','-z','client/src','client/public',':(glob)client/*.js',':(glob)client/*.mjs',':(glob)client/*.json','client/index.html',
  'family-backend/src','family-backend/package.json','shared/src','shared/package.json','family-shared/src','family-shared/package.json','package.json','package-lock.json'],{cwd:root}).toString().split('\0').filter(Boolean);
const digest = createHash('sha256');
for (const file of files) {digest.update(file+'\0');digest.update(await readFile(path.join(root,file)));}
const sourceSha = digest.digest('hex'), fixtureSources = {};
for (const file of ['client/tests/browser/booking-app/run.mjs','client/tests/browser/booking-app/priorArtifact.mjs','client/tests/browser/booking-app/releaseArtifact.mjs','supabase/tests/booking_creation_app.py','supabase/tests/booking_creation_http_fixture.py',
  'supabase/migrations/20261129181547_family_native_booking_creation_admission.sql']) fixtureSources[file] = hash(await readFile(path.join(root,file)));
const released=f.candidate_root?await releaseArtifact(f.candidate_root,sourceSha,f.anon_key,f.logical_api,policy.production):null;
let dist;
if(released) {
  assert.equal(f.asset_base,'http://127.0.0.1:5794');dist=released.dist;
} else {
// Only public connection settings enter Vite. Passwords and TOTP state stay runtime-only.
await writeFile(path.join(output,'.env.production'),'VITE_DATA_PLANE=supabase\nVITE_SUPABASE_URL='+f.logical_api+'\nVITE_SUPABASE_ANON_KEY='+f.anon_key+'\nVITE_FAMILY_CORE_WRITER_PROFILE='+policy.production+'\n',{mode:0o600});
process.chdir(client);
for (const workspace of ['@family/shared-compat','@trek/shared'])
  execFileSync('npm',['run','build','--workspace='+workspace],{cwd:root,stdio:'inherit'});
dist = path.join(output,'actual-dist');
await build({configFile:path.join(client,'vite.config.js'),root:client,envDir:output,mode:'production',
  define:{'import.meta.env.VITE_DATA_PLANE':JSON.stringify('supabase'),'import.meta.env.VITE_SUPABASE_URL':JSON.stringify(f.logical_api),
    'import.meta.env.VITE_SUPABASE_ANON_KEY':JSON.stringify(f.anon_key),'import.meta.env.VITE_FAMILY_CORE_WRITER_PROFILE':JSON.stringify(policy.production),
    'import.meta.env.VITE_MAPBOX_ACCESS_TOKEN':JSON.stringify('')},build:{outDir:dist,emptyOutDir:false}});
}
const mime = {'.html':'text/html','.js':'application/javascript','.mjs':'application/javascript','.css':'text/css','.json':'application/json',
  '.svg':'image/svg+xml','.wasm':'application/wasm','.png':'image/png','.webp':'image/webp','.jpg':'image/jpeg','.woff2':'font/woff2'};
const code = (secret) => {
  let bits='';for(const c of secret.toUpperCase().replace(/=+$/,''))bits+='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5,'0');
  const key=Buffer.from(bits.match(/.{8}/g).map((v)=>parseInt(v,2))),counter=Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now()/30000)));
  const v=createHmac('sha1',key).update(counter).digest(),offset=v.at(-1)&15;
  return String((v.readUInt32BE(offset)&0x7fffffff)%1000000).padStart(6,'0');
};
const checks=[], faults=[], statuses=[], errors=[], outside=[], providerRefusals=[], transportErrors=[], cancelledReads=[];
const record=(profile,label)=>{checks.push({profile,label,passed:true});process.stdout.write(profile+': '+label+'\n');};
async function localWork(page) {
  return page.evaluate(async()=>{
    const result=[];
    for(const {name} of await globalThis.indexedDB.databases()) {
      if(!name?.startsWith('trek-offline-f1-'))continue;
      const db=await new Promise((resolve,reject)=>{const r=globalThis.indexedDB.open(name);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
      try {
        const read=(table,key)=>new Promise((resolve,reject)=>{const tx=db.transaction(table,'readonly'),r=key===undefined?tx.objectStore(table).getAll():tx.objectStore(table).get(key);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
        result.push({name,rows:await read('mutationQueue'),journal:await read('syncMeta',-4)});
      } finally {db.close();}
    }
    return result;
  });
}
const rows = async(page)=>(await localWork(page)).flatMap((v)=>v.rows);
async function section(page,name) {
  const direct=page.getByRole('button',{name,exact:true});
  if(await direct.count())return direct.first().click();
  await page.getByRole('button',{name:'More',exact:true}).click();
  await page.getByRole('dialog').getByRole('button',{name:new RegExp('^'+name+'(?:\\s|\\d|$)')}).click();
}
const titleField=(page)=>page.getByPlaceholder('e.g. Lufthansa LH123, Hotel Adlon, ...');
async function bookings(page) {
  await expect(page.getByRole('button',{name:'Plan',exact:true}).first()).toBeVisible({timeout:45000});
  await section(page,'Bookings');
}
async function openForm(page,title) {
  await page.getByRole('button',{name:/^(Manual Booking|New Reservation)$/}).first().click();
  await titleField(page).fill(title);
}
let browser;
try {
  browser=await chromium.launch({headless:true,executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
  for(const profile of (f.rollback_probe ? ['desktop'] : ['desktop','phone'])) {
    const actor=f.actors[profile],phone=profile==='phone';
    const context=await browser.newContext({viewport:phone?{width:390,height:844}:{width:1440,height:1000},isMobile:phone,hasTouch:phone,locale:'en-US',serviceWorkers:'block'});
    let failure=null,creates=0,token,closing=false,variant='candidate',priorPage=null;
    await context.route('**/*',async(route)=>{
      const request=route.request(),u=new URL(request.url());
      const requestVariant=priorPage&&request.frame().page()===priorPage?'prior':variant;
      if(u.origin===f.logical_site) {
        const folder=requestVariant==='prior'?prior.directory:dist;
        let file=path.resolve(folder,'.'+decodeURIComponent(u.pathname));assert.ok(file.startsWith(folder+'/'));
        try {if(!(await stat(file)).isFile())throw new Error('Document route');}catch {if(request.resourceType()==='document')file=path.join(folder,'index.html');else{outside.push('missing-artifact:'+u.pathname);return route.abort();}}
        assert.equal(await realpath(file),file);
        if(requestVariant==='candidate'&&released) {
          assert.ok(['GET','HEAD'].includes(request.method()));
          const response=await route.fetch({url:f.asset_base+u.pathname+u.search,maxRedirects:0,maxRetries:0});
          assert.equal(response.status(),200);
          if(request.method()==='GET')assert.equal(hash(await response.body()),hash(await readFile(file)));
          assert.equal(response.headers()['x-content-type-options'],'nosniff');
          assert.ok(response.headers()['content-security-policy']?.includes("frame-ancestors 'none'"));
          return route.fulfill({response});
        }
        return route.fulfill({path:file,contentType:mime[path.extname(file)]??'application/octet-stream'});
      }
      if(u.origin!==f.logical_api) {
        if(/^(?:https:\/\/)(?:api\.frankfurter\.(?:app|dev)|api\.open-meteo\.com|weather\.open-meteo\.com|tiles\.openfreemap\.org|demotiles\.maplibre\.org|tile\.openstreetmap\.org|[abc]\.tile\.openstreetmap\.org)$/.test(u.origin))providerRefusals.push({profile,origin:u.origin});
        else outside.push(u.origin+u.pathname);
        return route.abort();
      }
      const body=request.method()==='POST'?request.postDataJSON():null;
      if(u.pathname.endsWith('/create_family_booking_v1')) {
        assert.deepEqual(body.p_command.booking.dates,{start_date:null,end_date:null},'Title-only App saves must preserve undated bookings');
        creates++;
        if(failure==='create-block'){failure=null;faults.push({profile,kind:'blocked-before-create'});return route.abort('failed');}
      }
      // Model the local API gateway's publishable-key lookup. User JWTs from
      // actual GoTrue/TOTP are forwarded unchanged; only the public anonymous
      // API-key fallback is translated to this fixture's anonymous role token.
      const headers={...request.headers(),connection:'close'};
      const publicKey=requestVariant==='prior'?prior.publicKey:f.anon_key;
      if(headers.apikey!==undefined){assert.equal(headers.apikey,publicKey);headers.apikey=f.anonymous_gateway_jwt;}
      else assert.ok(['GET','HEAD','OPTIONS'].includes(request.method()));
      if(headers.authorization==='Bearer '+publicKey)headers.authorization='Bearer '+f.anonymous_gateway_jwt;
      let response;
      try { response=await route.fetch({url:f.api+u.pathname+u.search,headers,maxRedirects:0,maxRetries:0}); }
      catch(error) {
        const cancelled=request.failure()?.errorText??null;
        const detail={profile,path:u.pathname,method:request.method(),cancelled,code:error.code??null};
        if(closing || /ERR_ABORTED|cancelled|Target.*closed|disposed/i.test(cancelled??''))cancelledReads.push(detail);
        else transportErrors.push(detail);
        await route.abort().catch(()=>{});return;
      }
      statuses.push({profile,client:requestVariant,path:u.pathname,method:request.method(),status:response.status()});
      if(u.pathname.startsWith('/auth/v1/')){const data=await response.json().catch(()=>null);if(data?.access_token)token=data.access_token;}
      if(failure==='create-drop'&&u.pathname.endsWith('/create_family_booking_v1')) {
        assert.equal(response.status(),200);failure=null;faults.push({profile,kind:'real-commit-reply-lost'});return route.abort('failed');
      }
      if(failure==='cancel-drop'&&u.pathname.endsWith('/get_family_booking_creation_outcome_v1')&&body?.p_cancel===true) {
        assert.equal(response.status(),200);failure=null;faults.push({profile,kind:'real-cancellation-reply-lost'});return route.abort('failed');
      }
      return route.fulfill({response,headers:{...response.headers(),'access-control-allow-origin':f.logical_site}});
    });
    await context.routeWebSocket('**/*',(ws)=>ws.close());
    const page=await context.newPage();page.on('pageerror',(e)=>errors.push({profile,message:e.message}));
    const login=async()=>{
      await page.locator('input[type=email]').fill(actor.email);await page.locator('input[type=password]').fill(actor.password);
      await page.getByRole('button',{name:'Sign In',exact:true}).click();
      const factor=page.locator('input[autocomplete=one-time-code]');await expect(factor).toBeVisible({timeout:30000});
      await factor.fill(code(actor.secret));await page.locator('button[type=submit]').click();
      await expect(factor).toHaveCount(0,{timeout:30000});
      await expect(page).not.toHaveURL(/\/login(?:[?#]|$)/,{timeout:30000});
      await expect(page.locator('input[type=email]')).toHaveCount(0,{timeout:30000});
    };
    const api=async(name,body)=>{
      assert.ok(token);const result=await context.request.post(f.api+'/rest/v1/rpc/'+name,{headers:{apikey:f.anon_key,Authorization:'Bearer '+token},data:body});
      assert.equal(result.status(),200);return result.json();
    };
    const reloadTrip=()=>page.goto(f.logical_site+'/trips/'+actor.trip_id);
    const clearPriorCache=async()=>{
      // The retained phone confirmation sheet predates its dialog role fix.
      const controls=page.getByRole('button',{name:'Clear cache',exact:true});
      await controls.click();await expect(controls).toHaveCount(2);await controls.last().click();
      await expect(controls).toHaveCount(1);
    };
    const failureSave=async(title,kind)=>{
      const count=faults.length;failure=kind;await openForm(page,title);await page.getByRole('button',{name:'Add',exact:true}).click();
      await expect.poll(()=>faults.length,{timeout:20000}).toBe(count+1);assert.equal(failure,null);
      await expect(page.getByRole('button',{name:'Add',exact:true})).toBeEnabled();
      const original=(await rows(page))[0];assert.ok(original);
      await page.getByRole('button',{name:'Cancel',exact:true}).last().click();return original;
    };
    try {
      await page.goto(f.logical_site+'/login');await login();record(profile,'ordinary App password and real TOTP login');
      await reloadTrip();await bookings(page);
      const database=(await localWork(page)).find((v)=>v.name.startsWith('trek-offline-f1-'));assert.ok(database);
      record(profile,'ordinary bootstrap owns the source-specific database and loads the actual planner');
      if(f.rollback_probe) {
        priorPage=await context.newPage();await priorPage.goto(f.logical_site+'/trips/'+actor.trip_id);
        await expect(priorPage.getByRole('button',{name:'Plan',exact:true}).first()).toBeVisible({timeout:45000});
        const retained=await failureSave('Rollback probe '+profile,'create-block');
        assert.equal(retained.schemaVersion,2,'Run this negative control with the historical schema2 candidate');
        await priorPage.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
        await expect.poll(async()=>JSON.stringify(await rows(page)),{timeout:15000}).not.toBe(JSON.stringify([retained]));
        const changed=(await rows(page))[0];
        assert.equal(changed.id,retained.id);assert.deepEqual(changed.body,retained.body);
        await writeFile(path.join(output,'rollback-probe.json'),JSON.stringify({reproduced:true,
          original_schema:retained.schemaVersion,original_status:retained.status,changed_status:changed.status,
          metadata_changed:true,body_preserved:true,prior:prior.proof,hosted_mutations:0},null,2)+'\n',{mode:0o600});
        record(profile,'actual prior artifact reproduces generic alteration of the unrecognized schema2 original');
        continue;
      }
      const name='Native App booking '+profile;
      await openForm(page,name);await page.getByRole('dialog').evaluate(async(node)=>{await Promise.all(node.getAnimations({subtree:true}).filter((a)=>a.effect?.getComputedTiming().iterations!==Infinity).map((a)=>a.finished.catch(()=>{})));});
      await page.screenshot({path:path.join(output,profile+'-native-app-booking.png'),fullPage:true});
      await page.getByRole('button',{name:'Add',exact:true}).click();await expect(titleField(page)).toHaveCount(0,{timeout:30000});
      const canonical=await api('get_family_trip_booking_view_v1',{p_trip_id:actor.trip_id});
      const saved=canonical.bookings.find((b)=>b.record.title===name);assert.ok(saved);assert.equal(creates,1);
      assert.equal((await rows(page)).length,0);record(profile,'native creation uses admitted SDK/RPC and a current complete planner reread');
      await reloadTrip();await bookings(page);await expect(page.getByText(name,{exact:true}).first()).toBeVisible();
      const cold=await api('get_family_trip_booking_view_v1',{p_trip_id:actor.trip_id});
      assert.equal(cold.bookings.find((b)=>b.record.title===name).record.id,saved.record.id);
      record(profile,'cold App reload preserves the canonical booking identity');
      const lost='App lost commit '+profile,original=await failureSave(lost,'create-drop'),sent=creates;
      await reloadTrip();await page.getByRole('button',{name:'Check retained booking save',exact:true}).click();
      await bookings(page);await expect(page.getByText(lost,{exact:true}).first()).toBeVisible();
      assert.equal(creates,sent);assert.equal((await rows(page)).length,0);
      assert.ok((await localWork(page)).some((v)=>v.journal?.familyBookingCreationArchive.entries.some((e)=>e.id===original.id&&e.state==='committed')));
      record(profile,'cold normal recovery settles the real lost commit without another create');
      const cancelled=await failureSave('App cancellation '+profile,'create-block');
      await reloadTrip();await page.getByRole('button',{name:'Cancel original booking save…',exact:true}).click();
      await page.getByRole('button',{name:'Keep original save',exact:true}).click();
      assert.deepEqual((await rows(page))[0],cancelled);record(profile,'normal recovery dismissal preserves the untouched original');
      await page.getByRole('button',{name:'Cancel original booking save…',exact:true}).click();
      failure='cancel-drop';await page.getByRole('button',{name:'Confirm cancellation',exact:true}).click();
      await expect(page.getByRole('button',{name:'Retry original cancellation',exact:true})).toBeVisible();
      assert.deepEqual((await rows(page))[0],cancelled);
      await page.screenshot({path:path.join(output,profile+'-native-app-recovery.png'),fullPage:true});
      record(profile,'normal UI journals a confirmed cancellation before its real reply is lost');
      await reloadTrip();await page.getByRole('button',{name:'Retry original cancellation',exact:true}).click();
      await bookings(page);assert.equal((await rows(page)).length,0);
      assert.ok((await localWork(page)).some((v)=>v.journal?.familyBookingCreationArchive.entries.some((e)=>e.id===cancelled.id&&e.state==='cancelled')));
      record(profile,'cold App restart resumes only the original cancellation and then refreshes');
      const earlier=await failureSave('App earlier sign-in '+profile,'create-block');
      await page.evaluate(async()=>{const r=await globalThis.fetch('/api/auth/logout',{method:'POST'});if(!r.ok)throw new Error('Actual product sign-out failed');});
      await expect(page.locator('input[type=email]')).toBeVisible({timeout:30000});await login();await reloadTrip();
      const priorCreates=creates;await page.getByRole('button',{name:'Retry original booking save',exact:true}).click();
      await expect(page.getByText(/earlier sign-in/).first()).toBeVisible();assert.equal(creates,priorCreates);assert.deepEqual((await rows(page))[0],earlier);
      record(profile,'actual sign-out and successor App login retain but cannot execute an earlier-session original');
      await page.getByRole('button',{name:'Cancel original booking save…',exact:true}).click();
      await page.getByRole('button',{name:'Confirm cancellation',exact:true}).click();await bookings(page);
      assert.equal((await rows(page)).length,0);record(profile,'successor native recovery can explicitly cancel its actor-owned original');
      if(prior) {
        priorPage=await context.newPage();await priorPage.goto(f.logical_site+'/trips/'+actor.trip_id);
        priorPage.on('pageerror',(e)=>errors.push({profile,client:'prior',message:e.message}));
        await expect(priorPage.getByRole('button',{name:'Plan',exact:true}).first()).toBeVisible({timeout:45000});
        const retained=await failureSave('Rollback original '+profile,'create-block');
        assert.equal(retained.schemaVersion,3);
        const before=await localWork(page),sent=creates;
        await priorPage.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
        await priorPage.waitForTimeout(1500);assert.deepEqual(await localWork(page),before);assert.equal(creates,sent);
        record(profile,'already-open prior tab leaves the newer original unchanged on real generic-sync triggers');
        await priorPage.close();priorPage=null;
        variant='prior';await reloadTrip();
        await expect(page.getByRole('button',{name:'Export retained work',exact:true})).toBeVisible({timeout:45000});
        await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
        {
          // Reconnect and visibility are the old product's real queue triggers.
          await context.setOffline(true);await context.setOffline(false);
          await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
          await page.waitForTimeout(1500);
          assert.deepEqual(await localWork(page),before);assert.equal(creates,sent);
          record(profile,'actual prior artifact startup reconnect and visibility preserve the opaque original and journal');
          await page.goto(f.logical_site+'/settings?tab=offline');
          await clearPriorCache();assert.deepEqual(await localWork(page),before);
          record(profile,'prior client cache clear refuses to delete a newer pending original');
          variant='candidate';await reloadTrip();
          await page.getByRole('button',{name:'Retry original booking save',exact:true}).click();
          await bookings(page);assert.equal(creates,sent+1);assert.equal((await rows(page)).length,0);
          record(profile,'candidate returns from rollback and executes the same original once');
          const cancellation=await failureSave('Rollback cancellation '+profile,'create-block');
          await reloadTrip();await page.getByRole('button',{name:'Cancel original booking save…',exact:true}).click();
          failure='cancel-drop';await page.getByRole('button',{name:'Confirm cancellation',exact:true}).click();
          await expect(page.getByRole('button',{name:'Retry original cancellation',exact:true})).toBeVisible();
          const armed=await localWork(page),beforeCancel=creates;
          assert.ok(armed.some((v)=>v.journal?.familyBookingCreationArchive.entries.some((e)=>e.id===cancellation.id&&e.state==='pending')));
          variant='prior';await reloadTrip();
          await expect(page.getByRole('button',{name:'Export retained work',exact:true})).toBeVisible({timeout:45000});
          await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));await page.waitForTimeout(1500);
          assert.deepEqual(await localWork(page),armed);assert.equal(creates,beforeCancel);
          record(profile,'prior client preserves an armed cancellation and its exact journal before any old replay');
          await page.evaluate(async()=>{const r=await globalThis.fetch('/api/auth/logout',{method:'POST'});if(!r.ok)throw new Error('Prior product sign-out failed');});
          await expect(page.locator('input[type=email]')).toBeVisible({timeout:30000});assert.deepEqual(await localWork(page),armed);
          record(profile,'actual prior-client sign-out preserves both pending original and opaque cancellation journal');
          variant='candidate';await page.goto(f.logical_site+'/login');await login();await reloadTrip();
          await page.getByRole('button',{name:'Retry original cancellation',exact:true}).click();await bookings(page);
          assert.equal(creates,beforeCancel);assert.equal((await rows(page)).length,0);
          const terminal=await localWork(page);assert.ok(terminal.some((v)=>v.journal?.familyBookingCreationArchive.entries.some((e)=>e.id===cancellation.id&&e.state==='cancelled')));
          record(profile,'returning candidate settles the original cancellation after prior-client sign-out without execution');
          variant='prior';await page.goto(f.logical_site+'/settings?tab=offline');
          if(phone) {
            // Old phone UI does not count the new opaque journal as clearable
            // cache. Exercise its real disabled state, without force-clicking.
            await expect(page.getByRole('button',{name:'Clear cache',exact:true})).toBeDisabled();
            record(profile,'prior phone empty-cache clear remains disabled with an opaque archive-only journal');
          } else {
            await clearPriorCache();record(profile,'prior desktop cache clear preserves archive-only terminal originals');
          }
          assert.deepEqual(await localWork(page),terminal);
          await page.evaluate(async()=>{const r=await globalThis.fetch('/api/auth/logout',{method:'POST'});if(!r.ok)throw new Error('Prior archive-only sign-out failed');});
          await expect(page.locator('input[type=email]')).toBeVisible({timeout:30000});assert.deepEqual(await localWork(page),terminal);
          record(profile,'prior-client sign-out preserves archive-only terminal originals');
          variant='candidate';await page.goto(f.logical_site+'/login');await login();await reloadTrip();await bookings(page);
          await expect(page.getByText('Rollback original '+profile,{exact:true}).first()).toBeVisible();
          assert.deepEqual(await localWork(page),terminal);
          record(profile,'candidate cold reload validates retained archive-only decisions after old cache clear');
        }
      }
      assert.equal(statuses.filter((s)=>s.profile===profile&&/\/rest\/v1\/(?:trips\/.*\/)?reservations(?:\?|$)/.test(s.path)&&s.method==='POST').length,0);
    } catch(error) {
      await writeFile(path.join(output,profile+'-work-failure-private.json'),JSON.stringify(await localWork(page)),{mode:0o600});
      await writeFile(path.join(output,profile+'-failure-private.txt'),await page.locator('body').innerText(),{mode:0o600});throw error;
    } finally {closing=true;await context.close();}
  }
  assert.deepEqual(errors,[]);assert.deepEqual(outside,[]);assert.deepEqual(transportErrors,[]);
  if(prior)assert.deepEqual((await priorArtifact(prior.directory)).proof,prior.proof);
  if(released)assert.deepEqual((await releaseArtifact(f.candidate_root,sourceSha,f.anon_key,f.logical_api,policy.production)).proof,released.proof);
  const artifacts={};async function manifest(dir,prefix=''){for(const e of await readdir(dir,{withFileTypes:true})){const file=path.join(dir,e.name),key=path.join(prefix,e.name);if(e.isDirectory())await manifest(file,key);else artifacts[key]=hash(await readFile(file));}}
  await manifest(dist);
  for(const [name,h]of Object.entries(fixtureSources))assert.equal(hash(await readFile(path.join(root,name))),h,'Fixture source changed during verification');
  await writeFile(path.join(output,'app-browser-proof.json'),JSON.stringify({format:'family-booking-native-App-proof.v1',passed:checks.length,failed:0,skipped:0,checks,faults,statuses,errors,outside,providerRefusals,transportErrors,cancelledReads,
    default_App_bootstrap_exercised:true,source_owned_database:true,production_origin_profile:true,actual_native_desktop_phone:true,real_Auth_PostgREST:true,
    SDK_or_successful_API_responses_synthesized:false,anonymous_gateway_key_translation:true,user_JWTs_forwarded_unchanged:true,
    prior_artifact:prior?.proof??null,prior_artifact_modified:false,rollback_probe:!!f.rollback_probe,
    exact_release_artifact:released?.proof??null,artifact_server_headers_exercised:!!released,
    service_worker_exercised:false,hosted_mutations:0,production_activated:false,
    App_inputs_sha256:sourceSha,fixture_source_sha256:fixtureSources,compiled_artifact_sha256:artifacts},null,2)+'\n',{mode:0o600});
} catch(error) {
  await writeFile(path.join(output,'app-browser-failure-private.json'),JSON.stringify({checks,faults,statuses,errors,outside,providerRefusals,transportErrors,cancelledReads,message:error.message},null,2)+'\n',{mode:0o600});throw error;
} finally {if(browser)await browser.close();}
