// Loopback-only check of the actual compiled CSS. No application Auth is loaded.
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { createServer } from "node:http";
import { resolve, sep } from "node:path";
import { chromium } from "playwright";

assert.ok(process.argv[2], "Provide a generated website distribution");
const root = resolve(process.argv[2]);
const styles = (await readdir(resolve(root, "assets"))).filter((name) =>
  /^index-[\w-]+\.css$/.test(name),
);
assert.equal(styles.length, 1, "Use the real compiled application stylesheet");
const harness = `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="stylesheet" href="/assets/${styles[0]}"><title>Local theme qualification</title>
<main class="p-6 bg-surface-card text-content">
<p class="text-body">Trip details</p><div class="relative h-28 w-full">
<span class="bg-photo-overlay text-photo-overlay-text text-caption px-2 py-1">Photographer credit</span>
<button class="bg-photo-overlay text-photo-overlay-text text-caption px-2 py-1">Change cover</button>
</div></main>`;
const server = createServer(async (req, res) => {
  try {
    const name = new URL(req.url, "http://127.0.0.1").pathname;
    if (name === "/probe") {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(harness);
      return;
    }
    const path = resolve(root, "." + decodeURIComponent(name));
    assert.ok(path.startsWith(root + sep) && path.endsWith(".css"));
    res.writeHead(200, { "Content-Type": "text/css; charset=utf-8" });
    res.end(await readFile(path));
  } catch {
    res.writeHead(404);
    res.end("Not found");
  }
});
await new Promise((done) => server.listen(0, "127.0.0.1", done));
const origin = "http://127.0.0.1:" + server.address().port;
let browser;
const checks = [],
  external = [];
try {
  browser = await chromium.launch({ headless: true, channel: "chrome" });
  for (const [device, viewport] of [
    ["desktop", { width: 1365, height: 900 }],
    ["phone", { width: 390, height: 844 }],
  ]) {
    const context = await browser.newContext({ viewport });
    await context.route("**/*", (route) => {
      if (new URL(route.request().url()).origin === origin)
        return route.continue();
      external.push(route.request().url());
      return route.abort();
    });
    try {
      const page = await context.newPage();
      await page.goto(origin + "/probe");
      for (const dark of [false, true])
        for (const scale of [1, 1.5]) {
          const actual = await page.evaluate(
            ({ dark, scale }) => {
              document.documentElement.classList.toggle("dark", dark);
              document.documentElement.style.setProperty(
                "--fs-scale-body",
                String(scale),
              );
              document.documentElement.style.setProperty(
                "--fs-scale-caption",
                String(scale),
              );
              const control = getComputedStyle(
                document.querySelector("button"),
              );
              const credit = getComputedStyle(document.querySelector("span"));
              return {
                background: control.backgroundColor,
                foreground: control.color,
                creditBackground: credit.backgroundColor,
                creditForeground: credit.color,
                bodySize: parseFloat(
                  getComputedStyle(document.querySelector("p")).fontSize,
                ),
                captionSize: parseFloat(control.fontSize),
                overflow: document.documentElement.scrollWidth > innerWidth,
              };
            },
            { dark, scale },
          );
          assert.equal(actual.background, "rgba(0, 0, 0, 0.55)");
          assert.equal(actual.foreground, "rgb(255, 255, 255)");
          assert.equal(actual.creditBackground, actual.background);
          assert.equal(actual.creditForeground, actual.foreground);
          assert.equal(actual.bodySize, 14 * scale);
          assert.equal(actual.captionSize, 12 * scale);
          assert.equal(actual.overflow, false);
          checks.push({
            device,
            dark,
            scale,
            photoContrastPreserved: true,
            typePreferenceApplied: true,
            horizontalOverflow: false,
          });
        }
    } finally {
      await context.close();
    }
  }
  assert.deepEqual(external, []);
  console.log(
    JSON.stringify({ checks, external_requests: 0, production_mutations: 0 }),
  );
} finally {
  await browser?.close();
  await new Promise((done) => server.close(done));
}
