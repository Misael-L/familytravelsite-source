// Loopback-only static distribution check; never loads the application's Auth.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import { createServer } from "node:http";
import { resolve, sep } from "node:path";
import { chromium } from "playwright";
import { verifyLegalAssets } from "../../client/verifyLegalAssets.mjs";

assert.ok(process.argv[2], "Provide a generated distribution");
const root = resolve(process.argv[2]);
verifyLegalAssets(root);
const harness =
  '<!doctype html><title>Local legal check</title><script>navigator.serviceWorker.register("/sw.js")</script>';
const server = createServer(async (req, res) => {
  try {
    const name = decodeURIComponent(
      new URL(req.url, "http://127.0.0.1").pathname,
    );
    if (name === "/_legal_probe") {
      res.writeHead(200, { "Content-Type": "text/html" });
      res.end(harness);
      return;
    }
    const path = resolve(root, "." + name);
    assert.ok(path.startsWith(root + sep) && (await stat(path)).isFile());
    const mime = path.endsWith(".html")
      ? "text/html"
      : path.endsWith(".js")
        ? "text/javascript"
        : path.endsWith(".css")
          ? "text/css"
          : path.endsWith(".txt")
            ? "text/plain"
            : path.endsWith(".md")
              ? "text/markdown"
              : path.endsWith(".tar.gz")
                ? "application/gzip"
                : "application/octet-stream";
    res.writeHead(200, {
      "Content-Type": mime.startsWith("text/")
        ? mime + "; charset=utf-8"
        : mime,
      "Cache-Control": "no-cache",
    });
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
  externalRequests = [];
try {
  browser = await chromium.launch({ headless: true, channel: "chrome" });
  for (const [device, viewport] of [
    ["desktop", { width: 1365, height: 900 }],
    ["phone", { width: 390, height: 844 }],
  ]) {
    const context = await browser.newContext({ viewport });
    await context.route("**/*", (route) => {
      const url = new URL(route.request().url());
      if (url.origin === origin) return route.continue();
      externalRequests.push(url.origin);
      return route.abort();
    });
    const page = await context.newPage();
    await page.goto(origin + "/_legal_probe");
    await page.waitForFunction(
      () => !!navigator.serviceWorker.controller,
      undefined,
      { timeout: 60_000 },
    );
    for (const offline of [false, true]) {
      await context.setOffline(offline);
      for (const path of [
        "legal/index.html",
        "legal/AGPL-3.0.txt",
        "legal/GPL-3.0.txt",
        "legal/LGPL-3.0.txt",
        "legal/DATA-NOTICE.md",
        "legal/HEIC-NOTICE.md",
        "legal/HEIC-LICENSE.txt",
        "third-party-licenses.md",
      ]) {
        const response = await page.goto(origin + "/" + path);
        assert.equal(response.status(), 200);
        assert.deepEqual(
          await response.body(),
          await readFile(resolve(root, path)),
          "Navigation must return the exact legal document",
        );
        assert.equal(
          await page.evaluate(() => !!navigator.serviceWorker.controller),
          true,
        );
        checks.push({ device, offline, path, passed: true });
      }
      if (!offline) {
        const path = "legal/heic-codec-source.tar.gz";
        await page.goto(origin + "/legal/index.html");
        assert.equal(await page.locator('a[href="/' + path + '"]').count(), 1);
        const sourceHash = await page.evaluate(async (path) => {
          const response = await fetch("/" + path);
          if (
            !response.ok ||
            !response.headers.get("content-type").includes("application/gzip")
          )
            throw Error("Source download unavailable");
          const hash = await crypto.subtle.digest(
            "SHA-256",
            await response.arrayBuffer(),
          );
          return Array.from(new Uint8Array(hash), (value) =>
            value.toString(16).padStart(2, "0"),
          ).join("");
        }, path);
        assert.equal(
          sourceHash,
          createHash("sha256")
            .update(await readFile(resolve(root, path)))
            .digest("hex"),
        );
        checks.push({
          device,
          offline,
          path,
          exact_source_download: true,
          passed: true,
        });
      }
    }
    await context.close();
  }
  assert.equal(externalRequests.length, 0, "No hosted request is allowed");
  console.log(
    JSON.stringify({ checks, external_requests: 0, production_mutations: 0 }),
  );
} finally {
  await browser?.close();
  await new Promise((done) => server.close(done));
}
