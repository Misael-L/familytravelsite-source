import { expect, test } from '@playwright/test';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const assets = process.env.FAMILY_SECURITY_ASSETS_DIRECTORY;
const heic = fileURLToPath(new URL('./fixtures/security-cover.heic', import.meta.url));
test.skip(!assets, 'Requires an isolated built candidate.');

test('Cloudflare assets apply the policy to navigation and scripts without caching the descriptor', async ({
  request,
}) => {
  const index = await request.get('/dashboard');
  const headers = index.headers();
  expect(index.status()).toBe(200);
  expect(headers['content-security-policy']).toContain("script-src 'self' 'wasm-unsafe-eval'");
  expect(headers['content-security-policy']).not.toContain("'unsafe-eval'");
  expect(headers['content-security-policy']).toContain("frame-ancestors 'none'");
  expect(headers['content-security-policy']).not.toMatch(/\*\.supabase\.co/);
  expect(headers['x-content-type-options']).toBe('nosniff');
  expect(headers['x-frame-options']).toBe('DENY');
  expect(headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
  expect(headers['permissions-policy']).toContain('geolocation=(self)');
  const descriptor = await request.get('/family-build.json');
  expect(descriptor.headers()['cache-control']).toBe('no-store');
  const body = await descriptor.json();
  const entry = await request.get(body.entry.path);
  expect(entry.headers()['x-content-type-options']).toBe('nosniff');
  expect(entry.headers()['content-security-policy']).toBe(headers['content-security-policy']);
});

test('the real decoder, blob workers, image preview and sandboxed print frame work without string evaluation', async ({
  page,
  request,
}) => {
  const response = await request.get('/dashboard');
  const policy = response.headers()['content-security-policy'];
  const decoder = readdirSync(resolve(assets!, 'assets')).filter((name) => /^heic-to-[\w-]+\.js$/.test(name));
  expect(decoder.length).toBeGreaterThan(0);
  const bytes = readFileSync(heic).toString('base64');
  const png = readFileSync(new URL('./fixtures/security-cover.png', import.meta.url)).toString('base64');
  const module = `
    window.securityViolations = [];
    document.addEventListener('securitypolicyviolation', e => window.securityViolations.push(e.effectiveDirective));
    try {
      const input = new File([Uint8Array.from(atob(${JSON.stringify(bytes)}), c => c.charCodeAt(0))], 'cover.heic', {type:'image/heic'});
      let detected=false,jpeg,decoderCount=0;
      for(const path of ${JSON.stringify(decoder.map((name) => '/assets/' + name))}) {
        const decoder=await import(path);detected=await decoder.isHeic(input);
        if(!detected)throw new Error('HEIC was not detected');
        jpeg=await decoder.heicTo({blob:input,type:'image/jpeg',quality:0.92});decoderCount++;
      }
      const preview = new Image(); preview.src = URL.createObjectURL(jpeg); await preview.decode();
      const workerUrl = URL.createObjectURL(new Blob(['postMessage("worker-ready")'], {type:'text/javascript'}));
      const worker = new Worker(workerUrl);
      const workerResult = await new Promise((resolve, reject) => {worker.onmessage=e=>resolve(e.data);worker.onerror=reject;});
      worker.terminate();URL.revokeObjectURL(workerUrl);
      const frame = document.createElement('iframe');frame.sandbox='allow-same-origin allow-modals';
      frame.srcdoc='<html><head><style>body{color:rgb(1,2,3)}</style></head><body>Printable trip</body></html>';
      const loaded = new Promise(resolve => frame.onload=resolve);document.body.append(frame);await loaded;
      const text=frame.contentDocument.body.textContent;
      const image=new Image();image.src='data:image/png;base64,${png}';await image.decode();
      window.securityResult={detected,decoderCount,mime:jpeg.type,width:preview.naturalWidth,height:preview.naturalHeight,workerResult,printText:text,imageWidth:image.naturalWidth};
      URL.revokeObjectURL(preview.src);
    } catch (error) {window.securityResult={error:String(error)};}
  `;
  await page.route('**/security-probe.js', (route) => route.fulfill({ contentType: 'text/javascript', body: module }));
  await page.route('**/security-probe.html', (route) =>
    route.fulfill({
      contentType: 'text/html',
      headers: { 'Content-Security-Policy': policy },
      body: '<!doctype html><script type="module" src="/security-probe.js"></script>',
    })
  );
  await page.goto('/security-probe.html');
  await expect
    .poll(() => page.evaluate(() => (window as any).securityResult), { timeout: 30_000 })
    .toEqual({
      detected: true,
      decoderCount: decoder.length,
      mime: 'image/jpeg',
      width: 128,
      height: 128,
      workerResult: 'worker-ready',
      printText: 'Printable trip',
      imageWidth: 128,
    });
  expect(await page.evaluate(() => (window as any).securityViolations)).toEqual([]);
});

test('inline injection and an unrelated backend are blocked while approved backend fetches work', async ({
  page,
  request,
}) => {
  const response = await request.get('/dashboard');
  const policy = response.headers()['content-security-policy'];
  const calls: string[] = [];
  await page.route('http://127.0.0.1:5199/**', (route) => {
    calls.push(route.request().url());
    return route.fulfill({ headers: { 'Access-Control-Allow-Origin': '*' }, json: { ok: true } });
  });
  await page.route('https://unrelated-project.example.invalid/**', (route) => {
    calls.push(route.request().url());
    return route.abort();
  });
  await page.route('**/security-boundary.js', (route) =>
    route.fulfill({
      contentType: 'text/javascript',
      body: `
    const injected=document.createElement('script');injected.textContent='window.injected=true';document.body.append(injected);
    const allowed=await fetch('http://127.0.0.1:5199/rest/v1/example').then(r=>r.json());
    const foreign=await fetch('https://unrelated-project.example.invalid/rest/v1/example').then(()=>false,()=>true);
    window.securityResult={allowed:allowed.ok,foreignBlocked:foreign,injected:window.injected===true};
  `,
    })
  );
  await page.route('**/security-boundary.html', (route) =>
    route.fulfill({
      contentType: 'text/html',
      headers: { 'Content-Security-Policy': policy },
      body: '<!doctype html><body><script type="module" src="/security-boundary.js"></script></body>',
    })
  );
  await page.goto('/security-boundary.html');
  await expect
    .poll(() => page.evaluate(() => (window as any).securityResult))
    .toEqual({ allowed: true, foreignBlocked: true, injected: false });
  expect(calls).toEqual(['http://127.0.0.1:5199/rest/v1/example']);
});
