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
assert(inputPath.startsWith('/private/tmp/family-fx-receipt-successor276-') && path.basename(inputPath) === 'browser-input-private.json');
const input = JSON.parse(await readFile(inputPath, 'utf8'));
assert.equal(input.api, 'http://127.0.0.1:58071');
assert.match(input.browserNonce, /^[a-f0-9]{32}$/);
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
const results=[], errors=[], external=[], calls=[], commands=[], blockedWidgets=[], blockedTiles=[], routingErrors=[];
let browser, owner;
const check=(profile,name,ok=true)=>{assert.equal(ok,true,name);results.push({profile,name});};
const save=(name,v)=>writeFile(output+'/'+name,JSON.stringify(v,null,2)+'\n',{mode:0o600});
async function until(fn,timeout=45000){const start=Date.now();while(Date.now()-start<timeout){const value=await fn();if(value)return value;await new Promise(r=>setTimeout(r,100));}throw Error('Expected App state did not arrive');}
function totp(secret){let bits='';for(const c of secret.replace(/=+$/,'').toUpperCase())bits+='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5,'0');const key=Buffer.from(bits.match(/.{8}/g).map(v=>parseInt(v,2))),step=Buffer.alloc(8);step.writeBigUInt64BE(BigInt(Math.floor(Date.now()/30000)));const digest=createHmac('sha1',key).update(step).digest(),i=digest[19]&15;return String((digest.readUInt32BE(i)&0x7fffffff)%1000000).padStart(6,'0');}
async function localRows(page,table){return page.evaluate(async table=>{const rows=[];for(const {name}of await indexedDB.databases()){if(!name?.startsWith('trek-offline-f1-'))continue;const db=await new Promise((resolve,reject)=>{const q=indexedDB.open(name);q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error)});try{if(!db.objectStoreNames.contains(table))continue;rows.push(...await new Promise((resolve,reject)=>{const q=db.transaction(table).objectStore(table).getAll();q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error)}));}finally{db.close();}}return rows;},table);}
try{
 owner=await chromium.launchServer({channel:'chrome',headless:true,host:'127.0.0.1',args:['--disable-background-networking','--disable-component-update','--disable-sync','--family-qa-owner='+input.browserNonce+'-fxreceipts276']});
 const parts=execFileSync('/bin/ps',['-o','pid=,ppid=,pgid=,uid=,lstart=','-p',String(owner.process().pid)],{encoding:'utf8',env:{...process.env,LC_ALL:'C'}}).trim().split(/\s+/);const[pid,parent_pid,pgid,uid]=parts.slice(0,4).map(Number);assert.equal(parent_pid,process.pid);assert.equal(pgid,pid);assert.equal(uid,process.getuid());
 await save('chromium-owner-private.json',{format:'family-booking-chromium-owner.v1',nonce:input.browserNonce,parent_pid,pid,pgid,uid,lstart:parts.slice(4).join(' ')});browser=await chromium.connect(owner.wsEndpoint());
 const receiptResults=[];
 for(const [profile,viewport]of[['desktop',{width:1440,height:1000}],['phone',{width:390,height:844}]])for(const case_ of input.cases[profile]){
  const context=await browser.newContext({viewport,serviceWorkers:'block',locale:'en-US',hasTouch:profile==='phone',isMobile:profile==='phone'}),page=await context.newPage(),actor=case_.actor,trip=case_.trip,label=profile+'/'+case_.mode;context.setDefaultTimeout(45000);
  let uploads=0,cut=false,lose=case_.mode==='committed',lost=false;
  page.on('pageerror',e=>errors.push({profile:label,message:e.message}));
  await context.routeWebSocket('**/*',ws=>{if(new URL(ws.url()).hostname!=='127.0.0.1')external.push(ws.url());ws.close()});
  context.on('response',response=>{const req=response.request(),url=new URL(req.url());if(url.origin===input.api)calls.push({profile:label,path:url.pathname,method:req.method(),status:response.status()});});
  await context.route('**/*',async route=>{const req=route.request(),url=new URL(req.url());try{
   if(url.origin===site)return route.continue();
   if(url.origin!==input.api){if(url.origin==='https://api.frankfurter.dev'&&url.pathname==='/v2/rates'&&req.method()==='GET'){assert(!req.headers().authorization&&!req.headers().apikey);blockedWidgets.push({profile:label,path:url.pathname});}else if(url.origin==='https://tile.openstreetmap.org'&&/^\/\d+\/\d+\/\d+\.png$/.test(url.pathname)&&!url.search&&req.method()==='GET'){assert(!req.headers().authorization&&!req.headers().apikey);blockedTiles.push({profile:label,path:url.pathname});}else external.push(url.origin);return route.abort();}
   const rpc=url.pathname.split('/').pop();
   if(url.pathname.startsWith('/storage/v1/object/trip-files/')&&req.method()==='POST'){
    uploads++;if(case_.mode!=='committed'&&!cut&&uploads===(case_.mode==='unbound'?2:1)){cut=true;return route.abort('failed');}
   }
   if(rpc==='save_family_expense_fx_command_v1'&&req.method()==='POST'){
    commands.push({profile:label,body:req.postDataJSON()});if(lose){const response=await route.fetch({maxRetries:0,maxRedirects:0,timeout:35000});if(response.status()!==200)await save('rejected-save-private.json',{status:response.status(),body:await response.json()});assert.equal(response.status(),200);lose=false;lost=true;await response.dispose();return route.abort('failed');}
   }
   return route.continue();
  }catch(e){routingErrors.push({profile:label,path:url.pathname,error_name:e.name});await route.abort('failed').catch(()=>{});}});
  const sent=()=>commands.filter(v=>v.profile===label);
  const session=()=>page.evaluate(()=>Object.entries(localStorage).map(([k,v])=>{try{return k.startsWith('sb-')&&k.endsWith('-auth-token')?JSON.parse(v):null}catch{return null}}).find(v=>v?.access_token));
  const sid=s=>JSON.parse(Buffer.from(s.access_token.split('.')[1],'base64url')).session_id;
  const parent=async()=>{const rows=await localRows(page,'familyExpenseUploads');assert.equal(rows.length,1);return rows[0];};
  const queue=async()=>{const rows=await localRows(page,'mutationQueue');assert.equal(rows.length,1);return rows[0];};
  async function files(){return page.evaluate(async()=>{const result=[];for(const{name}of await indexedDB.databases()){if(!name?.startsWith('trek-offline-f1-'))continue;const db=await new Promise((resolve,reject)=>{const q=indexedDB.open(name);q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error)});try{if(!db.objectStoreNames.contains('familyFileUploads'))continue;const rows=await new Promise((resolve,reject)=>{const q=db.transaction('familyFileUploads').objectStore('familyFileUploads').getAll();q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error)});for(const row of rows){const{blob,...original}=row.original;result.push({...row,original,blobBytes:blob.size,blobSha:Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer()))).map(v=>v.toString(16).padStart(2,'0')).join('')});}}finally{db.close();}}return result;});}
  async function login(){await page.goto(site+'/login');await page.locator('input[type=email]').fill(actor.email);await page.locator('input[type=password]').fill(actor.password);await page.locator('button[type=submit]:visible').click();await page.locator('input[autocomplete=one-time-code]').waitFor();await page.locator('input[autocomplete=one-time-code]').fill(totp(actor.secret));await page.locator('button[type=submit]:visible').click();await page.waitForURL('**/dashboard');return session();}
  async function logout(){await page.goto(site+'/dashboard');if(profile==='phone')await page.getByRole('button',{name:'Profile',exact:true}).click();else await page.locator('nav').getByRole('button',{name:new RegExp(actor.email.split('@')[0])}).click();const done=page.waitForResponse(r=>new URL(r.url()).pathname==='/auth/v1/logout');await page.getByRole('button',{name:/^Log ?out$/i}).last().click();assert.equal((await done).status(),204);await page.waitForURL('**/login');await until(async()=>!(await session()));}
  async function costs(){const direct=page.getByRole('button',{name:'Costs',exact:true}).last(),more=page.getByRole('button',{name:'More',exact:true});await until(async()=>await direct.isVisible()||await more.isVisible());if(await direct.isVisible())await direct.click();else{await more.click();await page.getByRole('dialog').getByRole('button',{name:/^Costs(?:\s|\d|$)/}).click();}await page.getByRole('button',{name:'Add expense',exact:true}).first().waitFor();}
  async function prepare(){await page.getByRole('button',{name:'Prepare expense save',exact:true}).click();await page.getByRole('button',{name:'Retry original FX expense request',exact:true}).waitFor();return queue();}
  try{
   const beforeSession=await login();check(label,'actual_UI_password_TOTP_first_sign_in');
   await page.goto(site+'/trips/'+trip);await costs();await page.getByRole('button',{name:'Add expense',exact:true}).first().click();await page.getByLabel('Expense name',{exact:true}).fill(case_.name);await page.getByLabel('Total amount',{exact:true}).fill('12.34');await page.getByRole('combobox',{name:/^Currency/}).selectOption('EUR');await page.getByLabel('Exchange rate',{exact:true}).fill('1.25');
   const count=case_.mode==='unbound'?2:1,pdf=Buffer.from(input.pdfBase64,'base64');await page.getByLabel('Add receipt files',{exact:true}).setInputFiles(Array.from({length:count},(_,i)=>({name:case_.name+' '+(i+1)+'.pdf',mimeType:'application/pdf',buffer:pdf})));
   await page.getByRole('dialog').filter({has:page.getByLabel('Exchange rate',{exact:true})}).getByRole('button',{name:'Save expense',exact:true}).click();
   await until(()=>{assert.equal(routingErrors.length,0,'Transport qualification failed; see private diagnostics');return case_.mode==='committed'?lost:cut;});
   const originalParent=await parent(),parentJson=JSON.stringify(originalParent),firstFiles=await files();assert.equal(firstFiles.length,count);assert(firstFiles.every(f=>f.blobSha===hash(pdf)&&f.original.sha256===hash(pdf)));
   check(label,'exact_FX_parent_and_receipt_bytes_retained_before_failure',originalParent.original.fx_selection.rate==='1.25'&&originalParent.original.desired.total==='12.34');
   await page.reload();let oldOriginal;
   if(case_.mode!=='committed'){
    await page.getByRole('button',{name:'Continue receipt uploads',exact:true}).waitFor();check(label,'cold_unsubmitted_draft_never_dispatches_financial_save',sent().length===0);assert.equal(JSON.stringify(await parent()),parentJson);
    if(case_.mode==='unbound'){const current=await files();check(label,'partial_registration_survives_reload',current.filter(f=>f.state==='registered').length===1);}
    else{await page.getByRole('button',{name:'Continue receipt uploads',exact:true}).click();await page.getByRole('button',{name:'Prepare expense save',exact:true}).waitFor();oldOriginal=(await prepare()).body;assert.equal(oldOriginal.command.scope.session_id,sid(beforeSession));}
   }else{await page.getByRole('button',{name:'Check original FX expense result',exact:true}).first().waitFor();oldOriginal=(await queue()).body;}
   await logout();check(label,'actual_UI_logout_preserves_exact_FX_parent',JSON.stringify(await parent())===parentJson);
   const afterSession=await login();check(label,'actual_UI_successor_has_new_session',sid(afterSession)!==sid(beforeSession));
   const refusal=await fetch(input.api+'/rest/v1/rpc/get_family_expense_snapshot_v3',{method:'POST',headers:{apikey:input.publicKey,authorization:'Bearer '+beforeSession.access_token,'content-type':'application/json'},body:JSON.stringify({p_trip_id:trip})});check(label,'revoked_predecessor_cannot_read_sensitive_snapshot',[400,401,403].includes(refusal.status));await refusal.arrayBuffer();
   await page.goto(site+'/trips/'+trip);
   if(case_.mode==='unbound'){
    await page.getByRole('button',{name:'Continue receipt uploads',exact:true}).click();await page.getByRole('button',{name:'Prepare expense save',exact:true}).waitFor();check(label,'receipt_continuation_alone_does_not_submit_money',sent().length===0);const row=await prepare();oldOriginal=row.body;
    check(label,'unbound_parent_stays_old_while_explicit_preparation_uses_successor',JSON.stringify(await parent())===parentJson&&row.body.command.scope.session_id===sid(afterSession)&&originalParent.original.scope.session_id===sid(beforeSession));
    check(label,'preparation_alone_does_not_submit_money',sent().length===0);await page.getByRole('button',{name:'Retry original FX expense request',exact:true}).click();
   }else{
    await page.getByRole('button',{name:'Check original FX expense result',exact:true}).first().click();
    if(case_.mode==='unknown'){
     await page.getByText('The original save is still unresolved. This sign-in can check or cancel it, but cannot submit the previous sign-in’s request.',{exact:true}).waitFor();check(label,'successor_unknown_inspection_never_resends',sent().length===0&&JSON.stringify((await queue()).body)===JSON.stringify(oldOriginal));assert.equal(await page.getByRole('button',{name:'Retry original FX expense request',exact:true}).count(),0);
     await page.getByRole('button',{name:'Cancel original FX expense change…',exact:true}).click();await page.getByRole('button',{name:'Confirm cancellation',exact:true}).click();
    }
   }
   await until(async()=>(await localRows(page,'mutationQueue')).length===0);await costs();
   const now=await session(),response=await fetch(input.api+'/rest/v1/rpc/get_family_expense_snapshot_v3',{method:'POST',headers:{apikey:input.publicKey,authorization:'Bearer '+now.access_token,'content-type':'application/json'},body:JSON.stringify({p_trip_id:trip})});assert.equal(response.status,200);const snapshot=await response.json();
   const finalFiles=await files();assert.equal(finalFiles.length,count);assert(finalFiles.every(f=>f.state==='confirmed'&&f.blobSha===hash(pdf)&&f.result));assert.equal(JSON.stringify(await parent()),parentJson);
   const entry=snapshot.entries.find(e=>e.state.name===case_.name);check(label,'terminal_snapshot_exact_money_FX_and_receipts',case_.mode==='unknown'?!entry&&snapshot.counts.receipts===0:!!entry&&entry.state.total_minor==='1234'&&entry.fx.rate==='1.25000000'&&entry.fx.target.currency_code==='USD'&&snapshot.counts.receipts===count);
   check(label,'financial_send_count_matches_only_explicit_original',sent().length===(case_.mode==='unknown'?0:1));check(label,'original_receipt_bytes_confirmed_without_replacement',finalFiles.every(f=>firstFiles.some(old=>old.id===f.id&&old.originalKey===f.originalKey&&old.blobSha===f.blobSha)));
   const archive=(await localRows(page,'syncMeta')).find(m=>m.tripId===-4)?.familyBookingCreationArchive?.expense_fx_commands?.find(e=>e.id===originalParent.id);assert(archive);assert.equal(JSON.stringify(archive.row.body),JSON.stringify(oldOriginal));check(label,'terminal_archive_keeps_exact_financial_original',archive.state===(case_.mode==='unknown'?'cancelled':'committed'));
   receiptResults.push({profile,mode:case_.mode,actor_id:actor.id,operation_id:originalParent.id,old_session:sid(beforeSession),new_session:sid(afterSession),token:now.access_token,files:finalFiles});await save('receipt-results-private.json',receiptResults);await page.screenshot({path:output+'/'+profile+'-'+case_.mode+'-complete.png',fullPage:true});check(label,'no_uncaught_App_errors',!errors.some(e=>e.profile===label));
  }catch(e){await save(profile+'-'+case_.mode+'-failure-private.json',{message:String(e),text:(await page.locator('body').innerText()).slice(0,25000),calls,errors,external});await page.screenshot({path:output+'/'+profile+'-'+case_.mode+'-failure.png',fullPage:true});throw e;}
  finally{await context.close();}
 }
 assert.deepEqual(errors,[]);assert.deepEqual(external,[]);assert.deepEqual(routingErrors,[]);await save('browser-proof.json',{format:'family.fx-receipt-successor276-browser.v1',complete:true,checks:results,check_count:results.length,profiles:['desktop','phone'],actual_compiled_App:true,real_UI_password_TOTP_logout_and_successor_sign_in:true,uncaught_errors:errors,external_requests:external,blocked_public_rate_widgets:blockedWidgets,blocked_public_map_tiles:blockedTiles});await save('commands-private.json',commands);console.log(JSON.stringify({complete:true,checks:results.length}));
}finally{await save('browser-diagnostics-private.json',{errors,external,calls,routingErrors});await browser?.close();await owner?.close();await new Promise(resolve=>server.close(resolve));}
