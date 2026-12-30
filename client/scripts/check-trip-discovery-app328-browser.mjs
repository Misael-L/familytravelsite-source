/** Exact compiled ordinary App; only nonce-owned synthetic services and transport faults. */
import { expect as baseExpect } from '@playwright/test';
import assert from 'node:assert/strict';
import { readFile, realpath } from 'node:fs/promises';
import path from 'node:path';
import { artifactServers, hash, launchOwnedBrowser, localRows, login, save, session, until } from './helpers/compiledHistoryApp303.mjs';
const expect=baseExpect.configure({timeout:30000});
const file=path.resolve(process.argv[2]);
assert(file.startsWith('/private/tmp/family-trip-discovery-app328-site-')&&path.basename(file)==='browser-input-private.json');
const input=JSON.parse(await readFile(file,'utf8')),output=path.dirname(file);
assert.equal(input.api,'http://127.0.0.1:58071');
const servers=await artifactServers(input),checks=[],errors=[],external=[],blocked=[],routing=[],calls=[];
let browser,owner,page,currentProfile,markerChecks=0;
const record=(profile,name)=>{assert(!checks.some(c=>c.profile===profile&&c.name===name));checks.push({profile,name});console.log(JSON.stringify({profile,passed:name}));};
async function control(profile,action='facts'){
  const response=await fetch(input.control,{method:'POST',headers:{authorization:'Bearer '+input.capability,'content-type':'application/json'},body:JSON.stringify({profile,action})});
  assert.equal(response.status,200);return response.json();
}
const entries=async(p)=>(await localRows(p,'syncMeta')).find(m=>m.tripId===-4)?.familyBookingCreationArchive?.trip_metadata??[];
async function marker(p,command,cancel=false){
  const e=(await entries(p)).find(e=>e.id===command.operation_id);assert(e);assert.equal(e.state,'pending');
  assert.equal(e.proof.format,cancel?'family.trip-metadata-cancellation-pending.v1':'family.trip-metadata-attempt.v1');
  assert.deepEqual(e.row.body.command,command);markerChecks++;
}
async function openEditor(p,c,phone){
  await p.goto(servers.site+'/trips/'+c.trip);
  if(phone)await p.getByRole('button',{name:'More',exact:true}).last().click();
  await p.getByRole('button',{name:'Trip settings',exact:true}).first().click();
  await p.getByRole('button',{name:'Edit Trip',exact:true}).last().click();
  const editor=p.locator('[data-trip-metadata-editor="'+(phone?'phone':'desktop')+'"]');
  await expect(editor.getByRole('button',{name:'Review trip details',exact:true})).toBeEnabled();return editor;
}
async function review(editor,kind='header'){
  await editor.getByRole('button',{name:kind==='header'?'Review trip details':'Review cover change',exact:true}).click();
  await expect(editor.getByRole('button',{name:'Save change',exact:true})).toBeEnabled();
}
async function saved(editor){await expect(editor.getByText('Saved. The current trip details have been refreshed.',{exact:true})).toBeVisible();}
async function recoverHeld(p,c,action='Check outcome'){
  await p.reload();
  const recovery=p.getByRole('region',{name:'Saved work recovery',exact:true});
  await expect(recovery).toBeVisible();
  const inspect=recovery.getByRole('button',{name:'Inspect retained work',exact:true});
  if(await inspect.isVisible())await inspect.click();
  await recovery.getByRole('button',{name:action,exact:true}).click();
  await until(async()=>!(await localRows(p,'mutationQueue')).length);
  await expect(p.getByRole('button',{name:currentProfile==='phone'?'More':'Trip settings',exact:true}).first()).toBeVisible();
}
async function assertLayout(p,editor,phone){
  assert(await editor.locator('svg').count()>=3);
  await expect(editor.getByText('Shown on the trip’s card and at the top of the planner.',{exact:true})).toBeVisible();
  await expect(editor.getByText('What the trip is called and what it is about.',{exact:true})).toBeVisible();
  await expect(editor.getByPlaceholder('Search destination photos',{exact:true})).toBeVisible();
  assert.equal(await editor.getByLabel('Description',{exact:true}).getAttribute('rows'),'6');
  const title=await editor.getByLabel('Title',{exact:true}).boundingBox(),occasion=await editor.getByLabel('Occasion',{exact:true}).boundingBox();
  assert(title&&occasion);
  if(!phone)assert(occasion.x>title.x+title.width/2);
  assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
}
try{
  ({browser,owner}=await launchOwnedBrowser(input,output));
  for(const profile of ['desktop','phone']){
    currentProfile=profile;const c=input.cases[profile],actor=input.actors[profile],phone=profile==='phone';
    let fault=null,mutations=0,losses=0;
    const rosterReads=[];let racedRevision=null;
    const context=await browser.newContext({viewport:phone?{width:390,height:844}:{width:1440,height:1000},isMobile:phone,hasTouch:phone,locale:'en-US',timezoneId:phone?'America/Los_Angeles':'Pacific/Kiritimati',serviceWorkers:'block',acceptDownloads:true});
    await context.route('**/*',async route=>{
      const req=route.request(),u=new URL(req.url());
      try{
        if(u.origin===servers.site||u.origin===servers.other)return route.continue();
        if(u.origin===input.api){
          if(u.pathname.endsWith('/search_family_trip_places_v1') && fault==='search-delay'){
            fault=null;
            const response=await route.fetch({maxRedirects:0});
            await new Promise(resolve=>setTimeout(resolve,700));
            try { return await route.fulfill({response}); } catch (e) { if(req.failure())return; throw e; }
          }
          if(u.pathname.endsWith('/get_family_trip_people_view_v1') && JSON.parse(req.postData()).p_trip_id===c.roster){
            const response=await route.fetch({maxRedirects:0});assert.equal(response.status(),200);
            const packet=await response.json();rosterReads.push(packet.revision);
            if(fault==='bundle-race'){
              fault=null;racedRevision=packet.revision;await control(profile,'change-roster-header');
            }
            return route.fulfill({response});
          }

          const upload=u.pathname==='/functions/v1/save-existing-trip-cover',header=u.pathname.endsWith('/save_family_trip_header_v1'),cover=u.pathname.endsWith('/save_family_trip_cover_v1'),outcome=u.pathname.endsWith('/get_family_trip_header_outcome_v1')||u.pathname.endsWith('/get_family_trip_cover_outcome_v1');
          if(upload||header||cover||outcome){
            const raw=req.postDataBuffer();assert(raw);
            const command=upload?JSON.parse(raw.subarray(4,4+raw.readUInt32BE(0)).toString()):JSON.parse(raw.toString()).p_command;
            const cancel=outcome&&JSON.parse(raw.toString()).p_cancel;
            if(upload||header||cover||cancel)await marker(page,command,!!cancel);
            if(upload||header||cover)mutations++;
            if(header&&fault==='before-header'){fault=null;losses++;return route.abort();}
            const response=await route.fetch(upload?{url:'http://127.0.0.1:'+input.edge_port+'/',maxRedirects:0}:{maxRedirects:0});
            if(response.status()>=400)throw Error('Metadata transport '+u.pathname+' returned '+response.status()+' '+(await response.text()).slice(0,600));
            if((header&&fault==='header')||(upload&&fault==='upload')||(cancel&&fault==='cancel')){
              fault=null;losses++;return route.abort();
            }
            return route.fulfill({response});
          }
          return route.continue();
        }
        if(['data:','blob:'].includes(u.protocol))return route.continue();
        if(['https://api.frankfurter.dev','https://api.frankfurter.app','https://tiles.openfreemap.org','https://tile.openstreetmap.org','https://api.open-meteo.com','https://archive-api.open-meteo.com'].includes(u.origin))blocked.push(u.origin+u.pathname);
        else external.push(u.origin+u.pathname);
        return route.abort();
      }catch(e){routing.push(String(e));return route.abort();}
    });
    await context.routeWebSocket('**/*',ws=>{blocked.push('websocket:'+new URL(ws.url()).pathname);ws.close();});
    page=await context.newPage();page.on('pageerror',e=>errors.push({profile,message:e.message}));
    page.on('response',r=>{const u=new URL(r.url());if(u.origin===input.api)calls.push({profile,path:u.pathname,method:r.request().method(),status:r.status()});});
    await page.clock.setFixedTime(new Date(profile==='desktop'?'2026-07-05T10:30:00Z':'2026-07-05T01:30:00Z'));
    await login(page,servers.site,actor);await expect(page.getByText(c.title,{exact:true}).first()).toBeVisible();record(profile,'ordinary_password_TOTP_and_dashboard');

    await until(async()=>(await localRows(page,'trips')).filter(t=>t.family_id===c.family).length===c.total_trips);
    record(profile,'complete_counted_Trip_list_reaches_real_browser_IndexedDB_above_1000');
    const local=await page.evaluate(()=>{const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');});
    assert.equal(local,c.local_day);
    // The visible hero must choose the local-day running Trip, with canonical
    // UUID breaking the equal-date tie, in both UTC rollover directions.
    const featured=page.locator('[data-dashboard-featured]').getByText(c.rank_title,{exact:true});await expect(featured).toBeVisible();
    record(profile,'local_day_running_Trip_and_equal_date_UUID_tie');
    const activeChoice=await page.evaluate(async()=>{const r=await fetch('/api/trips/active');if(!r.ok)throw Error('Active read '+r.status);return r.json();});
    const expectedActive=(await localRows(page,'trips')).find(t=>t.family_uuid===c.rank_id);assert(expectedActive);assert.equal(activeChoice.trip.id,expectedActive.id);
    record(profile,'compiled_startup_active_read_matches_local_day_hero');
    if(phone)await expect(page.locator('[data-dashboard-featured]').getByText('0 travelers',{exact:false})).toBeVisible();
    const search=page.getByRole('searchbox',{name:'Search all trips by title, date or place',exact:true});
    await search.fill('Bulk complete');
    await expect.poll(()=>page.getByText(/^Bulk Trip [0-9]+$/).count(),{timeout:60000}).toBe(1001);
    record(profile,'all_1001_place_matches_render_including_archive');
    const bulkResponse=calls.filter(x=>x.profile===profile&&x.path.endsWith('/search_family_trip_places_v1'));
    assert(bulkResponse.length>0&&bulkResponse.every(x=>x.status===200));
    await search.fill('Retained city');
    await expect(page.getByText(c.archive_title,{exact:true})).toBeVisible();
    await expect.poll(()=>page.getByText(/^Bulk Trip [0-9]+$/).count()).toBe(0);
    await expect(page.getByText('Retained city '+profile,{exact:true})).toBeVisible();
    record(profile,'archived_Trip_retained_archived_city_name_shown');
    fault='search-delay';await search.fill('Bulk complete');await until(async()=>fault===null);
    await search.fill('Retained city');await expect(page.getByText(c.archive_title,{exact:true})).toBeVisible();
    await page.waitForTimeout(900);assert.equal(await page.getByText(/^Bulk Trip [0-9]+$/).count(),0);
    record(profile,'late_superseded_search_does_not_restore_old_hits');
    await control(profile,'add-search-trip');await search.fill('New matching');
    await expect(page.getByText('New remote Trip '+profile,{exact:true})).toBeVisible();
    record(profile,'new_matching_Trip_missing_from_list_refreshes_and_appears');
    await page.getByRole('button',{name:'Clear search',exact:true}).click();
    assert.equal(await search.inputValue(),'');
    // Canonical roster read on a Trip whose owner is not the viewing patriarch.
    fault='bundle-race';await page.goto(servers.site+'/trips/'+c.roster);await until(async()=>fault===null);
    await until(async()=>rosterReads.some(revision=>BigInt(revision)>BigInt(racedRevision)));
    if(!phone)await expect(page.getByText('Changed roster '+profile,{exact:true}).first()).toBeVisible();
    await expect(page.getByRole('button',{name:phone?'More':'Trip settings',exact:true}).first()).toBeVisible();
    assert.equal(mutations,0);assert.equal((await localRows(page,'mutationQueue')).length,0);
    record(profile,'competing_real_header_save_retries_read_to_fresh_people_generation_without_command');
    if(phone)await page.getByRole('button',{name:'More',exact:true}).last().click();
    await page.getByRole('button',{name:'Trip settings',exact:true}).first().click();
    const people=page.locator('[data-trip-people-editor="'+profile+'"]');
    await expect(people.getByRole('button',{name:'Refresh people',exact:true})).toBeEnabled();
    await expect(people.locator('[data-person-id="'+c.person+'"]')).toBeVisible();
    const guest=people.locator('[data-person-id="'+c.guest+'"]');await expect(guest).toBeVisible();
    await expect(guest.getByRole('button',{name:'Rejoin',exact:false})).toBeVisible();
    assert.equal(await people.locator('[data-person-id]').count(),2);
    assert.equal(await people.locator('[data-person-id="'+c.owner+'"]').count(),0);
    await expect(people.getByRole('paragraph').filter({hasText:'Other owner '+profile})).toBeVisible();
    record(profile,'same_name_guest_and_person_remain_distinct_with_inactive_history_and_nontraveler_owner');
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    await page.screenshot({path:path.join(output,profile+'-discovery-roster.png'),fullPage:true});
    // Continue the previous exact metadata/recovery acceptance on this same build.
    let editor=await openEditor(page,c,phone);await assertLayout(page,editor,phone);record(profile,'actual_settings_launcher_icons_helpers_description_and_right_side_occasion');
    const name='Reviewed327 '+profile;
    await editor.getByLabel('Title',{exact:true}).fill(name);await editor.getByLabel('Description',{exact:true}).fill('Exact private notes\n'+profile);
    await editor.getByLabel('Occasion',{exact:true}).selectOption('vacation');await editor.getByLabel('Reminder',{exact:true}).fill('9');
    await review(editor);assert.equal(mutations,0);assert.equal((await localRows(page,'mutationQueue')).length,0);
    await editor.getByRole('button',{name:'Save change',exact:true}).click();await saved(editor);
    let facts=await control(profile);assert.equal(facts.trip.name,name);assert.equal(facts.trip.notes,'Exact private notes\n'+profile);assert.equal(facts.trip.occasion,'vacation');assert.equal(facts.trip.reminder_days,9);
    record(profile,'reviewed_header_commits_once_and_fresh_planner_read_confirms_fields');
    // A genuinely lost reply leaves the browser's real IndexedDB original intact.
    await editor.getByLabel('Title',{exact:true}).fill(name+' lost');await review(editor);fault='header';
    await editor.getByRole('button',{name:'Save change',exact:true}).click();await expect(editor.getByRole('button',{name:'Check outcome',exact:true})).toBeEnabled();
    const originalHeader=(await entries(page)).find(e=>e.state==='pending'),count=mutations;assert(originalHeader);
    await recoverHeld(page,c);assert.equal(mutations,count);assert.deepEqual((await entries(page)).find(e=>e.id===originalHeader.id).row,originalHeader.row);
    record(profile,'browser_reload_held_planner_inspects_lost_header_without_resend');
    editor=await openEditor(page,c,phone);
    const image=Buffer.from(input.image,'base64');await editor.locator('input[type=file]').setInputFiles({name:'review.png',mimeType:'image/png',buffer:image});
    await expect(editor.getByRole('button',{name:'Review cover change',exact:true})).toBeEnabled();assert.equal(mutations,count);
    await review(editor,'cover');fault='upload';await editor.getByRole('button',{name:'Save change',exact:true}).click();
    await expect(editor.getByRole('button',{name:'Check outcome',exact:true})).toBeEnabled();
    const originalImage=(await entries(page)).find(e=>e.state==='pending');assert(originalImage);const imageCount=mutations;
    await page.close();page=await context.newPage();page.on('pageerror',e=>errors.push({profile,message:e.message}));
    await page.goto(servers.site+'/trips/'+c.trip);const held=page.getByRole('region',{name:'Saved work recovery',exact:true});await expect(held).toBeVisible();
    await held.getByRole('button',{name:'Inspect retained work',exact:true}).click();await held.getByRole('button',{name:'Check outcome',exact:true}).click();
    await until(async()=>!(await localRows(page,'mutationQueue')).length);assert.equal(mutations,imageCount);
    assert.equal((await localRows(page,'familyTripMetadataImages')).length,1);
    const retainedHash=await page.evaluate(async()=>{
      const database=(await indexedDB.databases()).find(d=>d.name?.startsWith('trek-offline-f1-'));
      const db=await new Promise((resolve,reject)=>{const q=indexedDB.open(database.name);q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error);});
      try{const rows=await new Promise((resolve,reject)=>{const q=db.transaction('familyTripMetadataImages').objectStore('familyTripMetadataImages').getAll();q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error);});
        return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',rows[0].bytes)),b=>b.toString(16).padStart(2,'0')).join('');}finally{db.close();}
    });assert.equal(retainedHash,hash(image));facts=await control(profile);assert.equal(facts.cover_files.length,1);assert.equal(facts.refs.length,1);
    record(profile,'new_browser_page_recovers_lost_inspected_upload_and_exact_image_bytes');
    editor=await openEditor(page,c,phone);
    const replacement=Buffer.from(input.image2,'base64');
    await editor.locator('input[type=file]').setInputFiles({name:'replacement.png',mimeType:'image/png',buffer:replacement});
    await expect(editor.getByRole('button',{name:'Review cover change',exact:true})).toBeEnabled();
    await review(editor,'cover');await editor.getByRole('button',{name:'Save change',exact:true}).click();await saved(editor);
    facts=await control(profile);assert.equal(facts.cover_files.length,2);assert.equal(facts.refs.length,1);assert.equal((await localRows(page,'familyTripMetadataImages')).length,2);
    await page.goto(servers.site+'/dashboard');
    if(phone){
      await expect(page.getByText(facts.trip.name,{exact:true}).first()).toBeVisible();
      await expect.poll(()=>page.locator('[style*="background-image"]').evaluateAll(nodes=>nodes.some(n=>n.style.backgroundImage.includes('/storage/v1/object/sign/trip-files/')))).toBe(true);
    }else{
      const coverImage=page.getByRole('img',{name:facts.trip.name,exact:true}).first();await expect(coverImage).toBeVisible();
      await expect.poll(()=>coverImage.evaluate(img=>img.complete&&img.naturalWidth===1&&img.src.includes('/storage/v1/object/sign/trip-files/'))).toBe(true);
    }
    record(profile,'private_cover_replacement_retains_prior_bytes_and_renders_on_fresh_dashboard');
    editor=await openEditor(page,c,phone);await editor.getByRole('button',{name:'Remove cover image',exact:true}).click();await review(editor,'cover');
    await editor.getByRole('button',{name:'Save change',exact:true}).click();await saved(editor);facts=await control(profile);
    assert.equal(facts.refs.length,0);assert.equal(facts.cover_files.length,2);assert.equal(facts.files.length,2);assert.equal((await localRows(page,'familyTripMetadataImages')).length,2);
    record(profile,'reviewed_clear_retains_registered_private_media_and_local_original');
    // A stale reviewed snapshot cannot be silently replaced at Save.
    await editor.getByLabel('Title',{exact:true}).fill(name+' stale');await review(editor);await control(profile,'change-header');const beforeStale=mutations;
    await editor.getByRole('button',{name:'Save change',exact:true}).click();await expect(editor.getByRole('alert')).toBeVisible();assert.equal(mutations,beforeStale);assert.equal((await localRows(page,'mutationQueue')).length,0);
    record(profile,'stale_review_is_refused_before_retention_or_mutation');
    editor=await openEditor(page,c,phone);await editor.getByLabel('Title',{exact:true}).fill(name+' cancelled');await review(editor);fault='before-header';
    await editor.getByRole('button',{name:'Save change',exact:true}).click();await expect(editor.getByRole('button',{name:'Check outcome',exact:true})).toBeEnabled();
    const pending=(await entries(page)).find(e=>e.state==='pending');assert(pending);
    const oldSession=pending.row.body.command.scope.session_id, sendsBeforeLogout=mutations;
    await page.goto(servers.site+'/dashboard');
    if(phone)await page.getByRole('button',{name:'Profile',exact:true}).click();
    else await page.locator('nav button:has(>svg.lucide-chevron-down)').last().click();
    await page.getByRole('button',{name:phone?'Logout':'Log out',exact:true}).click();
    await page.waitForURL('**/login');
    // A full navigation would interrupt the outstanding native logout. Wait for
    // genuine SDK session removal before starting a new document/login.
    await until(async()=>!(await session(page))?.access_token);
    assert.equal(mutations,sendsBeforeLogout);
    await login(page,servers.site,actor);
    const newSession=JSON.parse(Buffer.from((await session(page)).access_token.split('.')[1],'base64url').toString()).session_id;
    assert.notEqual(newSession,oldSession);
    await page.goto(servers.site+'/trips/'+c.trip);
    let recovery=page.getByRole('region',{name:'Saved work recovery',exact:true});await expect(recovery).toBeVisible();
    await recovery.getByRole('button',{name:'Inspect retained work',exact:true}).click();
    assert.equal(await recovery.getByRole('button',{name:'Retry exact saved request',exact:true}).count(),0);
    fault='cancel';await recovery.getByRole('button',{name:'Cancel saved request',exact:true}).click();
    await until(async()=>fault===null);
    assert.equal((await entries(page)).find(e=>e.id===pending.id).proof.format,'family.trip-metadata-cancellation-pending.v1');
    record(profile,'ordinary_logout_login_retains_original_and_successor_cancels_without_replay');
    await page.reload();recovery=page.getByRole('region',{name:'Saved work recovery',exact:true});await expect(recovery).toBeVisible();
    await recovery.getByRole('button',{name:'Inspect retained work',exact:true}).click();
    const beforeOffline=await entries(page),sendsBeforeOffline=mutations;
    await context.setOffline(true);await page.waitForTimeout(300);
    assert.deepEqual(await entries(page),beforeOffline);assert.equal(mutations,sendsBeforeOffline);
    await context.setOffline(false);
    await expect(recovery.getByRole('button',{name:'Export retained work',exact:true})).toBeEnabled();
    record(profile,'offline_transition_preserves_exact_originals_and_dispatches_no_mutation');
    const downloadEvent=page.waitForEvent('download');await recovery.getByRole('button',{name:'Export retained work',exact:true}).click();
    const download=await downloadEvent,downloadPath=path.join(output,profile+'-originals-private.json');await download.saveAs(downloadPath);
    const document=JSON.parse(await readFile(downloadPath,'utf8'));assert.equal(document.format,'family.original-work.v9');assert.equal(document.sha256,hash(document.payload));
    const payload=JSON.parse(document.payload);assert.equal(payload.automatic_replay,false);assert.equal(payload.counts.trip_metadata_images,2);for(const bytes of[image,replacement]){assert(document.payload.includes(hash(bytes)));assert(document.payload.includes(bytes.toString('base64')));}
    record(profile,'actual_recovery_download_preserves_archive28_export9_and_exact_binary');
    await recovery.getByRole('button',{name:'Check outcome',exact:true}).click();await until(async()=>!(await localRows(page,'mutationQueue')).length);
    assert.deepEqual((await entries(page)).find(e=>e.id===pending.id).row,pending.row);assert.equal((await entries(page)).find(e=>e.id===pending.id).state,'cancelled');
    record(profile,'lost_cancellation_survives_browser_reload_and_never_rearms');
    await page.goto(servers.site+'/dashboard');const title=(await control(profile)).trip.name;
    if(phone){
      const target=page.getByText(title,{exact:true}).first();await target.scrollIntoViewIfNeeded();const box=await target.boundingBox();assert(box);
      const touch=await context.newCDPSession(page);await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:box.x+box.width/2,y:box.y+box.height/2}]});
      await new Promise(r=>setTimeout(r,650));const menu=page.getByRole('dialog',{name:title,exact:true});await expect(menu).toBeVisible();await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await touch.detach();await menu.getByRole('button',{name:/Edit/,exact:false}).first().click();
    }else await page.locator('.trip-card').filter({has:page.getByText(title,{exact:true})}).getByRole('button',{name:/Edit/,exact:false}).first().click();
    await expect(page.locator('[data-trip-metadata-editor]')).toBeVisible();record(profile,'ordinary_dashboard_pencil_opens_published_trip_reviewed_editor');
    await page.screenshot({path:path.join(output,profile+'-completed.png'),fullPage:false});
    assert.equal(losses,4);await context.close();page=null;
  }
  assert.deepEqual(errors,[]);assert.deepEqual(external,[]);assert.deepEqual(routing,[]);
  for(const[name,sha]of Object.entries(input.manifest))assert.equal(hash(await readFile(path.join(await realpath(input.artifact),name))),sha);
  await save(output,'browser-proof.json',{complete:true,check_count:checks.length,checks,uncaught_errors:errors,external_requests:external,routing_errors:routing,blocked_dependencies:blocked,API_calls:calls,durable_markers:markerChecks,ordinary_App:true,SDK_replaced:false,repository_replaced:false,actual_browser_IndexedDB:true,artifact_manifest_revalidated:true,hosted_calls:false,service_workers_qualified:false,successor_session_qualified:true});
}catch(e){
  if(page){await page.screenshot({path:path.join(output,'failure-'+currentProfile+'.png'),fullPage:true}).catch(()=>{});await save(output,'failure-page-private.json',{profile:currentProfile,url:page.url(),body:(await page.locator('body').innerText()).slice(0,18000)}).catch(()=>{});}
  await save(output,'browser-failure-private.json',{error:String(e),stack:e.stack,checks,errors,external,blocked,routing,calls});throw e;
}finally{if(browser)await browser.close();if(owner)await owner.close();await servers.close();}
