import {execFileSync} from 'node:child_process';
// Actual product controls, real browser IndexedDB/Web Locks and local Auth/RPC.
// This serves the development fixture, not a release artifact or the whole App.
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {chromium} from '@playwright/test';
const file=path.resolve(process.argv[2]);
assert(file.startsWith('/private/tmp/family-trip-lifecycle-controls308-')&&path.basename(file)==='browser-input-private.json');
const input=JSON.parse(await readFile(file,'utf8'));assert.equal(input.api,'http://127.0.0.1:58071');assert.equal(input.site,'http://127.0.0.1:5796');
const out=path.dirname(file),checks=[],errors=[],external=[],wire=[];
let browser,owner;
const check=(profile,name,condition=true)=>{assert.equal(condition,true,name);checks.push({profile,name});console.log(JSON.stringify({profile,name,passed:true}));};
const pause=()=>{let resolve;const promise=new Promise(r=>resolve=r);return{promise,resolve};};
try{
 assert.match(input.browserNonce,/^[a-f0-9]{32}$/);
 owner=await chromium.launchServer({channel:'chrome',headless:true,host:'127.0.0.1',args:['--disable-background-networking','--disable-sync','--family-qa-owner='+input.browserNonce]});
 const parts=execFileSync('/bin/ps',['-o','pid=,ppid=,pgid=,uid=,lstart=','-p',String(owner.process().pid)],{encoding:'utf8',env:{...process.env,LC_ALL:'C'}}).trim().split(/\s+/);
 const[pid,parent_pid,pgid,uid]=parts.slice(0,4).map(Number);assert.equal(parent_pid,process.pid);assert.equal(pgid,pid);assert.equal(uid,process.getuid());
 await writeFile(out+'/chromium-owner-private.json',JSON.stringify({format:'family-booking-chromium-owner.v1',nonce:input.browserNonce,parent_pid,pid,pgid,uid,lstart:parts.slice(4).join(' ')})+'\n',{mode:0o600});
 browser=await chromium.connect(owner.wsEndpoint());
 for(const[profile,viewport]of[['desktop',{width:1440,height:1000}],['phone',{width:390,height:844}]]){
  const context=await browser.newContext({viewport,serviceWorkers:'block',locale:'en-US',hasTouch:profile==='phone',isMobile:profile==='phone'});
  context.setDefaultTimeout(45000);
  const actor=input.actors[profile],calls=[],statuses=[];
  await context.addInitScript(value=>{window.__lifecycleInput=value;},{source:input.api,user:actor.user,person:actor.person,family:input.family,trip:actor.trip,native_user:profile==='desktop'?308401:308402,session:actor.session});
  let fault='',used=false,hold=pause(),held=false;
  await context.route('**/*',async route=>{
   const req=route.request(),url=new URL(req.url());if(url.origin===input.site)return route.continue();
   if(url.origin!==input.api){external.push(url.origin);return route.abort();}
   calls.push({method:req.method(),path:url.pathname});const name=url.pathname.split('/').pop();
   if(req.method()==='POST'&&['save_family_trip_lifecycle_v1','get_family_trip_lifecycle_outcome_v1'].includes(name)){
    wire.push({profile,name,body:req.postDataJSON()});
    if(name==='save_family_trip_lifecycle_v1'&&!used&&fault){used=true;
     if(fault==='absent')return route.abort('failed');
     const response=await route.fetch();assert.equal(response.status(),200);
     if(fault==='lost'){await response.dispose();return route.abort('failed');}
     if(fault==='hold'){held=true;await hold.promise;return route.fulfill({response});}
    }
   }
   return route.continue();
  });
  await context.routeWebSocket('**/*',ws=>{const u=new URL(ws.url());if(u.hostname!=='127.0.0.1')external.push(u.origin);ws.close();});
  const page=await context.newPage();page.on('pageerror',e=>errors.push({profile,message:e.message}));page.on('response',r=>{if(r.url().startsWith(input.api))statuses.push({status:r.status(),path:new URL(r.url()).pathname});});
  const load=async(p=page)=>{await p.goto(input.site+'/tests/browser/trip-lifecycle.html',{waitUntil:'domcontentloaded'});await p.getByRole('button',{name:'Open archive',exact:true}).waitFor();};
  const open=async(action,p=page)=>{await p.getByRole('button',{name:'Open '+action,exact:true}).click();await p.getByRole('dialog').waitFor();};
  const click=async(label,p=page)=>{const b=p.getByRole('dialog').getByRole('button',{name:label,exact:true});await b.click();};
  const saved=()=>wire.filter(v=>v.profile===profile&&v.name==='save_family_trip_lifecycle_v1');
  try{
   await load();await open('archive');await page.getByText('Loading saved Trip actions…',{exact:true}).waitFor({state:'detached'});const box=await page.getByRole('dialog').boundingBox();check(profile,'dialog_fits_viewport',!!box&&box.x>=0&&box.width<=viewport.width+1&&box.x+box.width<=viewport.width+1);check(profile,'opening_never_sends',saved().length===0);
   await page.screenshot({path:out+'/'+profile+'-review.png'});await click('Archive trip');await page.getByRole('dialog').waitFor({state:'detached'});check(profile,'archive_uses_fresh_list',await page.getByText('Active: 0; Archived: 1',{exact:true}).count()===1);
   await open('unarchive');await click('Unarchive trip');await page.getByRole('dialog').waitFor({state:'detached'});check(profile,'unarchive_roundtrip',await page.getByText('Active: 1; Archived: 0',{exact:true}).count()===1);
   await open('trash');await click('Move to Trash');await page.getByRole('dialog').waitFor({state:'detached'});check(profile,'Trash_removes_only_cached_header',(await page.evaluate(()=>window.__lifecycleProbe.snapshot())).cached===undefined);
   await page.getByRole('button',{name:'My Trips · Trash',exact:true}).click();await page.getByRole('button',{name:'Restore',exact:true}).click();await page.getByRole('dialog',{name:'Restore trip',exact:true}).waitFor();await click('Restore trip');await page.getByRole('dialog',{name:'Restore trip',exact:true}).waitFor({state:'detached'});await page.keyboard.press('Escape');await page.getByRole('dialog').waitFor({state:'detached'});check(profile,'shared_Trash_restore_uses_retained_command',saved().at(-1).body.p_command.action==='restore');
   fault='lost';used=false;await open('archive');await click('Archive trip');await page.getByRole('alert').waitFor();const count=saved().length;await page.waitForTimeout(150);check(profile,'lost_reply_never_auto_replays',saved().length===count);
   const original=(await page.evaluate(()=>window.__lifecycleProbe.snapshot())).entries.at(-1);await page.reload();await page.getByRole('button',{name:'Open archive',exact:true}).waitFor();await open('archive');await click('Check saved result');await page.getByRole('dialog').waitFor({state:'detached'});check(profile,'cold_reopen_recovers_without_send',saved().length===count);check(profile,'exact_original_survives_reload',(await page.evaluate(()=>window.__lifecycleProbe.snapshot())).entries.some(e=>JSON.stringify(e.row)===JSON.stringify(original.row)));
   fault='absent';used=false;await open('unarchive');await click('Unarchive trip');await page.getByRole('alert').waitFor();await click('Check saved result');await page.getByText('No confirmed result was found. Your original request is still saved.',{exact:true}).waitFor();await click('Cancel saved action');await page.getByText('This action was cancelled and cannot be sent.',{exact:true}).waitFor();check(profile,'unknown_cancellation_does_not_resend',saved().length===count+1);await page.getByRole('dialog').getByRole('button',{name:'Close',exact:true}).last().click();
   fault='';await page.evaluate(()=>window.__lifecycleProbe.prepare());await open('archive');const before=wire.length;await page.evaluate(()=>window.__lifecycleProbe.offline(true));await click('Withdraw unsubmitted action');await page.getByText('This unsubmitted request was withdrawn.',{exact:true}).waitFor();check(profile,'offline_withdrawal_has_no_HTTP',wire.length===before);await page.getByRole('dialog').getByRole('button',{name:'Close',exact:true}).last().click();await page.evaluate(()=>window.__lifecycleProbe.offline(false));
   const edit=await page.evaluate(()=>window.__lifecycleProbe.pending());await open('trash');await click('Move to Trash');await page.getByRole('alert').waitFor();check(profile,'pending_edit_is_preserved',(await page.evaluate(()=>window.__lifecycleProbe.snapshot())).queue.some(r=>r.id===edit));await page.getByRole('dialog').getByRole('button',{name:'Close',exact:true}).last().click();await page.evaluate(id=>window.__lifecycleProbe.clearPending(id),edit);
   await page.evaluate(()=>window.__lifecycleProbe.prepare());const other=await context.newPage();other.on('pageerror',e=>errors.push({profile,message:e.message}));await load(other);await open('archive',other);await open('archive');fault='hold';used=false;held=false;hold=pause();const sends=saved().length;const first=click('Send saved action');for(let n=0;!held&&n<100;n++)await new Promise(r=>setTimeout(r,50));assert(held,'Actual committed response reached hold');await click('Send saved action',other);hold.resolve();await first;await page.getByRole('dialog').waitFor({state:'detached'});await other.getByRole('alert').waitFor();check(profile,'real_Web_Locks_prevent_duplicate_cross_tab_send',saved().length===sends+1);await other.close();
   await open('trash');await page.keyboard.press('Tab');check(profile,'keyboard_focus_stays_in_dialog',await page.getByRole('dialog').evaluate(el=>el.contains(document.activeElement)));await page.keyboard.press('Escape');await page.getByRole('dialog').waitFor({state:'detached'});
   check(profile,'typed_RPC_argument_gate_used',(await page.evaluate(()=>window.__lifecycleProbe.snapshot())).gatedCalls>0);check(profile,'no_unhandled_browser_errors',errors.filter(e=>e.profile===profile).length===0);await page.screenshot({path:out+'/'+profile+'-complete.png'});
  }catch(e){await writeFile(out+'/'+profile+'-failure-private.json',JSON.stringify({error:String(e),phase:await page.evaluate(()=>window.__lifecyclePhase??'entry-not-run'),calls,statuses,body:await page.locator('body').innerText(),errors,external},null,2),{mode:0o600});await page.screenshot({path:out+'/'+profile+'-failure.png'});throw e;}
  finally{hold.resolve();await context.close();}
 }
 assert.deepEqual(external,[]);
 const proof={format:'family.trip-lifecycle-controls-browser308.v1',complete:true,checks,check_count:checks.length,real_Auth_RPC_IDB_WebLocks:true,whole_App:false,exact_compiled_artifact:false,external_requests:external,errors};
 await writeFile(out+'/browser-proof.json',JSON.stringify(proof,null,2)+'\n',{mode:0o600});await writeFile(out+'/wire-private.json',JSON.stringify(wire,null,2)+'\n',{mode:0o600});console.log(JSON.stringify({complete:true,checks:checks.length}));
}finally{await browser?.close();await owner?.close();}
