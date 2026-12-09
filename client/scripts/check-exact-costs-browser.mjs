/** Local renderer qualification only. Static synthetic fixtures; no App/Auth/services or production admission. */
import assert from 'node:assert/strict';
import {readFile,writeFile,mkdtemp}from'node:fs/promises';
import {resolve}from'node:path';
import{createServer}from'vite';
import{chromium}from'@playwright/test';
const output=await mkdtemp('/private/tmp/family-costs-renderer-'),wire=JSON.parse(await readFile('../family-backend/tests/settlementBatchesSqlFixture.json','utf8'));
const format=(s,u)=>{const negative=s.startsWith('-'),digits=(negative?s.slice(1):s).padStart(u+1,'0');return(negative?'-':'')+(u?digits.slice(0,-u)+'.'+digits.slice(-u):digits);};
const checks=[],errors=[],blocked=[];let server,browser;
try{
 server=await createServer({root:process.cwd(),configFile:resolve('vite.config.js'),server:{host:'127.0.0.1',port:0,hmr:false},clearScreen:false});await server.listen();
 const origin='http://127.0.0.1:'+server.httpServer.address().port;
 browser=await chromium.launch({channel:'chrome',headless:true,args:['--disable-background-networking','--disable-component-update','--disable-sync']});
 for(const[profile,viewport]of[['desktop',{width:1440,height:1000}],['phone',{width:390,height:844}]]){
  const context=await browser.newContext({viewport});
  await context.route('**/*',route=>{const u=new URL(route.request().url());if(u.origin!==origin||/^\/api(?:\/|$)/.test(u.pathname)){blocked.push(u.origin+u.pathname);return route.abort();}return route.continue();});
  const page=await context.newPage();page.on('pageerror',e=>errors.push({profile,message:String(e)}));
  try{for(const sample of ['after_quick','wide_minor','three_decimal','unknown_legacy_FX','no_target_currency']){
   await page.goto(origin+'/tests/browser/family-costs/index.html?sample='+sample+'&surface='+profile);
   await page.getByRole('region',{name:'Trip Costs',exact:true}).waitFor({timeout:60000});
   await page.evaluate(()=>document.fonts.ready);const s=wire.cohorts[sample].snapshot,text=await page.locator('body').innerText();
   for(const e of s.expenses.entries)assert(text.includes(format(e.state.total_minor,e.state.currency_minor_unit)+' '+e.state.currency_code));
   for(const p of s.payments)assert(text.includes((p.source.minor_unit===null?p.source.amount:format(p.source.amount_minor,p.source.minor_unit))+' '+(p.source.currency_code??'(currency not recorded)')));
   const linked=page.getByRole('region',{name:'Linked costs',exact:true}),amounts=linked.getByLabel('Saved expense amount');
   assert.equal(await amounts.count(),s.expenses.entries.length);
   for(const [i,e] of s.expenses.entries.entries()){
    const displayed=await amounts.nth(i).innerText(),expected=format(e.state.total_minor,e.state.currency_minor_unit);
    assert.equal(displayed.replace(/[^0-9]/g,''),expected.replace(/[^0-9]/g,''),'Linked expense digits must be exact');
   }
   const plan=await page.getByRole('region',{name:'Planner totals',exact:true}).innerText();
   if(sample==='wide_minor')assert(plan.includes('$90,071,992,547,409.93'));
   if(sample==='three_decimal')assert(plan.includes('$1.25'));
   if(sample==='unknown_legacy_FX')assert(plan.includes('1,00'));
   assert(!text.includes(s.scope.user_id)&&!text.includes(s.scope.session_id));assert(text.includes('Read only'));assert.equal(await page.getByRole('button').count(),0);
   if(['unknown_legacy_FX','no_target_currency'].includes(sample)){assert(text.includes('Balances are unavailable'));assert(!text.includes('No payments are needed.'));}
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Costs must fit the viewport');
   const payments=page.getByRole('region',{name:'Payments',exact:true}),bottom=s.payments.length?payments.locator('li').last():payments.getByText('No payments saved.',{exact:true});
   await bottom.scrollIntoViewIfNeeded();const box=await bottom.boundingBox();assert(box&&box.y>=0&&box.y+box.height<=viewport.height+1,'Last payment row must be reachable');
   if(sample==='after_quick')await page.screenshot({path:output+'/'+profile+'-payments-bottom.png',fullPage:true});
   await page.evaluate(()=>{for(const el of document.querySelectorAll('*'))if(el.scrollTop)el.scrollTop=0;});
   checks.push({profile,sample,exact_source_amounts:true,no_Auth_identifiers:true,no_unqualified_controls:true,fits_viewport:true,last_payment_reachable:true,linked_costs_exact:true,planner_totals_checked:true});
   if(['after_quick','wide_minor'].includes(sample))await page.screenshot({path:output+'/'+profile+'-'+sample+'.png',fullPage:true});
   if(['wide_minor','three_decimal'].includes(sample)){await linked.scrollIntoViewIfNeeded();await page.screenshot({path:output+'/'+profile+'-linked-'+sample+'.png',fullPage:true});}
  }}finally{await context.close();}
 }
 assert.deepEqual(errors,[]);assert.deepEqual(blocked,[]);
 await writeFile(output+'/browser-proof.json',JSON.stringify({format:'family.exact-costs-renderer.v1',complete:true,checks,uncaught_errors:errors,blocked_network:blocked,actual_whole_App:false,real_services:false},null,2)+'\n');
 console.log(JSON.stringify({complete:true,profiles:2,cases:checks.length,output}));
}catch(error){await writeFile(output+'/failure.json',JSON.stringify({message:String(error),errors,blocked},null,2)+'\n');console.error(JSON.stringify({complete:false,output,message:String(error)}));throw error;}
finally{await browser?.close();await server?.close();}
