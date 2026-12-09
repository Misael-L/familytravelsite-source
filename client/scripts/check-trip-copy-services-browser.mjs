/** Whole compiled App, real local Auth/RPC/readers. Faults only discard or delay
 * actual responses; no replacement business responses, fake actors or mock SDK.
 * The private input is generated solely by the nonce-owned service fixture.
 */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createHash, createHmac } from 'node:crypto';
import { readFile, writeFile, realpath, stat } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { chromium } from '@playwright/test';
const inputPath = path.resolve(process.argv[2]);
assert(inputPath.startsWith('/private/tmp/family-trip-copy-site275-') && path.basename(inputPath) === 'browser-input-private.json');
const input = JSON.parse(await readFile(inputPath, 'utf8'));
assert.equal(input.api, 'http://127.0.0.1:58071');
assert.match(input.browserNonce, /^[a-f0-9]{32}$/);
assert.deepEqual([...new Set(input.modes)], input.modes);
assert(input.modes.every(v => ['happy','lost','absent','revoked'].includes(v)));
const output = path.dirname(inputPath), root = await realpath(input.artifact), manifest = input.manifest;
assert(root.startsWith('/private/tmp/family-fx-copy-app275-build-') && root.endsWith('/source/client/dist'));
const hash = v => createHash('sha256').update(v).digest('hex');
for (const [file, expected] of Object.entries(manifest)) assert.equal(hash(await readFile(path.join(root, file))), expected);
const mime = {'.js':'application/javascript','.css':'text/css','.html':'text/html','.json':'application/json','.svg':'image/svg+xml','.woff2':'font/woff2','.png':'image/png','.ico':'image/x-icon','.webmanifest':'application/manifest+json','.wasm':'application/wasm','.webp':'image/webp'};
const server = createServer(async (req, res) => {
  try {
    if (!['GET','HEAD'].includes(req.method)) {res.writeHead(405);return res.end();}
    let file = decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname).slice(1);
    if (!file || (!path.extname(file) && !Object.hasOwn(manifest,file))) file='index.html';
    const target = path.resolve(root,file);
    if (!target.startsWith(root+path.sep) || !Object.hasOwn(manifest,file)) {res.writeHead(404);return res.end();}
    const bytes=await readFile(target);assert.equal(hash(bytes),manifest[file]);
    res.writeHead(200,{'content-type':mime[path.extname(file)]??'application/octet-stream','cache-control':'no-store'});
    res.end(req.method==='HEAD'?undefined:bytes);
  } catch {res.writeHead(500);res.end();}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const site='http://127.0.0.1:'+server.address().port;
const results=[], errors=[], external=[], blockedWidgets=[], responses=[], wire=[];
let browser, owner;
function totp(secret) {
 const chars='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';let bits='';
 for(const c of secret.replace(/=+$/,'').toUpperCase())bits+=chars.indexOf(c).toString(2).padStart(5,'0');
 const key=Buffer.from(bits.match(/.{8}/g).map(v=>parseInt(v,2))),step=Buffer.alloc(8);
 step.writeBigUInt64BE(BigInt(Math.floor(Date.now()/30000)));
 const digest=createHmac('sha1',key).update(step).digest(),i=digest[19]&15;
 return String((digest.readUInt32BE(i)&0x7fffffff)%1000000).padStart(6,'0');
}
const check=(profile,mode,name,ok=true)=>{assert.equal(ok,true,name);results.push({profile,mode,name});};
const pause=()=>{let resolve;const promise=new Promise(r=>resolve=r);return{promise,resolve};};
try {
 owner=await chromium.launchServer({channel:'chrome',headless:true,host:'127.0.0.1',args:['--disable-background-networking','--disable-component-update','--disable-sync','--family-qa-owner='+input.browserNonce+'-copy275']});
 const parts=execFileSync('/bin/ps',['-o','pid=,ppid=,pgid=,uid=,lstart=','-p',String(owner.process().pid)],{encoding:'utf8',env:{...process.env,LC_ALL:'C'}}).trim().split(/\s+/);
 const [pid,parent_pid,pgid,uid]=parts.slice(0,4).map(Number);assert.equal(pid,owner.process().pid);assert.equal(parent_pid,process.pid);assert.equal(pgid,pid);assert.equal(uid,process.getuid());
 await writeFile(output+'/chromium-owner-private.json',JSON.stringify({format:'family-booking-chromium-owner.v1',nonce:input.browserNonce,parent_pid,pid,pgid,uid,lstart:parts.slice(4).join(' ')})+'\n',{mode:0o600});
 browser=await chromium.connect(owner.wsEndpoint());
 for(const [profile, viewport] of [['desktop',{width:1440,height:1000}],['phone',{width:390,height:844}]]) {
  const actor=input.actors[profile];
  for(const mode of input.modes) {
   const context=await browser.newContext({viewport,serviceWorkers:'block',locale:'en-US',hasTouch:profile==='phone',isMobile:profile==='phone'}),page=await context.newPage();
   context.setDefaultTimeout(45000);
   const calls=[],gate=pause();let armed=false,held=false,once=false,operation,scope;
   page.on('pageerror',e=>errors.push({profile,mode,message:e.message}));
   page.on('response',r=>{if(r.url().startsWith(input.api)&&r.status()>=400)responses.push({profile,mode,status:r.status(),path:new URL(r.url()).pathname});});
   await context.routeWebSocket('**/*',ws=>{const u=new URL(ws.url());if(u.hostname!=='127.0.0.1')external.push(u.origin);ws.close();});
   await context.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url());
    if(url.origin===site)return route.continue();
    if(url.origin!==input.api){
     if(url.origin==='https://api.frankfurter.dev'&&url.pathname==='/v2/rates'&&req.method()==='GET'){
      assert(!req.headers().authorization&&!req.headers().apikey&&!req.postData());
      blockedWidgets.push({profile,mode,origin:url.origin,path:url.pathname});
     }else external.push(url.origin);
     return route.abort();
    }
    const rpc=url.pathname.split('/').pop();
    calls.push({path:url.pathname,query:url.search,method:req.method()});
    if(rpc==='copy_family_trip_with_fx_v2'&&req.method()==='POST'){
     const body=req.postDataJSON();operation=body.p_operation_id;scope=body.p_scope;
     wire.push({profile,mode,body});
     if(!once&&(mode==='lost'||mode==='absent')){
      once=true;if(mode==='lost'){const response=await route.fetch();assert.equal(response.status(),200);await response.dispose();}
      return route.abort('failed');
     }
    }
    if(armed&&!held&&mode==='revoked'&&url.pathname==='/rest/v1/trips'&&req.method()==='GET'&&url.searchParams.get('id')!=='eq.'+input.trip&&url.searchParams.has('id')){
     held=true;const response=await route.fetch();assert.equal(response.status(),200);await gate.promise;return route.fulfill({response});
    }
    return route.continue();
   });
   async function login(){
    await page.goto(site+'/login');
    await page.locator('input[type="email"]').fill(actor.email);await page.locator('input[type="password"]').fill(actor.password);
    await page.locator('button[type="submit"]:visible').click();await page.locator('input[autocomplete="one-time-code"]').waitFor();
    await page.locator('input[autocomplete="one-time-code"]').fill(totp(actor.secret));await page.locator('button[type="submit"]:visible').click();
    await page.waitForURL('**/dashboard');await page.getByText(input.title,{exact:true}).first().waitFor();
   }
   async function open(){
    if(profile==='desktop'){
     const card=page.locator('.trip-card, .hero-trip').filter({has:page.getByRole('heading',{name:input.title,exact:true})}).first();
     await card.getByRole('button',{name:'Duplicate',exact:true}).click();
    }else{
     const card=page.locator('[data-long-press]').filter({has:page.getByText(input.title,{exact:true})}).first();
     await card.dispatchEvent('contextmenu');await page.getByRole('button',{name:'Duplicate',exact:true}).last().click();
    }
    await page.getByRole('dialog',{name:'Copy this trip?',exact:true}).waitFor();
   }
   try {
    await login();check(profile,mode,'actual_password_and_TOTP_login');
    await open();const dialog=page.getByRole('dialog',{name:'Copy this trip?',exact:true});
    const box=await dialog.boundingBox();check(profile,mode,'copy_dialog_fits_viewport',box.x>=0&&box.width<=viewport.width+1&&box.x+box.width<=viewport.width+1);
    await page.screenshot({path:output+'/'+profile+'-'+mode+'-initial.png'});
    const before=calls.filter(c=>c.path.endsWith('/copy_family_trip_with_fx_v2')).length;
    check(profile,mode,'opening_never_sends',before===0);armed=true;
    await dialog.getByRole('button',{name:'Copy trip',exact:true}).click();
    if(mode==='lost'||mode==='absent'){
     await dialog.getByRole('alert').waitFor();await dialog.getByRole('button',{name:'Check saved result',exact:true}).waitFor();
     const count=wire.filter(v=>v.profile===profile&&v.mode===mode).length;await page.waitForTimeout(200);
     check(profile,mode,'uncertain_copy_never_automatically_retried',wire.filter(v=>v.profile===profile&&v.mode===mode).length===count);
     await page.reload();await page.getByText(input.title,{exact:true}).first().waitFor();await open();
     await dialog.getByRole('button',{name:'Check saved result',exact:true}).click();
     if(mode==='absent'){
      await dialog.getByRole('alert').waitFor();await dialog.getByRole('button',{name:'Retry saved copy',exact:true}).click();
     }
    }else if(mode==='revoked'){
     await page.waitForFunction(()=>true);for(let n=0;!held&&n<200;n++)await new Promise(r=>setTimeout(r,50));assert(held,'Destination read must reach actual REST');
     const session=await page.evaluate(()=>Object.entries(localStorage).map(([k,v])=>{try{return k.startsWith('sb-')&&k.endsWith('-auth-token')?JSON.parse(v):null}catch{return null}}).find(v=>v?.access_token));
     const revoked=await fetch(input.api+'/auth/v1/logout?scope=local',{method:'POST',headers:{apikey:input.publicKey,authorization:'Bearer '+session.access_token}});assert.equal(revoked.status,204);gate.resolve();
     await dialog.getByRole('alert').waitFor();check(profile,mode,'revoked_confirmation_cannot_publish_success',await page.getByText('Trip copied!',{exact:true}).count()===0);
     await page.screenshot({path:output+'/'+profile+'-'+mode+'-held.png'});
     check(profile,mode,'revoked_confirmation_never_sends_a_second_copy',wire.filter(v=>v.profile===profile&&v.mode===mode).length===1);
     continue;
    }
    await page.getByText('Trip copied!',{exact:true}).waitFor();await dialog.waitFor({state:'detached'});
    const sends=wire.filter(v=>v.profile===profile&&v.mode===mode);check(profile,mode,'only_explicit_expected_copy_sends',sends.length===(mode==='absent'?2:1));
    check(profile,mode,'retry_keeps_exact_operation_and_scope',sends.every(v=>JSON.stringify(v.body)===JSON.stringify(sends[0].body)));
    check(profile,mode,'current_destination_and_list_are_real_reads',calls.some(c=>c.path==='/rest/v1/trips'&&new URLSearchParams(c.query).has('id')&&new URLSearchParams(c.query).get('id')!=='eq.'+input.trip)&&calls.some(c=>c.path==='/rest/v1/trips'&&new URLSearchParams(c.query).has('family_id')));
    await page.screenshot({path:output+'/'+profile+'-'+mode+'-complete.png'});
    check(profile,mode,'no_uncaught_browser_errors',errors.filter(v=>v.profile===profile&&v.mode===mode).length===0);
   }catch(e){
    await writeFile(output+'/'+profile+'-'+mode+'-failure-private.json',JSON.stringify({message:String(e),url:page.url(),text:(await page.locator('body').innerText()).slice(0,20000),responses,errors,calls},null,2),{mode:0o600});
    await page.screenshot({path:output+'/'+profile+'-'+mode+'-failure.png'});throw e;
   }finally{gate.resolve();await context.close();}
  }
 }
 assert.deepEqual(external,[]);
 await writeFile(output+'/browser-proof.json',JSON.stringify({format:'family.copy-site275-browser.v1',complete:true,actual_compiled_App:true,real_Auth_and_SDK_readers:true,checks:results,check_count:results.length,external_requests:external,blocked_public_rate_widget_requests:blockedWidgets,uncaught_errors:errors,profiles:['desktop','phone'],modes:input.modes,release_execution_ready:false},null,2)+'\n',{mode:0o600});
 await writeFile(output+'/copy-wire-private.json',JSON.stringify(wire,null,2)+'\n',{mode:0o600});
 console.log(JSON.stringify({complete:true,checks:results.length,profiles:2,modes:input.modes.length}));
} finally {
 await writeFile(output+'/browser-diagnostics-private.json',JSON.stringify({errors,external,blockedWidgets,responses},null,2)+'\n',{mode:0o600});
 await browser?.close();await owner?.close();await new Promise(resolve=>server.close(resolve));
}
