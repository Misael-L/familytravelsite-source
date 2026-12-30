/** Route immutable preview bytes and unchanged API replies to an owned fixture.
 * No business response replacement, authenticated token rewrite or live egress. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, realpath } from 'node:fs/promises';
import path from 'node:path';
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
/** Check every frozen byte with bounded reads; metadata cannot admit a rollout. */
export async function verifyFrozenAssets345(artifact, manifest) {
  assert.equal(typeof artifact, 'string');
  assert.equal(path.resolve(artifact), artifact);
  assert(manifest && Object.getPrototypeOf(manifest) === Object.prototype);
  const entries = Object.entries(manifest);
  assert(entries.length > 0 && entries.length <= 8192);
  for (const [name, digest] of entries) {
    assert(typeof name === 'string' && name.length > 0 && !name.includes('..') && !path.isAbsolute(name));
    assert.equal(typeof digest, 'string');
    assert(/^[a-f0-9]{64}$/.test(digest));
  }
  const folder = await realpath(artifact);
  assert.equal(folder, artifact);
  for (let i = 0; i < entries.length; i += 32) {
    assert.equal(await realpath(artifact), folder);
    const results = await Promise.allSettled(entries.slice(i, i + 32).map(async ([name, digest]) => {
      const target = path.join(folder, name);
      assert.equal(await realpath(target), target);
      assert.equal(hash(await readFile(target)), digest);
    }));
    // Drain the bounded read batch before refusing; no background validation
    // may be mistaken for a completed frozen-byte check.
    for (const result of results) if (result.status === 'rejected') throw result.reason;
  }
  assert.equal(await realpath(artifact), folder);
  return Object.freeze({ files: entries.length, artifact: folder });
}
const mime = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
};
export async function endpointArtifact345(input) {
  const policy = JSON.parse(await readFile(new URL('../../corePrimaryProfiles.json', import.meta.url), 'utf8'));
  assert.equal(input.endpointArtifact, 'family.preview-https345.v1');
  assert.equal(hash(input.api), policy.originSha256);
  assert.equal(hash(input.site), policy.previewSiteSha256);
  assert.equal(input.local_api, 'http://127.0.0.1:58071');
  assert(/^http:\/\/127\.0\.0\.1:[0-9]{4,5}\/__edge\/$/.test(input.edge_relay));
  assert(input.public_key.startsWith('sb_publishable_'));
  const folder = await realpath(input.artifact);
  assert(
    folder.startsWith('/private/tmp/family-trip-governance-preview345-build-') && folder.endsWith('/source/client/dist')
  );
  const canonical =
    '{' +
    Object.keys(input.manifest)
      .sort()
      .map((k) => JSON.stringify(k) + ': ' + JSON.stringify(input.manifest[k]))
      .join(', ') +
    '}';
  assert.equal(hash(canonical), input.manifest_sha256);
  for (const [name, digest] of Object.entries(input.manifest)) {
    const target = path.join(folder, name);
    assert(!name.includes('..') && !path.isAbsolute(name));
    assert.equal(await realpath(target), target);
    assert.equal(hash(await readFile(target)), digest);
  }
  // Reproduce the exact staged asset policy, rather than invent a stricter
  // document policy in this adapter. The manifest above binds these bytes.
  assert(Object.hasOwn(input.manifest, '_headers'));
  const assetHeaders = await readFile(path.join(folder, '_headers'), 'utf8');
  const referrerPolicy = /^  Referrer-Policy: (.+)$/m.exec(assetHeaders)?.[1];
  assert.equal(referrerPolicy, 'strict-origin-when-cross-origin');
  const observed = [];
  const adapt = (route, context) => {
    const req = route.request();
    const fetch = async (options = {}) => {
      const u = new URL(req.url());
      assert.equal(u.origin, input.api);
      assert(/^\/(auth|rest|storage|functions)\/v1\//.test(u.pathname));
      const headers = { ...req.headers() };
      for (const key of [
        'host',
        'connection',
        'content-length',
        'origin',
        'referer',
        'sec-fetch-site',
        'sec-fetch-mode',
        'sec-fetch-dest',
      ])
        delete headers[key];
      headers.connection = 'close';
      if (headers.apikey) {
        assert.equal(headers.apikey, input.public_key);
        headers.apikey = input.anon;
      }
      if (headers.authorization === 'Bearer ' + input.public_key) headers.authorization = 'Bearer ' + input.anon;
      let target = input.local_api + u.pathname + u.search;
      if (u.pathname.startsWith('/functions/v1/')) {
        const name = u.pathname.slice('/functions/v1/'.length);
        assert(
          [
            'public-trip',
            'search-unsplash',
            'get-family-export-download',
            'save-existing-trip-cover',
            'save-new-trip-cover',
            'verify-trip-cover-photo',
            'verify-new-trip-cover-photo',
            'dispatch-family-exports',
            'dispatch-photo-downloads',
          ].includes(name)
        );
        assert(!u.search);
        target = input.edge_relay + name;
      }
      assert(!options.url && !options.headers && !options.postData && !options.method);
      const started = Date.now();
      const event = { method: req.method(), path: u.pathname, phase: 'sending' };
      if (u.pathname === '/functions/v1/public-trip') {
        const body = req.postDataJSON();
        Object.assign(event, { action: body?.action, kind: body?.kind, body_keys: Object.keys(body ?? {}).sort() });
        // Synthetic fixture capabilities only; retained privately for direct
        // comparison if the browser fails, never in public receipts.
        const { writeFile } = await import('node:fs/promises');
        await writeFile(
          path.join(path.dirname(input.control_file), 'last-public-request-private.json'),
          JSON.stringify(body),
          { mode: 0o600 }
        );
      }
      observed.push(event);
      const response = await context.request.fetch(target, {
        method: req.method(),
        headers,
        data: req.postDataBuffer() ?? undefined,
        maxRedirects: 0,
        timeout: 45000,
      });
      Object.assign(event, { phase: 'received', status: response.status(), elapsed_ms: Date.now() - started });
      if (
        input.read_context_diagnostics === true &&
        ['/rest/v1/rpc/get_family_trip_header_context_v1', '/rest/v1/rpc/get_family_trip_cover_context_v2'].includes(
          u.pathname
        )
      ) {
        const bytes = await response.body();
        assert(bytes.length <= 65536);
        const { appendFile } = await import('node:fs/promises');
        await appendFile(
          path.join(path.dirname(input.control_file), 'read-context-diagnostics-private.jsonl'),
          JSON.stringify({ path: u.pathname, status: response.status(), body: JSON.parse(bytes.toString('utf8')) }) +
            '\n',
          { mode: 0o600 }
        );
      }
      return response;
    };
    return {
      request: () => req,
      fetch,
      fulfill: (options) => route.fulfill(options),
      abort: (...args) => route.abort(...args),
      continue: async () => {
        const u = new URL(req.url());
        if (u.origin === input.site) {
          assert(['GET', 'HEAD'].includes(req.method()));
          const requested = decodeURIComponent(u.pathname).replace(/^\//, '');
          assert(!requested.includes('..'));
          const name = Object.hasOwn(input.manifest, requested) ? requested : 'index.html';
          const bytes = await readFile(path.join(folder, name));
          assert.equal(hash(bytes), input.manifest[name]);
          return route.fulfill({
            status: 200,
            contentType: mime[path.extname(name)] ?? 'application/octet-stream',
            headers: { 'cache-control': 'no-store', 'referrer-policy': referrerPolicy },
            body: req.method() === 'HEAD' ? undefined : bytes,
          });
        }
        if (u.origin === input.api) return route.fulfill({ response: await fetch() });
        assert(['data:', 'blob:'].includes(u.protocol));
        return route.continue();
      },
    };
  };
  return { site: input.site, other: input.site, adapt, observed, close: async () => {} };
}
