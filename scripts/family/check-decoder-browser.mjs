// Decode the repository's ordinary test photo with the emitted module and CSP.
// This never opens application Auth or connects to a hosted backend.
import assert from "node:assert/strict";
import { readFile, readdir, stat } from "node:fs/promises";
import { createServer } from "node:http";
import { resolve, sep } from "node:path";
import { chromium } from "playwright";

assert.ok(process.argv[2], "Provide a generated distribution");
const root = resolve(process.argv[2]);
const headers = await readFile(resolve(root, "_headers"), "utf8");
const policy = headers.match(/^  Content-Security-Policy: (.+)$/m)?.[1];
assert.ok(policy && !policy.includes("'unsafe-eval'"));
const modules = (await readdir(resolve(root, "assets"))).filter((name) =>
  /^heic-to-[\w-]+\.js$/.test(name),
);
assert.equal(modules.length, 1, "Only the updated decoder should be emitted");
const photo = await readFile(
  new URL(
    "../../client/e2e/family/fixtures/security-cover.heic",
    import.meta.url,
  ),
);
const probe = `
window.violations=[];
window.codecVersions=[];
window.workerCounts={started:0,terminated:0};
const NativeWorker=window.Worker;
window.Worker=class extends NativeWorker {
 constructor(...args){super(...args);this.owned=String(args[0]).includes('/assets/heic-worker-');if(this.owned)window.workerCounts.started++;this.addEventListener('message',e=>{if(e.data?.versions)window.codecVersions.push(e.data.versions);});}
 terminate(){if(this.owned&&!this.stopped){this.stopped=true;window.workerCounts.terminated++;}super.terminate();}
};
window.installOffline=async()=>{
 await navigator.serviceWorker.register('/sw.js');await navigator.serviceWorker.ready;
 if(!navigator.serviceWorker.controller)await new Promise(resolve=>navigator.serviceWorker.addEventListener('controllerchange',resolve,{once:true}));
};
window.runConversion=async()=>{
window.result=undefined;window.codecVersions=[];window.workerCounts={started:0,terminated:0};
document.addEventListener('securitypolicyviolation', e=>window.violations.push(e.effectiveDirective));
try {
  const decoder=await import('/assets/${modules[0]}');
  const input=new File([Uint8Array.from(atob(${JSON.stringify(photo.toString("base64"))}), c=>c.charCodeAt(0))], 'cover.heic', {type:'image/heic'});
  if(!await decoder.isHeic(input)) throw Error('HEIC not detected');
  const jpeg=await decoder.heicTo({blob:input,type:'image/jpeg',quality:0.92});
  const url=URL.createObjectURL(jpeg);
  try {
    const image=new Image();image.src=url;await image.decode();
    window.result={type:jpeg.type,width:image.naturalWidth,height:image.naturalHeight};
  } finally {URL.revokeObjectURL(url);}
} catch(error) {window.result={error:String(error)};}
return window.result;
};
`;
const server = createServer(async (req, res) => {
  try {
    const name = new URL(req.url, "http://127.0.0.1").pathname;
    if (name === "/probe.html") {
      res.writeHead(200, {
        "Content-Type": "text/html; charset=utf-8",
        "Content-Security-Policy": policy,
      });
      res.end('<!doctype html><script type="module" src="/probe.js"></script>');
      return;
    }
    if (name === "/probe.js") {
      res.writeHead(200, { "Content-Type": "text/javascript" });
      res.end(probe);
      return;
    }
    if (name === "/input.heic") {
      res.writeHead(200, { "Content-Type": "image/heic" });
      res.end(photo);
      return;
    }
    const path = resolve(root, "." + decodeURIComponent(name));
    assert.ok(path.startsWith(root + sep) && (await stat(path)).isFile());
    res.writeHead(200, {
      "Content-Type": path.endsWith(".wasm")
        ? "application/wasm"
        : "text/javascript",
      "X-Content-Type-Options": "nosniff",
    });
    res.end(await readFile(path));
  } catch {
    res.writeHead(404);
    res.end();
  }
});
await new Promise((resolve, reject) => {
  server.once("error", reject);
  server.listen(0, "127.0.0.1", resolve);
});
let browser;
const checks = [],
  external = [];
try {
  browser = await chromium.launch({ channel: "chrome", headless: true });
  const origin = `http://127.0.0.1:${server.address().port}`;
  for (const [device, viewport] of [
    ["desktop", { width: 1365, height: 900 }],
    ["phone", { width: 390, height: 844 }],
  ]) {
    const context = await browser.newContext({
      viewport,
      serviceWorkers: "allow",
    });
    try {
      await context.route("**/*", (route) => {
        if (new URL(route.request().url()).origin !== origin) {
          external.push(route.request().url());
          return route.abort();
        }
        return route.continue();
      });
      const page = await context.newPage();
      await page.goto(origin + "/probe.html");
      await page.waitForFunction(
        () => typeof window.runConversion === "function",
      );
      for (const offline of [false, true]) {
        if (offline) {
          await page.evaluate(() => window.installOffline());
          const cached = await page.evaluate(async () => {
            const names = [];
            for (const key of await caches.keys())
              for (const request of await (await caches.open(key)).keys())
                names.push(new URL(request.url).pathname);
            return names;
          });
          assert.ok(
            cached.some((name) => /\/assets\/libheif-[^/]+\.wasm$/.test(name)),
            "Decoder Wasm must be precached",
          );
          assert.ok(
            cached.some((name) =>
              /\/assets\/heic-worker-[^/]+\.js$/.test(name),
            ),
            "Decoder worker must be precached",
          );
          const session = await context.newCDPSession(page);
          await session.send("Network.clearBrowserCache");
          await session.detach();
          await context.setOffline(true);
        }
        assert.deepEqual(await page.evaluate(() => window.runConversion()), {
          type: "image/jpeg",
          width: 128,
          height: 128,
        });
        assert.deepEqual(await page.evaluate(() => window.violations), []);
        assert.deepEqual(await page.evaluate(() => window.codecVersions), [
          { libheif: 0x01170700, libde265: 0x01010300 },
        ]);
        assert.deepEqual(await page.evaluate(() => window.workerCounts), {
          started: 1,
          terminated: 1,
        });
        checks.push({
          device,
          offline,
          decoded_fixture: true,
          csp_violations: 0,
          native_libheif: "1.23.7",
          native_libde265: "1.1.3",
          worker_terminated: true,
        });
      }
    } finally {
      await context.close();
    }
  }
  assert.deepEqual(external, []);
  console.log(
    JSON.stringify({
      checks,
      decoder_modules: modules.length,
      external_requests: 0,
      production_mutations: 0,
    }),
  );
} finally {
  await browser?.close();
  await new Promise((resolve) => server.close(resolve));
}
