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
assert(inputPath.startsWith('/private/tmp/family-fx-forms-site275-') && path.basename(inputPath) === 'browser-input-private.json');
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
 owner=await chromium.launchServer({channel:'chrome',headless:true,host:'127.0.0.1',args:['--disable-background-networking','--disable-component-update','--disable-sync','--family-qa-owner='+input.browserNonce+'-fxforms275']});
 const parts=execFileSync('/bin/ps',['-o','pid=,ppid=,pgid=,uid=,lstart=','-p',String(owner.process().pid)],{encoding:'utf8',env:{...process.env,LC_ALL:'C'}}).trim().split(/\s+/);const[pid,parent_pid,pgid,uid]=parts.slice(0,4).map(Number);assert.equal(parent_pid,process.pid);assert.equal(pgid,pid);assert.equal(uid,process.getuid());
 await save('chromium-owner-private.json',{format:'family-booking-chromium-owner.v1',nonce:input.browserNonce,parent_pid,pid,pgid,uid,lstart:parts.slice(4).join(' ')});browser=await chromium.connect(owner.wsEndpoint());
 for(const [profile,viewport]of[['desktop',{width:1440,height:1000}],['phone',{width:390,height:844}]]){
  const context=await browser.newContext({viewport,serviceWorkers:'block',locale:'en-US',hasTouch:profile==='phone',isMobile:profile==='phone'}),page=await context.newPage(),actor=input.actors[profile],trip=input.trips[profile];context.setDefaultTimeout(45000);
  let lose=false,lost=false;
  page.on('pageerror',e=>errors.push({profile,message:e.message}));
  await context.routeWebSocket('**/*',ws=>{if(new URL(ws.url()).hostname!=='127.0.0.1')external.push(ws.url());ws.close()});
  context.on('response',response=>{const req=response.request(),url=new URL(req.url());if(url.origin===input.api)calls.push({profile,path:url.pathname,method:req.method(),status:response.status()});});
  await context.route('**/*',async route=>{const req=route.request(),url=new URL(req.url());try{if(url.origin===site)return route.continue();if(url.origin==='http://proxy:9000'&&url.pathname.startsWith('/storage/v1/object/sign/family-exports/'+input.family+'/')&&req.method()==='GET'){
    assert(!req.headers().authorization&&!req.headers().apikey);
    const response=await route.fetch({url:input.api+url.pathname+url.search,maxRetries:0,maxRedirects:0});assert.equal(response.status(),200);
    calls.push({profile,path:url.pathname,method:'GET',status:response.status(),owned_internal_storage_transport_mapping:true});return route.fulfill({response});
   }
   if(url.origin!==input.api){if(url.origin==='https://api.frankfurter.dev'&&url.pathname==='/v2/rates'&&req.method()==='GET'){assert(!req.headers().authorization&&!req.headers().apikey);blockedWidgets.push({profile,path:url.pathname});}else if(url.origin==='https://tile.openstreetmap.org'&&/^\/\d+\/\d+\/\d+\.png$/.test(url.pathname)&&!url.search&&req.method()==='GET'){assert(!req.headers().authorization&&!req.headers().apikey);blockedTiles.push({profile,path:url.pathname});}else external.push(url.origin);return route.abort();}
   const rpc=url.pathname.split('/').pop();let operation;
   if(rpc==='save_family_expense_fx_command_v1'&&req.method()==='POST'){const body=req.postDataJSON();commands.push({profile,body});operation=body.p_command.operation_id;}
   if(req.method()==='POST'&&url.pathname.startsWith('/storage/v1/object/trip-files/')){
    const selected=await localRows(page,'familyExpenseUploads');assert(selected.some(v=>v.tripId===trip&&v.original?.fx_selection?.rate==='1.25'&&v.original.desired.total==='0.30'),'FX selection must be retained before Storage upload');check(profile,'original_FX_selection_retained_before_actual_upload');
   }
   if(lose&&rpc==='save_family_expense_fx_command_v1'){const response=await route.fetch({maxRetries:0,maxRedirects:0,timeout:35000});calls.push({profile,path:url.pathname,method:req.method(),status:response.status(),operation,discarded_real_response:true});assert.equal(response.status(),200);lose=false;lost=true;await response.dispose();return route.abort('failed');}
   return await route.continue();
   }catch(e){routingErrors.push({profile,path:url.pathname,method:req.method(),error_name:e.name});await route.abort('failed').catch(()=>{});}
  });
  const session=()=>page.evaluate(()=>Object.entries(localStorage).map(([k,v])=>{try{return k.startsWith('sb-')&&k.endsWith('-auth-token')?JSON.parse(v):null}catch{return null}}).find(v=>v?.access_token));
  async function rpc(name,body){const token=(await session()).access_token;const response=await fetch(input.api+'/rest/v1/rpc/'+name,{method:'POST',headers:{apikey:input.publicKey,authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify(body)});assert.equal(response.status,200,'Fresh '+name);return response.json();}
  const snapshot=()=>rpc('get_family_expense_snapshot_v3',{p_trip_id:trip});
  async function costs(){const direct=page.getByRole('button',{name:'Costs',exact:true}).last(),more=page.getByRole('button',{name:'More',exact:true});await until(async()=>await direct.isVisible()||await more.isVisible());if(await direct.isVisible())await direct.click();else{await more.click();await page.getByRole('dialog').getByRole('button',{name:/^Costs(?:\s|\d|$)/}).click();}await page.getByRole('button',{name:'Add expense',exact:true}).first().waitFor();}
  async function open(name,total,receipt=false){await page.getByRole('button',{name:'Add expense',exact:true}).first().click();await page.getByLabel('Expense name',{exact:true}).fill(name);await page.getByLabel('Total amount',{exact:true}).fill(total);await page.getByRole('combobox',{name:/^Currency/}).selectOption('EUR');const form=page.getByRole('dialog').filter({has:page.getByLabel('Exchange rate',{exact:true})});await form.waitFor();assert(await form.getByRole('button',{name:'Save expense',exact:true}).isDisabled());await page.getByLabel('Exchange rate',{exact:true}).fill('1.25');if(receipt)await page.getByLabel('Add receipt files',{exact:true}).setInputFiles({name:'FX '+profile+' receipt.pdf',mimeType:'application/pdf',buffer:Buffer.from(input.pdfBase64,'base64')});return form;}
  try{
   await page.goto(site+'/login');await page.locator('input[type=email]').fill(actor.email);await page.locator('input[type=password]').fill(actor.password);await page.locator('button[type=submit]:visible').click();await page.locator('input[autocomplete=one-time-code]').waitFor();await page.locator('input[autocomplete=one-time-code]').fill(totp(actor.secret));await page.locator('button[type=submit]:visible').click();await page.waitForURL('**/dashboard');check(profile,'actual_UI_password_and_TOTP');
   await page.goto(site+'/trips/'+trip);await costs();check(profile,'actual_App_FX_Costs_entry');
   let form=await open('FX '+profile+' saved','12.34');await form.getByRole('button',{name:'Save expense',exact:true}).click();await page.getByText('FX '+profile+' saved',{exact:true}).first().waitFor();await until(async()=>(await localRows(page,'mutationQueue')).length===0);
   let current=await snapshot();await save(profile+'-initial-snapshot-private.json',current);
   check(profile,'new_expense_has_exact_source_target_and_manual_rate',current.entries.some(e=>e.state.name==='FX '+profile+' saved'&&e.state.total_minor==='1234'&&e.state.currency_code==='EUR'&&e.fx.rate==='1.25000000'&&e.fx.target.currency_code==='USD'&&e.fx.provenance.kind==='manual'));
   check(profile,'new_expense_only_uses_versioned_FX_command',commands.filter(v=>v.profile===profile).length===1&&!calls.some(v=>v.profile===profile&&/\/save_family_expense_(?:command|bundle)_v1$/.test(v.path)));
   await page.reload();await costs();await page.getByText('FX '+profile+' saved',{exact:true}).first().waitFor();check(profile,'cold_reload_preserves_original_amount_and_rate');
   form=await open('FX '+profile+' retained receipt','0.30',true);lose=true;await form.getByRole('button',{name:'Save expense',exact:true}).click();await until(()=>lost);await until(async()=>(await localRows(page,'mutationQueue')).length>0);check(profile,'discarded_real_commit_retains_pending_original');const sends=commands.filter(v=>v.profile===profile).length;
   await page.reload();const inspect=page.getByRole('button',{name:/^Check (original FX expense result|original FX result|saved FX result|retained FX result|retained expense save|original expense and receipt result)$/});await inspect.waitFor();await inspect.click();await until(async()=>(await localRows(page,'mutationQueue')).length===0);await costs();await page.getByText('FX '+profile+' retained receipt',{exact:true}).first().waitFor();
   check(profile,'cold_inspection_does_not_repeat_financial_save',commands.filter(v=>v.profile===profile).length===sends);current=await snapshot();await save(profile+'-receipt-snapshot-private.json',current);check(profile,'recovered_snapshot_keeps_FX_and_receipt_link',current.counts.receipts===1&&current.counts.fx_facts===2);
   const body=await page.locator('body').innerText();check(profile,'versioned_FX_never_presents_legacy_settlement_amounts',!body.includes('Unknown error')&&!body.includes('10.11')&&!body.includes("Everyone's square")&&!body.includes('Everyone’s square'));
   await page.screenshot({path:output+'/'+profile+'-FX-complete.png',fullPage:true});
   await page.goto(site+'/dashboard');const title=input.title+' '+profile;await page.getByText(title,{exact:true}).first().waitFor();
   if(profile==='desktop'){await page.locator('.trip-card, .hero-trip').filter({has:page.getByRole('heading',{name:title,exact:true})}).first().getByRole('button',{name:'Duplicate',exact:true}).click();}
   else{await page.locator('[data-long-press]').filter({has:page.getByText(title,{exact:true})}).first().dispatchEvent('contextmenu');await page.getByRole('button',{name:'Duplicate',exact:true}).last().click();}
   const copy=page.getByRole('dialog',{name:'Copy this trip?',exact:true});await copy.waitFor();await copy.getByRole('button',{name:'Copy trip',exact:true}).click();await page.getByText('Trip copied!',{exact:true}).waitFor();
   check(profile,'settled_FX_receipt_work_does_not_block_current_copy');
   await page.goto(site+'/admin');if(profile==='phone')await page.getByRole('button',{name:'Open navigation',exact:true}).click();await page.getByRole('button',{name:'Export',exact:true}).click();await page.getByRole('heading',{name:'Family data export',exact:true}).waitFor();
   const jobResponse=page.waitForResponse(r=>r.url()===input.api+'/rest/v1/rpc/request_family_fx_export_v1'&&r.request().method()==='POST');
   await page.getByRole('button',{name:'Request export',exact:true}).click();const queued=await jobResponse;assert.equal(queued.status(),200);const job=await queued.json();assert.equal(job.schema_version,5);
   check(profile,'actual_Export_panel_requests_version5_without_predecessor');
   const dispatched=await fetch(input.api+'/functions/v1/dispatch-family-exports',{method:'POST',headers:{apikey:input.publicKey,'content-type':'application/json','x-cron-secret':input.cronSecret},body:'{}'});const dispatchBody=await dispatched.text();await save(profile+'-dispatch-private.json',{status:dispatched.status,body:dispatchBody});assert.equal(dispatched.status,200);
   const download=page.getByRole('button',{name:'Download',exact:true}).first();await download.waitFor({state:'visible',timeout:90000});
   const event=page.waitForEvent('download');await download.click();const file=await event;assert.equal(await file.failure(),null);const saved=output+'/'+profile+'-managed-export-private.json';await file.saveAs(saved);const bytes=await readFile(saved),document=JSON.parse(bytes);
   assert.equal(document.schema_version,5);assert.equal(document.financial_format,'family.financial-export.v4');assert.equal(document.requester_user_id,actor.id);
   assert(document.tables.trip_expenses.some(v=>v.trip_id===trip&&v.total_minor==='30'));
   assert(document.tables.expense_fx_facts_v1.some(v=>v.trip_id===trip&&v.rate==='1.25000000'&&v.provenance.kind==='manual'&&v.target.currency_code==='USD'));
   assert(document.tables.expense_command_intents_v1.every(v=>v.actor_user_id===actor.id));
   assert(!bytes.includes(Buffer.from(actor.password))&&!bytes.includes(Buffer.from(actor.secret)));
   check(profile,'real_worker_Storage_and_verified_download_preserve_exact_FX_and_own_history');
   await save(profile+'-download-summary.json',{job_id:job.id,sha256:hash(bytes),bytes:bytes.length,schema_version:document.schema_version});

   check(profile,'no_uncaught_App_errors',!errors.some(v=>v.profile===profile));
  }catch(e){await save(profile+'-failure-private.json',{message:String(e),url:page.url(),text:(await page.locator('body').innerText()).slice(0,25000),calls,errors,external});await page.screenshot({path:output+'/'+profile+'-failure.png',fullPage:true});throw e;}
  finally{await context.close();}
 }
 assert.deepEqual(errors,[]);assert.deepEqual(external,[]);assert.deepEqual(routingErrors,[]);await save('browser-proof.json',{format:'family.fx-forms-site275-browser.v1',complete:true,checks:results,check_count:results.length,profiles:['desktop','phone'],uncaught_errors:errors,external_requests:external,blocked_public_rate_widgets:blockedWidgets,blocked_public_map_tiles:blockedTiles,actual_compiled_App:true,real_UI_Auth_SDK_and_services:true});await save('commands-private.json',commands);console.log(JSON.stringify({complete:true,checks:results.length}));
}finally{await save('browser-diagnostics-private.json',{errors,external,calls,routingErrors});await browser?.close();await owner?.close();await new Promise(resolve=>server.close(resolve));}
