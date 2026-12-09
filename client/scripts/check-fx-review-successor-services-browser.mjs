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
assert(inputPath.startsWith('/private/tmp/family-fx-review-successor277-') && path.basename(inputPath) === 'browser-input-private.json');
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
const successors=[];
const results=[], errors=[], external=[], calls=[], commands=[], blockedWidgets=[], blockedTiles=[], routingErrors=[];
let browser, owner;
const check=(profile,name,ok=true)=>{assert.equal(ok,true,name);results.push({profile,name});};
const save=(name,v)=>writeFile(output+'/'+name,JSON.stringify(v,null,2)+'\n',{mode:0o600});
async function until(fn,timeout=45000){const start=Date.now();while(Date.now()-start<timeout){const value=await fn();if(value)return value;await new Promise(r=>setTimeout(r,100));}throw Error('Expected App state did not arrive');}
function totp(secret){let bits='';for(const c of secret.replace(/=+$/,'').toUpperCase())bits+='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5,'0');const key=Buffer.from(bits.match(/.{8}/g).map(v=>parseInt(v,2))),step=Buffer.alloc(8);step.writeBigUInt64BE(BigInt(Math.floor(Date.now()/30000)));const digest=createHmac('sha1',key).update(step).digest(),i=digest[19]&15;return String((digest.readUInt32BE(i)&0x7fffffff)%1000000).padStart(6,'0');}
async function localRows(page,table){return page.evaluate(async table=>{const rows=[];for(const {name}of await indexedDB.databases()){if(!name?.startsWith('trek-offline-f1-'))continue;const db=await new Promise((resolve,reject)=>{const q=indexedDB.open(name);q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error)});try{if(!db.objectStoreNames.contains(table))continue;rows.push(...await new Promise((resolve,reject)=>{const q=db.transaction(table).objectStore(table).getAll();q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error)}));}finally{db.close();}}return rows;},table);}
try{
 owner=await chromium.launchServer({channel:'chrome',headless:true,host:'127.0.0.1',args:['--disable-background-networking','--disable-component-update','--disable-sync','--family-qa-owner='+input.browserNonce+'-fxreviewsuccessor277']});
 const parts=execFileSync('/bin/ps',['-o','pid=,ppid=,pgid=,uid=,lstart=','-p',String(owner.process().pid)],{encoding:'utf8',env:{...process.env,LC_ALL:'C'}}).trim().split(/\s+/);const[pid,parent_pid,pgid,uid]=parts.slice(0,4).map(Number);assert.equal(parent_pid,process.pid);assert.equal(pgid,pid);assert.equal(uid,process.getuid());
 await save('chromium-owner-private.json',{format:'family-booking-chromium-owner.v1',nonce:input.browserNonce,parent_pid,pid,pgid,uid,lstart:parts.slice(4).join(' ')});browser=await chromium.connect(owner.wsEndpoint());
 for(const [profile,viewport]of[['desktop',{width:1440,height:1000}],['phone',{width:390,height:844}]]){
  const context=await browser.newContext({viewport,serviceWorkers:'block',locale:'en-US',hasTouch:profile==='phone',isMobile:profile==='phone'}),page=await context.newPage(),actor=input.actor,trip=input.trips[profile];context.setDefaultTimeout(45000);
  let lose=false,lost=false;
  page.on('pageerror',e=>errors.push({profile,message:e.message}));
  await context.routeWebSocket('**/*',ws=>{if(new URL(ws.url()).hostname!=='127.0.0.1')external.push(ws.url());ws.close()});
  context.on('response',response=>{const req=response.request(),url=new URL(req.url());if(url.origin===input.api)calls.push({profile,path:url.pathname,method:req.method(),status:response.status()});});
  await context.route('**/*',async route=>{const req=route.request(),url=new URL(req.url());try{
   if(url.origin===site)return route.continue();
   if(url.origin!==input.api){if(url.origin==='https://api.frankfurter.dev'&&url.pathname==='/v2/rates'&&req.method()==='GET'){assert(!req.headers().authorization&&!req.headers().apikey);blockedWidgets.push({profile,path:url.pathname});}else if(url.origin==='https://tile.openstreetmap.org'&&/^\/\d+\/\d+\/\d+\.png$/.test(url.pathname)&&!url.search&&req.method()==='GET'){assert(!req.headers().authorization&&!req.headers().apikey);blockedTiles.push({profile,path:url.pathname});}else external.push(url.origin);return route.abort();}
   const rpc=url.pathname.split('/').pop();
   if(/^review_family_expense_fx_(command|delete)_v1$/.test(rpc)&&req.method()==='POST'){
    commands.push({profile,body:req.postDataJSON()});
    if(lose){const response=await route.fetch({maxRetries:0,maxRedirects:0,timeout:35000});if(response.status()!==200)await save('rejected-review-private.json',{status:response.status(),body:await response.json(),request:req.postDataJSON()});assert.equal(response.status(),200);lose=false;lost=true;await response.dispose();return route.abort('failed');}
   }
   return route.continue();
  }catch(e){routingErrors.push({profile,path:url.pathname,error_name:e.name});await route.abort('failed').catch(()=>{});}});
  const session=()=>page.evaluate(()=>Object.entries(localStorage).map(([k,v])=>{try{return k.startsWith('sb-')&&k.endsWith('-auth-token')?JSON.parse(v):null}catch{return null}}).find(v=>v?.access_token));
  const sid=s=>JSON.parse(Buffer.from(s.access_token.split('.')[1],'base64url')).session_id;
  async function login(){await page.goto(site+'/login');await page.locator('input[type=email]').fill(actor.email);await page.locator('input[type=password]').fill(actor.password);await page.locator('button[type=submit]:visible').click();await page.locator('input[autocomplete=one-time-code]').waitFor();await page.locator('input[autocomplete=one-time-code]').fill(totp(actor.secret));await page.locator('button[type=submit]:visible').click();await page.waitForURL('**/dashboard');return session();}
  async function newSignIn(){const old=await session();await page.goto(site+'/dashboard');if(profile==='phone')await page.getByRole('button',{name:'Profile',exact:true}).click();else await page.locator('nav').getByRole('button',{name:new RegExp(actor.email.split('@')[0])}).click();const done=page.waitForResponse(r=>new URL(r.url()).pathname==='/auth/v1/logout');await page.getByRole('button',{name:/^Log ?out$/i}).last().click();assert.equal((await done).status(),204);await page.waitForURL('**/login');await until(async()=>!(await session()));const current=await login();assert.notEqual(sid(old),sid(current));const denied=await fetch(input.api+'/rest/v1/rpc/get_family_expense_snapshot_v3',{method:'POST',headers:{apikey:input.publicKey,authorization:'Bearer '+old.access_token,'content-type':'application/json'},body:JSON.stringify({p_trip_id:trip})});assert([400,401,403].includes(denied.status));await denied.arrayBuffer();successors.push({profile,old_session:sid(old),new_session:sid(current)});}
  async function costs(){const direct=page.getByRole('button',{name:'Costs',exact:true}).last(),more=page.getByRole('button',{name:'More',exact:true});await until(async()=>await direct.isVisible()||await more.isVisible());if(await direct.isVisible())await direct.click();else{await more.click();await page.getByRole('dialog').getByRole('button',{name:/^Costs(?:\s|\d|$)/}).click();}await page.getByRole('button',{name:'Expense proposals',exact:true}).waitFor();}
  async function select(case_){await page.getByRole('button',{name:'Expense proposals',exact:true}).click();const dialog=page.getByRole('dialog',{name:'Expense proposals',exact:true});await dialog.waitFor();await until(async()=>await dialog.getByRole('button',{name:'Reload proposals',exact:true}).isEnabled());const buttons=dialog.getByRole('navigation',{name:'Pending expense proposals'}).getByRole('button'),count=await buttons.count();let found=false;
   for(let i=0;i<count;i++){await buttons.nth(i).click();const details=dialog.getByRole('region',{name:'Expense proposal details'});await details.waitFor();await until(async()=>await dialog.getByRole('button',{name:'Approve proposal',exact:true}).isEnabled());if(await details.getByRole('heading',{name:case_.name,exact:true}).count()){found=true;break;}}
   assert(found,'Pending exact proposal must be reachable');return dialog;
  }
  try{
   await page.goto(site+'/login');await page.locator('input[type=email]').fill(actor.email);await page.locator('input[type=password]').fill(actor.password);await page.locator('button[type=submit]:visible').click();await page.locator('input[autocomplete=one-time-code]').waitFor();await page.locator('input[autocomplete=one-time-code]').fill(totp(actor.secret));await page.locator('button[type=submit]:visible').click();await page.waitForURL('**/dashboard');check(profile,'actual_UI_password_and_TOTP');
   for(const case_ of input.cases[profile]){
    await page.goto(site+'/trips/'+case_.trip);await costs();
    const before=commands.filter(v=>v.profile===profile).length,dialog=await select(case_),details=dialog.getByRole('region',{name:'Expense proposal details'}),text=await details.innerText();
    check(profile,case_.name+'_exact_proposal_visible',text.includes('12.34 EUR')&&text.includes('Alex Author')&&text.includes('Recorded proposal note')&&text.includes('1 retained receipt')&&/1 EUR = 1\.25(?:000000)? USD/.test(text));
    check(profile,case_.name+'_no_author_Auth_scope_in_DOM',!text.includes(actor.id)&&!text.includes(actor.person)&&!text.includes(case_.proposal));
    if(case_.lost){const box=await dialog.boundingBox();check(profile,'review_dialog_stays_inside_viewport',!!box&&box.x>=0&&box.y>=0&&box.x+box.width<=viewport.width&&box.y+box.height<=viewport.height);await dialog.screenshot({path:output+'/'+profile+'-proposal-review.png'});}
    await dialog.getByLabel('Decision note (optional)').fill('Reviewed exact original');lose=case_.lost;await dialog.getByRole('button',{name:case_.accept?'Approve proposal':'Reject proposal',exact:true}).click();
    if(case_.lost){await until(()=>{assert.equal(routingErrors.length,0,'Actual review response failed; see private diagnostics');return lost;});await until(async()=>(await localRows(page,'mutationQueue')).length>0);await newSignIn();check(profile,case_.name+'_real_successor_and_revoked_predecessor');await page.goto(site+'/trips/'+case_.trip);const inspect=page.getByRole('button',{name:'Check original FX expense review',exact:true});await inspect.waitFor();await inspect.click();await until(async()=>(await localRows(page,'mutationQueue')).length===0);await costs();check(profile,'successor_UI_inspection_recovers_actual_lost_review_without_resend',commands.filter(v=>v.profile===profile).length===before+1);}
    else{await dialog.getByText(`Expense proposal ${case_.accept?'approved':'rejected'}. Current expenses have been refreshed.`,{exact:true}).waitFor();check(profile,case_.name+'_completed_after_current_publication',await dialog.getByRole('button',{name:'Approve proposal',exact:true}).isDisabled());await dialog.getByRole('button',{name:'Close',exact:true}).click();}
    check(profile,case_.name+'_only_one_financial_dispatch',commands.filter(v=>v.profile===profile).length===before+1);
    const command=commands.filter(v=>v.profile===profile).at(-1).body.p_command;assert.equal(command.proposal_id,case_.proposal);assert.equal(command.accept,case_.accept);assert.equal(command.note,'Reviewed exact original');
   }
   await page.screenshot({path:output+'/'+profile+'-review-complete.png',fullPage:true});check(profile,'no_uncaught_App_errors',!errors.some(v=>v.profile===profile));
  }catch(e){await save(profile+'-failure-private.json',{message:String(e),url:page.url(),text:(await page.locator('body').innerText()).slice(0,25000),calls,errors,external});await page.screenshot({path:output+'/'+profile+'-failure.png',fullPage:true});throw e;}
  finally{await context.close();}
 }
 assert.deepEqual(errors,[]);assert.deepEqual(external,[]);assert.deepEqual(routingErrors,[]);await save('browser-proof.json',{format:'family.fx-review-successor277-browser.v1',complete:true,checks:results,check_count:results.length,profiles:['desktop','phone'],uncaught_errors:errors,external_requests:external,blocked_public_rate_widgets:blockedWidgets,blocked_public_map_tiles:blockedTiles,actual_compiled_App:true,real_UI_Auth_SDK_and_services:true,author_proposals_seeded_through_actual_HTTP:true});await save('commands-private.json',commands);await save('review-successors-private.json',successors);console.log(JSON.stringify({complete:true,checks:results.length}));
}finally{await save('browser-diagnostics-private.json',{errors,external,calls,routingErrors});await browser?.close();await owner?.close();await new Promise(resolve=>server.close(resolve));}
