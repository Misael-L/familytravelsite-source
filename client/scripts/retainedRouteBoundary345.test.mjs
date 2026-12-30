/** Exercise the exact driver callback with real local Chromium and no hosted API. */
import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import test from 'node:test';
const source = fs.readFileSync(new URL('./check-governance-app343-browser.mjs', import.meta.url), 'utf8');
const start = "      await ctx.route('**/*', async (nativeRoute) => {",
  end = '\n      });\n      await ctx.routeWebSocket';
assert.equal(source.split(start).length, 2);
assert.equal(source.split(end).length, 2);
const body = source.split(start)[1].split(end)[0];
function callback(servers, routing, input = { api: 'https://unused.invalid' }, ctx = null, code = body) {
  return new Function(
    'servers',
    'routing',
    'input',
    'endpointBound',
    'profile',
    'ctx',
    'driverSha',
    'hash',
    `return async (nativeRoute)=>{${code}\n}`
  )(servers, routing, input, true, 'desktop', ctx, createHash('sha256').update(source).digest('hex'), value => createHash('sha256').update(value).digest('hex'));
}
async function fixture(t, adapt) {
  let requests = 0;
  const server = createServer((req, res) => {
    requests++;
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end('<link rel="icon" href="data:,"><p>Original valid route</p>');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  let browser, context;
  t.after(async () => {
    try {
      await context?.close();
    } finally {
      try {
        await browser?.close();
      } finally {
        server.closeAllConnections();
        await new Promise((resolve) => server.close(resolve));
      }
    }
  });
  const site = 'http://127.0.0.1:' + server.address().port;
  browser = await chromium.launch({
    channel: 'chrome',
    headless: true,
    args: ['--disable-background-networking', '--disable-component-update', '--disable-sync'],
  });
  context = await browser.newContext({ serviceWorkers: 'block' });
  const routing = [];
  await context.route('**/*', callback({ site, other: site, adapt }, routing, undefined, context));
  const page = await context.newPage();
  return { site, page, routing, requests: () => requests };
}
test('valid adapter forwards the original request and response in actual Chromium', { timeout: 15000 }, async (t) => {
  const f = await fixture(t, (r) => r);
  await f.page.goto(f.site);
  assert.equal(await f.page.locator('p').textContent(), 'Original valid route');
  assert.deepEqual(f.routing, []);
  assert.equal(f.requests(), 1);
});
test('synchronous closed-hook refusal aborts inside the error boundary', { timeout: 15000 }, async (t) => {
  const f = await fixture(t, () => {
    throw Error('Closed owned hook');
  });
  await assert.rejects(f.page.goto(f.site));
  assert.equal(f.requests(), 0);
  assert.equal(f.routing.length, 1);
  assert.equal(f.routing[0].error, 'Error: Closed owned hook');
});
test('asynchronous transport refusal remains a recorded failure without forwarding', { timeout: 15000 }, async (t) => {
  const f = await fixture(t, (r) => ({
    continue: async () => {
      throw Error('Unconfirmed transport');
    },
    abort: () => r.abort(),
  }));
  await assert.rejects(f.page.goto(f.site));
  assert.equal(f.requests(), 0);
  assert.equal(f.routing.length, 1);
});
test(
  'abort rejection during failure handling is contained while failure remains recorded',
  { timeout: 15000 },
  async () => {
    const routing = [],
      site = 'https://unused.invalid';
    const handler = callback(
      {
        site,
        other: site,
        adapt() {
          throw Error('Closed hook');
        },
      },
      routing
    );
    const route = {
      request: () => ({ url: () => site + '/login', method: () => 'GET' }),
      abort: () => Promise.reject(Error('Context already retired')),
    };
    await handler(route);
    assert.equal(routing.length, 1);
    assert.equal(routing[0].path, '/login');
  }
);
test('source retains the final failure assertions and exact ordinary product driver', () => {
  for (const sentinel of [
    'assert.deepEqual(errors, []);',
    'assert.deepEqual(external, []);',
    'assert.deepEqual(routing, []);',
    "await save(out, 'browser-proof.json', {",
    'ordinary_App: true,',
    'SDK_replaced: false,',
    'Auth_replaced: false,',
  ])
    assert(source.includes(sentinel));
  assert(
    source.indexOf('        try {\n          route = endpointBound') < source.indexOf('servers.adapt(nativeRoute, ctx)')
  );
});

test('historical callback reproduces the uncaught boundary defect without a browser', async () => {
  const original = execFileSync('git', ['cat-file', 'blob', 'af419445108b86511324ef5270fb05ecc24ad8c0'], {
    encoding: 'utf8',
  });
  const originalBody = original.split(start)[1].split(end)[0];
  const routing = [],
    site = 'https://unused.invalid';
  let aborted = 0;
  const handler = callback(
    {
      site,
      other: site,
      adapt() {
        throw Error('Closed hook');
      },
    },
    routing,
    undefined,
    null,
    originalBody
  );
  const route = {
    request: () => ({ url: () => site + '/login', method: () => 'GET' }),
    abort: async () => {
      aborted++;
    },
  };
  await assert.rejects(handler(route), /Closed hook/);
  assert.deepEqual(routing, []);
  assert.equal(aborted, 0);
});

test('late cleanup refusal still rejects after the callback drain', () => {
  const marker = '// A late cleanup refusal cannot turn a failed transport into acceptance.\n';
  assert.equal(source.split(marker).length, 2);
  const tail = source.split(marker)[1];
  assert(source.indexOf(marker) > source.lastIndexOf('await servers.close();'));
  const finish = new Function('assert', 'routing', tail);
  finish(assert, []);
  assert.throws(() => finish(assert, [{ profile: 'desktop', error: 'late refused transport' }]), assert.AssertionError);
});

function failingRoute(error, routing = []) {
  let aborted = 0;
  const site = 'https://unused.invalid', handler = callback({ site, other: site, adapt() { throw error; } }, routing);
  return { routing, aborted: () => aborted, invoke: () => handler({ request: () => ({ url: () => site + '/login', method: () => 'GET' }), abort: async () => { aborted++; } }) };
}
const frame = (name, line = 12, column = 7) => `    at inspect (${process.cwd()}/${name}:${line}:${column})`;
test('first route refusal keeps bounded cause frames without messages or credentials', async () => {
  const cause = Object.assign(new TypeError('PRIVATE_CAUSE_CANARY'), { stack: 'PRIVATE_STACK_CANARY\n' + frame('scripts/backend/governance345_browser_transport.mjs') });
  const error = Object.assign(new Error('PRIVATE_OUTER_CANARY', { cause }), { stack: 'PRIVATE_OUTER_CANARY\n' + frame('client/scripts/check-governance-app343-browser.mjs', 20, 2) });
  const f = failingRoute(error); await f.invoke(); const diagnostic = f.routing[0].diagnostic;
  assert.equal(f.aborted(), 1); assert.equal(diagnostic.observer_failed, false);
  assert.deepEqual(diagnostic.errors, [{ name: 'Error', frames: [{ source: 'client/scripts/check-governance-app343-browser.mjs', line: 20, column: 2 }] }, { name: 'TypeError', frames: [{ source: 'scripts/backend/governance345_browser_transport.mjs', line: 12, column: 7 }] }]);
  assert(!JSON.stringify(diagnostic).includes('CANARY')); assert.equal(diagnostic.driver_source_sha256, createHash('sha256').update(source).digest('hex'));
  for (const key of ['automatic_retry', 'managed_product_acceptance', 'execution_ready']) assert.equal(diagnostic[key], false);
});
test('only the first routing failure carries cause facts', async () => {
  const f = failingRoute(Error('refused')); await f.invoke(); await f.invoke();
  assert.equal(f.aborted(), 2); assert(Object.hasOwn(f.routing[0], 'diagnostic')); assert(!Object.hasOwn(f.routing[1], 'diagnostic'));
});
test('cyclic causes and oversized frame chains remain capped', async () => {
  const errors = Array.from({ length: 8 }, () => Object.assign(new Error('PRIVATE_FRAME_CANARY'), { stack: 'PRIVATE_FRAME_CANARY\n' + Array.from({ length: 100 }, (_, i) => frame('scripts/backend/governance345_browser_transport.mjs', i + 1)).join('\n') }));
  errors.forEach((e, i) => { e.cause = errors[(i + 1) % errors.length]; });
  const f = failingRoute(errors[0]); await f.invoke(); const rows = f.routing[0].diagnostic.errors;
  assert.equal(rows.length, 4); assert(rows.every(r => r.frames.length === 12)); assert.equal(f.aborted(), 1);
  const cycle = Error('cycle'); cycle.cause = cycle; const g = failingRoute(cycle); await g.invoke(); assert.equal(g.routing[0].diagnostic.errors.length, 1);
});
test('outside-root paths, traversal, unrelated directories and zero locations are excluded', async () => {
  const e = Object.assign(Error('PRIVATE_PATH_CANARY'), { name: 'PRIVATE_NAME_CANARY', stack: 'PRIVATE_STACK_CANARY\n    at x (/outside/scripts/backend/file.mjs:1:2)\n' + [frame('scripts/backend/../file.mjs'), frame('node_modules/package/file.mjs'), frame('scripts/backend/file.mjs', 0), frame('scripts/backend/file.mjs', 1, 0), frame('scripts/backend/governance345_browser_hooks.mjs')].join('\n') });
  const f = failingRoute(e); await f.invoke(); const d = f.routing[0].diagnostic;
  assert.deepEqual(d.errors, [{ name: 'Error', frames: [{ source: 'scripts/backend/governance345_browser_hooks.mjs', line: 12, column: 7 }] }]); assert(!JSON.stringify(d).includes('CANARY'));
});
test('diagnostic getter errors are contained and original abort still runs', async () => {
  const error = Error('outer'); Object.defineProperty(error, 'stack', { get() { throw Error('PRIVATE_GETTER_CANARY'); } });
  const f = failingRoute(error); await f.invoke(); assert.equal(f.aborted(), 1); assert.equal(f.routing[0].diagnostic.observer_failed, true); assert.deepEqual(f.routing[0].diagnostic.errors, []);
});
test('real Chromium transport refusal preserves the nested cause and aborts without forwarding', { timeout: 15000 }, async t => {
  const f = await fixture(t, r => ({ continue: async () => { throw Error('outer', { cause: new RangeError('inner') }); }, abort: () => r.abort() }));
  await assert.rejects(f.page.goto(f.site)); assert.equal(f.requests(), 0); assert.equal(f.routing.length, 1);
  const diagnostic = f.routing[0].diagnostic; assert.equal(diagnostic.errors.length, 2); assert.equal(diagnostic.errors[1].name, 'RangeError'); assert(diagnostic.errors[1].frames.some(f => f.source === 'client/scripts/retainedRouteBoundary345.test.mjs')); assert.equal(diagnostic.observer_failed, false);
});

test('first route failure binds the canonical request hash, method and observation time', async () => {
  const site = 'https://unused.invalid', routing = [], before = Math.floor(performance.now());
  const handler = callback({ site, other: site, adapt() { throw Error('refused'); } }, routing);
  await handler({ request: () => ({ url: () => site + '/login?q=ROUTE_URL_CANARY#fragment', method: () => 'POST' }), abort: async () => {} });
  const d = routing[0].diagnostic;
  assert.equal(d.format, 'family.retained345-route-failure.v2'); assert.equal(d.method, 'POST');
  assert.equal(d.url_sha256, createHash('sha256').update(site + '/login?q=ROUTE_URL_CANARY').digest('hex'));
  assert(d.observed_at_ms >= before && d.observed_at_ms <= Math.floor(performance.now())); assert.equal(d.observer_failed, false); assert(!JSON.stringify(d).includes('CANARY'));
});
test('throwing method observation cannot replace the route failure or prevent its abort', async () => {
  const site = 'https://unused.invalid', routing = []; let aborted = 0;
  const handler = callback({ site, other: site, adapt() { throw Error('original failure'); } }, routing);
  await handler({ request: () => ({ url: () => site + '/', method: () => { throw Error('METHOD_GETTER_CANARY'); } }), abort: async () => { aborted++; } });
  assert.equal(aborted, 1); assert.equal(routing[0].error, 'Error: original failure'); assert.equal(routing[0].diagnostic.observer_failed, true); assert.equal(routing[0].diagnostic.url_sha256, null); assert(!JSON.stringify(routing[0].diagnostic).includes('CANARY'));
});
test('unsupported route methods refuse diagnostic attribution while preserving original failure', async () => {
  const site = 'https://unused.invalid', routing = [];
  const handler = callback({ site, other: site, adapt() { throw Error('refused'); } }, routing);
  await handler({ request: () => ({ url: () => site + '/', method: () => 'UNKNOWN' }), abort: async () => {} });
  assert.equal(routing[0].diagnostic.observer_failed, true); assert.equal(routing[0].diagnostic.method, null); assert.equal(routing[0].diagnostic.observed_at_ms, null);
});


// Exercise the exact passive observer without constructing the full product driver.
const readinessStart = '// Read-only diagnostics during the first retained Trip-settings wait in each profile.\n';
assert.equal(source.split(readinessStart).length, 2);
const readinessBody = readinessStart + source.split(readinessStart)[1].split('async function openPeople(p, c, phone) {')[0];
function readinessObserver(options = {}) {
  const records = [], timers = new Map(); let clears = 0;
  const hooks = new Function('assert', 'metadataContinuation', 'currentProfile', 'save', 'out', 'elapsed', 'driverSha', 'calls', 'setInterval', 'clearInterval', 'AbortSignal', readinessBody + '\nreturn {start:startTripReadiness345,setProfile:(v)=>{currentProfile=v}};')(
    assert, options.enabled === false ? null : {}, 'desktop',
    options.save ?? (async (_out, name, row) => { records.push({ name, row }); }), 'private-test-output', () => 50, 'a'.repeat(64),
    [{profile:'desktop',path:'/rest/v1/trips',method:'GET'}, {profile:'desktop',path:'/rest/v1/rpc/get_family_complete_planner_view_v8',method:'POST'}],
    (fn, ms) => {assert.equal(ms,1000); const id = {}; timers.set(id,fn); return id;}, (id) => {timers.delete(id);clears++;}, AbortSignal
  );
  return { ...hooks, records, timers, clears:()=>clears, tick:()=>{for(const fn of timers.values())fn();} };
}
const settleReadiness = () => new Promise((resolve)=>setImmediate(resolve));
function readinessPage(evaluate = async()=>({ready:'complete'})) {
  return {locator:(name)=>{assert.equal(name,'body');return {evaluate:(fn,arg,options)=>{assert.equal(arg,null);assert.equal(options.timeout,250);assert(options.signal instanceof AbortSignal);return evaluate(fn,options);}};}};
}
test('ordinary noncontinuation profile does not construct an observer',async()=>{
  const observer=readinessObserver({enabled:false});await(await observer.start(null))();assert.equal(observer.records.length,0);assert.equal(observer.timers.size,0);
});
test('readiness snapshots stop at eight, never overlap, and drain before returning',async()=>{
  let release;const observer=readinessObserver();const finish=observer.start(readinessPage(()=>new Promise(resolve=>{release=resolve;})));
  observer.tick();observer.tick();assert.equal(observer.records.length,0);release({ready:'complete'});await settleReadiness();
  for(let i=0;i<12;i++){observer.tick();await settleReadiness();if(release)release({ready:'complete'});await settleReadiness();}
  await finish();observer.tick();assert.equal(observer.records.length,8);assert.equal(observer.timers.size,0);assert.deepEqual(observer.records.map(v=>v.row.index),[1,2,3,4,5,6,7,8]);
  assert(observer.records.every(v=>v.row.product_admission===false&&v.row.Trip_mutations===0&&v.row.Trip_reads===1));
});
test('a profile is observed only once and the other profile has its own bounded observation',async()=>{
 const observer=readinessObserver();await(await observer.start(readinessPage()))();await(await observer.start(null))();assert.equal(observer.records.length,1);observer.setProfile('phone');await(await observer.start(readinessPage()))();assert.equal(observer.records.length,2);assert.deepEqual(observer.records.map(v=>v.row.profile),['desktop','phone']);
});
test('an unavailable DOM is recorded without retry and no pending sampler survives close',async()=>{
 const observer=readinessObserver();await(await observer.start(readinessPage(async()=>{throw Error('PRIVATE_CANARY');})))();assert.deepEqual(observer.records[0].row.state,{unavailable:true});assert(!JSON.stringify(observer.records).includes('PRIVATE_CANARY'));assert.equal(observer.timers.size,0);
});
test('a failed evidence write prevents successful observation completion',async()=>{
 const failure=Error('disk refused');const observer=readinessObserver({save:async()=>{throw failure;}});await assert.rejects(observer.start(readinessPage())(),error=>error===failure);assert.equal(observer.timers.size,0);
});
test('actual Chromium observer bounds labels and records visibility without input or URL values',{timeout:15000},async(t)=>{
 const f=await fixture(t,r=>r);await f.page.goto(f.site);await f.page.setContent('<html lang="en"><body><input type="password" value="PRIVATE_INPUT_CANARY"><button aria-label="Trip settings">Settings</button><button disabled>Disabled</button><button style="display:none">Hidden</button><div role="alert">'+ 'x'.repeat(200)+'</div><div aria-busy="true"></div></body></html>');
 const observer=readinessObserver();await(await observer.start(f.page))();const value=observer.records[0].row;assert(!value.state.unavailable);assert.equal(value.state.language,'en');assert.equal(value.state.settings_buttons.length,1);assert(value.state.settings_buttons[0].visible);assert.equal(value.state.alerts[0].length,128);assert.equal(value.state.loaders,1);assert(!JSON.stringify(value).includes('PRIVATE_INPUT_CANARY'));assert(!JSON.stringify(value).includes(f.site));assert.equal(observer.timers.size,0);
});


const openPeopleBody = 'async function openPeople(p, c, phone) {' + source.split('async function openPeople(p, c, phone) {')[1].split('async function peopleSave(e) {')[0];
function openPeopleWith(observer,site){return new Function('startTripReadiness345','servers','expect',openPeopleBody+'\nreturn openPeople;')(observer.start,{site},()=>{throw Error('Editor must not be reached after refused navigation');});}
test('actual Chromium saves the dashboard before refused navigation and drains its sampler',{timeout:15000},async t=>{
 const f=await fixture(t,r=>r);await f.page.goto(f.site+'/dashboard');await f.page.setContent('<html lang="en"><body><button>Dashboard marker</button></body></html>');
 const observer=readinessObserver();const open=openPeopleWith(observer,f.site);await f.page.route('**/trips/retained-read-only-case',r=>r.abort());
 await assert.rejects(open(f.page,{trip:'retained-read-only-case'},false),/ERR_FAILED/);assert(observer.records.length>=1);assert.equal(observer.records[0].row.state.route,'dashboard');assert(observer.records[0].row.state.buttons.some(b=>b.label==='Dashboard marker'));assert.equal(observer.timers.size,0);
});
test('pre-navigation evidence is completed before goto starts and a refusal does not reach controls',async()=>{
 const observer=readinessObserver();let visited=false;const failure=Error('navigation refused');const page=readinessPage();page.bringToFront=async()=>{};page.goto=async()=>{assert.equal(observer.records.length,1);visited=true;throw failure;};
 const open=openPeopleWith(observer,'http://unused.invalid');await assert.rejects(open(page,{trip:'retained'},false),e=>e===failure);assert(visited);assert.equal(observer.timers.size,0);
});

const progressDeclaration345=source.split('const progress345 = ')[1].split("progress345('driver-bound');")[0];
const controlSource345='async function control(profile, action = \'facts\', data = {}) {'+source.split("async function control(profile, action = 'facts', data = {}) {")[1].split('async function retire(p) {')[0];
function controlProgress345(hooks,enabled=true){
 const events=[];const dc={channel:()=>({publish:v=>events.push(v)})};
 const control=new Function('metadataContinuation','dc','managedHooks','assert', 'const progress345 = '+progressDeclaration345+'\n'+controlSource345+'\nreturn control;')(enabled,dc,hooks,assert);return{control,events};
}
test('exact driver control records a start before waiting and a return only after resolution',async()=>{
 let release;const pending=new Promise(r=>{release=r}),observed=controlProgress345({control:()=>pending});const result=observed.control('desktop','session',{token:'PRIVATE_PROGRESS_CONTROL_CANARY'});assert.deepEqual(observed.events,[{stage:'control-start',profile:'desktop'}]);release({original:true});assert.deepEqual(await result,{original:true});assert.deepEqual(observed.events,[{stage:'control-start',profile:'desktop'},{stage:'control-returned',profile:'desktop'}]);assert(!JSON.stringify(observed.events).includes('CANARY'));
});
test('exact driver control keeps the original rejection and never records a successful return',async()=>{
 const error=Error('Original refused control'),observed=controlProgress345({control:async()=>{throw error}});await assert.rejects(observed.control('phone'),e=>e===error);assert.deepEqual(observed.events,[{stage:'control-start',profile:'phone'}]);
});
test('default driver path retains original control result without progress events',async()=>{
 const observed=controlProgress345({control:async()=>({original:true})},false);assert.deepEqual(await observed.control('desktop'),{original:true});assert.deepEqual(observed.events,[]);
});
