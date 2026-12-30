/** Exact shipped306 App starting on fresh owned343, then345/343/345 services. No hosted egress or API mocks. */
import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir,realpath} from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {expect as baseExpect} from '@playwright/test';
import {launchOwnedBrowser,login,until} from './helpers/compiledHistoryApp303.mjs';
const expect=baseExpect.configure({timeout:30000});
const input=JSON.parse(await readFile(process.argv[2],'utf8')),hash=b=>createHash('sha256').update(b).digest('hex');
await mkdir(input.output,{recursive:true,mode:0o700});
const root=await realpath(input.artifact),policy=JSON.parse(await readFile(new URL('../corePrimaryProfiles.json',import.meta.url),'utf8'));
assert.equal(root,'/Users/Misael/.codex/worktrees/family-site-worker-b-20261118/FamilyTravelSite-trek-5.1.4/fx-export-preservation-ax843i65/triprefresh306-production-candidate-9ba043ddc4177801/dist');
assert.equal(input.manifest_sha256,'44ee705c02201099a132e95eae1e42d9a14529f144d7bd122ca61afa6664bda4');assert.equal(Object.keys(input.manifest).length,3827);
assert.equal(input.source_commit,'9b39c88848370a3ffe79bdfa8ebc9dca651448dc');
assert.equal(hash(input.api),policy.originSha256);assert.equal(hash(input.site),policy.productionSiteSha256);assert.equal(input.owned_api,'http://127.0.0.1:58071');
assert(/^http:\/\/127\.0\.0\.1:[0-9]+$/.test(input.control));
const canonical='{'+Object.keys(input.manifest).sort().map(k=>JSON.stringify(k)+': '+JSON.stringify(input.manifest[k])).join(', ')+'}';
assert.equal(hash(canonical),input.manifest_sha256);
for(const [name,digest]of Object.entries(input.manifest)){assert(!name.includes('..')&&!path.isAbsolute(name));assert.equal(await realpath(path.join(root,name)),path.join(root,name));assert.equal(hash(await readFile(path.join(root,name))),digest);}
const checks=[],pageErrors=[],denied=[],requests=[],windows=[];let browser,owner,complete=false;
const record=(profile,name)=>{checks.push({profile,name});console.log(JSON.stringify({profile,passed:name}));};
async function control(profile,action){const window=['first345','return343','readmit345'].includes(action)?{profile,action,started:Date.now(),ended:null}:null;if(window)windows.push(window);try{const r=await fetch(input.control,{method:'POST',headers:{authorization:'Bearer '+input.capability,'content-type':'application/json'},body:JSON.stringify({profile,action})});assert.equal(r.status,200);return await r.json();}finally{if(window)window.ended=Date.now();}}
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.webmanifest':'application/manifest+json','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.webp':'image/webp','.woff2':'font/woff2','.woff':'font/woff','.ttf':'font/ttf','.ico':'image/x-icon','.wasm':'application/wasm'};
async function newTrip(page,profile,phase){
 const before=await control(profile,'facts'),title='Shipped306 '+profile+' on '+phase+' trip '+before.trips;
 const buttons=page.getByRole('button',{name:/New Trip/i});await until(async()=>await buttons.count()>0);
 let chosen;for(const b of await buttons.all())if(await b.isVisible()){chosen=b;break;}assert(chosen);await chosen.click();
 await page.getByLabel(/^Title/).fill(title);await page.getByLabel('Description',{exact:true}).fill('Synthetic old306 compatibility');
 await page.getByLabel('Number of days',{exact:false}).fill('3');
 await page.getByRole('button',{name:'Continue',exact:true}).click();await page.getByRole('button',{name:'Japan (JP)',exact:true}).click();
 await page.getByRole('button',{name:'Continue',exact:true}).click();await page.getByRole('button',{name:'Tokyo',exact:true}).click();
 await page.getByRole('button',{name:'Continue',exact:true}).click();await page.getByRole('button',{name:'Continue',exact:true}).click();
 await page.getByRole('button',{name:/^(Propose|Create) trip$/i}).last().click();
 await until(async()=>{const f=await control(profile,'facts');return f.trips===before.trips+1;});
 const back=page.getByRole('button',{name:'Return to trips',exact:true});if(await back.isVisible())await back.click();
 await page.goto(input.site+'/dashboard');await expect(page.getByText(title,{exact:true}).first()).toBeVisible();record(profile,'legacy_New_Trip_and_saved_card_on_'+phase);
}
try{
 ({browser,owner}=await launchOwnedBrowser(input,input.output));
 for(const profile of ['desktop','phone']){
  let inFlight=0;
  async function drained(){let emptySince;await until(async()=>{if(inFlight!==0){emptySince=undefined;return false;}emptySince??=Date.now();return Date.now()-emptySince>=250;});}
  const context=await browser.newContext({viewport:profile==='phone'?{width:390,height:844}:{width:1440,height:1000},serviceWorkers:'block'});
  context.on('page',p=>p.on('pageerror',e=>pageErrors.push({profile,message:e.message})));
  await context.route('**/*',async route=>{try{
   const req=route.request(),u=new URL(req.url());
   if(u.origin===input.site){assert(['GET','HEAD'].includes(req.method()));const requested=decodeURIComponent(u.pathname).replace(/^\//,'');assert(!requested.includes('..'));const name=Object.hasOwn(input.manifest,requested)?requested:'index.html';const bytes=await readFile(path.join(root,name));assert.equal(hash(bytes),input.manifest[name]);return route.fulfill({status:200,contentType:mime[path.extname(name)]??'application/octet-stream',headers:{'cache-control':'no-store'},body:req.method()==='HEAD'?undefined:bytes});}
   if(u.origin===input.api){inFlight++;try{assert(/^\/(auth|rest|storage)\/v1\//.test(u.pathname));const headers={...req.headers()};for(const k of ['host','connection','content-length','origin','referer','sec-fetch-site','sec-fetch-mode','sec-fetch-dest'])delete headers[k];headers.connection='close';if(headers.apikey){assert.equal(headers.apikey,input.public_key);headers.apikey=input.anon;}if(headers.authorization==='Bearer '+input.public_key)headers.authorization='Bearer '+input.anon;
    const response=await context.request.fetch(input.owned_api+u.pathname+u.search,{method:req.method(),headers,data:req.postDataBuffer()??undefined,maxRedirects:0,timeout:45000});const event={profile,method:req.method(),path:u.pathname,status:response.status(),at:Date.now()};if(response.status()>=400){const error=await response.json().catch(()=>({}));event.code=error.code;event.exact_maintenance=error.code==='PT503'&&error.message==='Family maintenance. Requests are paused; retry later.';}requests.push(event);return await route.fulfill({response});}finally{inFlight--;}}
   if(['data:','blob:'].includes(u.protocol))return route.continue();denied.push({profile,origin:u.origin});return route.abort();
  }catch(e){pageErrors.push({profile,message:'route: '+e.message});return route.abort();}});
  const page=await context.newPage();await login(page,input.site,input.actors[profile]);record(profile,'genuine_password_MFA_signin_on_343');assert.equal((await control(profile,'facts')).schema,343);
  await expect(page.getByText('Original transition trip '+profile,{exact:true}).first()).toBeVisible();record(profile,'original_card_on_343');
  await newTrip(page,profile,343);await control(profile,'first345');await page.reload();await expect(page.getByText('Original transition trip '+profile,{exact:true}).first()).toBeVisible();record(profile,'shipped_card_after343_to345');
  await newTrip(page,profile,345);await control(profile,'use');record(profile,'new345_originals_created_by_actual_RPC');
  await control(profile,'return343');await page.reload();await expect(page.getByText('Retained new header '+profile,{exact:true}).first()).toBeVisible();record(profile,'old306_read_after_used343_permission_return');
  await newTrip(page,profile,343);await control(profile,'readmit345');await page.reload();await expect(page.getByText('Retained new creation '+profile,{exact:true}).first()).toBeVisible();record(profile,'old306_read_after345_readmission');
  await newTrip(page,profile,345);await drained();await page.goto('about:blank');await drained();await context.close();
  if(profile==='desktop')await control(profile,'return343');
 }
 assert.deepEqual(pageErrors,[]);for(const r of requests.filter(r=>r.status>=500)){assert(r.status===503&&r.exact_maintenance&&windows.some(w=>w.profile===r.profile&&r.at>=w.started&&r.at<=(w.ended??Date.now())+8000),'Unexpected backend failure');}complete=true;
}catch(error){
 if(browser){const pages=browser.contexts().flatMap(c=>c.pages());for(let i=0;i<pages.length;i++){await pages[i].screenshot({path:path.join(input.output,'failure-'+i+'.png'),fullPage:true}).catch(()=>{});await writeFile(path.join(input.output,'failure-'+i+'-private.txt'),await pages[i].locator('body').innerText().catch(()=>''),{mode:0o600});}}
 throw error;
}finally{
 if(browser)await browser.close();if(owner)await owner.close();
 const proof={format:'family.compatibility343-shipped306-browser.v1',entry_schema:343,complete,checks,page_errors:pageErrors,blocked_external_requests:denied,requests,maintenance_windows:windows,artifact_manifest_sha256:input.manifest_sha256,artifact_source_commit:input.source_commit,real_browser:true,owned_services_only:true,authenticated_tokens_and_business_responses_unchanged:true,hosted_acceptance:false,browser23_downgrade_qualified:false,Chromium_retired:true};
 await writeFile(path.join(input.output,'proof.json'),JSON.stringify(proof,null,2)+'\n',{mode:0o600});
}
