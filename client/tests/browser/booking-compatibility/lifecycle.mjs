import assert from 'node:assert/strict';
import {chmod,readFile,writeFile} from 'node:fs/promises';
import path from 'node:path';

/** Only product UI creates originals, cancellation intent, exports and sign-outs. */
export function compatibilityProbe(h){
 const {page,context,expect,site,work,rows,record}=h;
 const unchanged=async(before,sent)=>{assert.deepEqual(await work(page),before);assert.equal(h.commands(),sent);};
 const closeWarm=async()=>{const p=h.getWarm();if(p){await p.close();h.setWarm(null);}};
 const openWarm=async(initial=false)=>{
  if(h.getWarm())return;
  const p=await context.newPage();h.setWarm(p);p.on('pageerror',e=>h.error(e.message));
  await p.goto(site+'/trips/'+h.actor.trip_id);
  await expect(initial?p.getByRole('button',{name:'Plan',exact:true}).first():p.getByRole('button',{name:'Export retained work',exact:true}).first()).toBeVisible({timeout:45000});
  if(initial){await h.navigateBookings(p);await expect(p.getByText('Startup hotel',{exact:true}).first()).toBeVisible({timeout:30000});await expect(p.getByText('Startup event',{exact:true}).first()).toBeVisible();}
  record(initial?'exact unmodified production210 opens normally at the same source and website before new work exists':'warm retained production210 holds archive-only history before the next candidate operation');
 };
 const exportWork=async(before,label)=>{
  const pending=page.waitForEvent('download');
  await page.getByRole('button',{name:'Export retained work',exact:true}).first().click();
  const file=await pending,exportPath=path.join(h.output,h.profile+'-'+label.replace(/[^a-z0-9]+/gi,'-')+'-export-private.json');
  await file.saveAs(exportPath);await chmod(exportPath,0o600);
  const value=JSON.parse(await readFile(exportPath,'utf8'));
  assert.equal(value.format,'family.retained-work.v1');assert.equal(value.automatic_replay,false);
  for(const keys of value.undefined_paths??[]){let target=value;for(const key of keys.slice(0,-1))target=target[key];target[keys.at(-1)]=undefined;}
  const source=before.find(d=>d.name===value.database);assert.ok(source,'Export must belong to the actual retained source-owned database');
  assert.deepEqual(JSON.parse(JSON.stringify(value.rows)),JSON.parse(JSON.stringify(source.rows)));
  assert.deepEqual(JSON.parse(JSON.stringify(value.booking_creation_terminal_originals)),JSON.parse(JSON.stringify(source.journal)));
  await writeFile(exportPath,JSON.stringify(value),{mode:0o600});
  record(label+': actual old-client download preserves the opaque queue and full journal without automatic replay');
 };
 const clearCache=async()=>{
  await page.goto(site+'/settings?tab=offline');
  await expect(page.getByRole('button',{name:/^(Clear cache|Export retained work)$/}).first()).toBeVisible({timeout:45000});
  const controls=page.getByRole('button',{name:'Clear cache',exact:true});
  await expect(page.getByText('Loading…',{exact:true})).toHaveCount(0,{timeout:30000});
  if(await controls.count()){
   assert.equal(await controls.count(),1);
   if(await controls.isEnabled()){
    await controls.click();await expect(controls).toHaveCount(2);await controls.last().click();await expect(controls).toHaveCount(1,{timeout:30000});return 'actual cache clearing';
   }
   return 'disabled cache clearing';
  }
  await expect(page.getByRole('button',{name:'Export retained work',exact:true}).first()).toBeVisible();return 'cache clearing held by compatibility gate';
 };
 const oldProbe=async(label,{warm=false,logout=false,terminal=false}={})=>{
  const before=await work(page),sent=h.commands();
  if(warm){await openWarm(false);await h.getWarm().evaluate(()=>globalThis.document.dispatchEvent(new globalThis.Event('visibilitychange')));await h.getWarm().waitForTimeout(600);await unchanged(before,sent);record(label+': already-open production210 preserves exact original work on visibility sync');}
  h.setVariant('prior');await page.goto(site+'/trips/'+h.actor.trip_id);
  await expect(page.getByRole('button',{name:'Export retained work',exact:true}).first()).toBeVisible({timeout:45000});
  await context.setOffline(true);await context.setOffline(false);await page.evaluate(()=>globalThis.document.dispatchEvent(new globalThis.Event('visibilitychange')));await page.waitForTimeout(600);await unchanged(before,sent);record(label+': cold production210 startup and real reconnect preserve every queue/journal byte');
  await exportWork(before,label);await unchanged(before,sent);
  const cache=await clearCache();await unchanged(before,sent);record(label+': '+cache+' preserves pending originals and terminal history');
  if(logout){
   await closeWarm();const earlier=h.token(),count=h.logouts();
   const beforeLogout=await context.request.post(h.api+'/rest/v1/rpc/get_family_complete_planner_view_v6',{headers:{apikey:h.publicKey,Authorization:'Bearer '+earlier},data:{p_trip_id:h.actor.trip_id}});assert.equal(beforeLogout.status(),200,'The same real token must work immediately before logout');
   await page.evaluate(async()=>{const res=await globalThis.fetch('/api/auth/logout',{method:'POST'});if(!res.ok)throw new Error('Actual old product sign-out failed');});
   await expect.poll(h.logouts).toBe(count+1);assert.equal(h.logoutEvents().at(-1).client,'prior');
   const response=await context.request.post(h.api+'/rest/v1/rpc/get_family_complete_planner_view_v6',{headers:{apikey:h.publicKey,Authorization:'Bearer '+earlier},data:{p_trip_id:h.actor.trip_id}});assert.equal(response.status(),403,'A genuinely revoked session must be denied by the real backend');
   await unchanged(before,sent);record(label+': actual old global sign-out revokes the real session and preserves all opaque work');
  }
  h.setVariant('candidate');
  if(logout){await page.goto(site+'/login');await h.login();}
  await h.trip();await unchanged(before,sent);record(label+': candidate startup recovers the same retained source/actor database without rebasing');
  if(terminal)assert.equal((await rows(page)).length,0);
 };
 const armAndResolve=async(label,cancelLabel,committed)=>{
  const saved=(await rows(page))[0];assert.ok(saved);
  const retryCancellation=()=>page.getByRole('button',{name:saved.schemaVersion===18?/^(Retry original cancellation|Retry review cancellation)$/: 'Retry original cancellation',exact:true});
  await page.getByRole('button',{name:cancelLabel,exact:true}).click();
  if(committed){
   const sent=h.commands();await page.getByRole('button',{name:'Confirm cancellation',exact:true}).click();await expect.poll(async()=>(await rows(page)).length,{timeout:30000}).toBe(0);assert.equal(h.commands(),sent);
   await h.bookings();const entry=(await work(page)).flatMap(d=>{const a=d.journal?.familyBookingCreationArchive;return a?[...a.booking_units,...a.booking_unit_reviews]:[];}).find(e=>e.id===saved.id);
   assert.ok(entry);assert.equal(entry.state,'committed');assert.deepEqual(entry.row,saved);record(label+': cancellation checks and retains the already committed result without sending a cancellation or another save');await openWarm(false);return;
  }
  const faults=h.faults();h.setFault('unit-cancel-drop');
  await page.getByRole('button',{name:'Confirm cancellation',exact:true}).click();await expect.poll(h.faults).toBe(faults+1);
  await expect(retryCancellation()).toBeEnabled({timeout:30000});
  const original=(await rows(page))[0];assert.deepEqual(original,saved);
  const intent=(await work(page)).flatMap(d=>{const a=d.journal?.familyBookingCreationArchive;return a?[...a.booking_units,...a.booking_unit_reviews]:[];}).find(e=>e.id===original.id);assert.ok(intent);assert.equal(intent.state,'pending');assert.equal(intent.proof,null);
  record(label+': real cancellation outcome reply is lost while the original and cancellation intent remain retained');
  await oldProbe(label+' armed cancellation',{warm:true,logout:true});
  await retryCancellation().click();await expect.poll(async()=>(await rows(page)).length,{timeout:30000}).toBe(0);
  await h.bookings();
  const retained=(await work(page)).flatMap(d=>{const a=d.journal?.familyBookingCreationArchive;return a?[...a.booking_units,...a.booking_unit_reviews]:[];}).find(e=>e.id===original.id);
  assert.ok(retained);assert.deepEqual(retained.row,original);assert.equal(retained.state,committed?'committed':'cancelled');
  record(label+': successor real MFA settles the exact cancellation intent with the correct '+retained.state+' result');
  await openWarm(false);
 };
 return{openWarm,closeWarm,oldProbe,armAndResolve};
}
