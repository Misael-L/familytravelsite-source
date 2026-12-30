/* global Buffer, URL, process */
/** Owned TLS transport for the exact Costs candidate; never connects to the named hosted origins. */
import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, X509Certificate } from 'node:crypto';
import { readFile, realpath } from 'node:fs/promises';
import { request as httpRequest, createServer as httpServer } from 'node:http';
import { request as httpsRequest, createServer as httpsServer } from 'node:https';
import { connect } from 'node:net';
import path from 'node:path';
import { hash, save } from './compiledRemovalApp.mjs';
export { costs, localRows, login, save, session, until } from './compiledRemovalApp.mjs';
const mime = {
  '.js': 'application/javascript',
  '.mjs': 'application/javascript',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.avif': 'image/avif',
  '.css': 'text/css',
  '.html': 'text/html',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
  '.wasm': 'application/wasm',
  '.webp': 'image/webp',
};
export async function artifactServers(input, contract = 'schema303-preview') {
  assert(['schema303-preview', 'schema305-production', 'schema308-trip-lifecycle'].includes(contract));
  const production = contract !== 'schema303-preview';
  const lifecycle = contract === 'schema308-trip-lifecycle';
  const policy = JSON.parse(await readFile(new URL('../../corePrimaryProfiles.json', import.meta.url), 'utf8'));
  assert.equal(hash(Buffer.from(input.api)), policy.originSha256);
  assert.equal(hash(Buffer.from(input.site)), production ? policy.productionSiteSha256 : policy.previewSiteSha256);
  assert.equal(input.ownedApi, 'http://127.0.0.1:58071');
  const root = await realpath(input.artifact);
  assert(
    root.startsWith(
      lifecycle
        ? '/private/tmp/family-https-trip-lifecycle308-build-'
        : production
          ? '/private/tmp/family-https-costs305-build-'
          : '/private/tmp/family-https-costs303-build-'
    ) && root.endsWith('/source/client/dist')
  );
  for (const [name, digest] of Object.entries(input.manifest))
    assert.equal(hash(await readFile(path.join(root, name))), digest);
  const cert = await readFile(input.certificate),
    key = await readFile(input.certificateKey);
  const x509 = new X509Certificate(cert),
    pin = createHash('sha256')
      .update(x509.publicKey.export({ type: 'spki', format: 'der' }))
      .digest('base64');
  const api = new URL(input.api),
    site = new URL(input.site),
    other = new URL(input.other);
  for (const u of [api, site, other]) {
    assert.equal(u.protocol, 'https:');
    assert.equal(u.origin + '/', u.href);
    assert(x509.checkHost(u.hostname));
  }
  const allowed = new Set([api.host + ':443', site.host + ':443', other.host + ':443']);
  let verifiedTLSRequests = 0;
  const sockets = new Set(),
    requests = [],
    denied = [],
    translations = [];
  const own = (socket) => {
    sockets.add(socket);
    socket.once('close', () => sockets.delete(socket));
    return socket;
  };
  const headerText = (await readFile(path.join(root, '_headers'), 'utf8')).split(/\r?\n/);
  const headersFor = (file) => {
    const headers = {};
    let pattern;
    for (const line of headerText) {
      if (!line.trim() || line.startsWith('#')) continue;
      if (!/^\s/.test(line)) {
        pattern = line.trim();
        continue;
      }
      if (pattern !== '/*' && !(pattern === '/assets/*' && file.startsWith('assets/'))) continue;
      const i = line.indexOf(':');
      if (i > 0) headers[line.slice(0, i).trim().toLowerCase()] = line.slice(i + 1).trim();
    }
    return headers;
  };
  const tls = httpsServer({ cert, key }, async (req, res) => {
    try {
      assert(req.url.startsWith('/') && !req.url.startsWith('//'));
      const observed = { method: req.method, host: req.headers.host, path: new URL(req.url, input.site).pathname };
      requests.push(observed);
      if (req.headers.host === api.host) {
        const headers = { ...req.headers, host: new URL(input.ownedApi).host };
        delete headers['proxy-connection'];
        const before = headers.authorization;
        if (headers.apikey === input.publicKey) headers.apikey = input.probePublicKey;
        if (before === 'Bearer ' + input.publicKey) {
          headers.authorization = 'Bearer ' + input.probePublicKey;
          translations.push({ anonymous_key_only: true });
        } else assert.equal(headers.authorization, before);
        const upstream = httpRequest(
          new URL(req.url, input.ownedApi),
          { method: req.method, headers, agent: false },
          (reply) => {
            observed.status = reply.statusCode;
            if (reply.statusCode >= 400) {
              let bytes = 0;
              const parts = [];
              reply.on('data', (part) => {
                if (bytes < 4096) parts.push(part.subarray(0, 4096 - bytes));
                bytes += part.length;
              });
              reply.once('end', () => {
                observed.error_body = Buffer.concat(parts).toString();
              });
            }
            res.writeHead(reply.statusCode, reply.headers);
            reply.pipe(res);
          }
        );
        upstream.on('error', () => {
          if (!res.headersSent) res.writeHead(502);
          res.end();
        });
        req.pipe(upstream);
        return;
      }
      assert([site.host, other.host].includes(req.headers.host));
      if (!['GET', 'HEAD'].includes(req.method)) {
        res.writeHead(405);
        return res.end();
      }
      let file = decodeURIComponent(new URL(req.url, input.site).pathname).slice(1);
      if (!file || (!path.extname(file) && !Object.hasOwn(input.manifest, file))) file = 'index.html';
      const target = path.resolve(root, file);
      if (!target.startsWith(root + path.sep) || !Object.hasOwn(input.manifest, file)) {
        res.writeHead(404);
        return res.end();
      }
      const bytes = await readFile(target);
      assert.equal(hash(bytes), input.manifest[file]);
      res.writeHead(200, {
        ...headersFor(file),
        'content-type': mime[path.extname(file)] ?? 'application/octet-stream',
      });
      res.end(req.method === 'HEAD' ? undefined : bytes);
    } catch {
      if (!res.headersSent) res.writeHead(500);
      res.end();
    }
  });
  tls.on('connection', own);
  await new Promise((resolve) => tls.listen(0, '127.0.0.1', resolve));
  const proxy = httpServer((_req, res) => {
    res.writeHead(403);
    res.end();
  });
  proxy.on('connection', own);
  proxy.on('connect', (req, socket, head) => {
    if (!allowed.has(req.url)) {
      denied.push(req.url);
      socket.end('HTTP/1.1 403 Forbidden\r\n\r\n');
      return;
    }
    const upstream = own(
      connect({ host: '127.0.0.1', port: tls.address().port }, () => {
        socket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
        if (head.length) upstream.write(head);
        upstream.pipe(socket);
        socket.pipe(upstream);
      })
    );
    upstream.on('error', () => socket.destroy());
    socket.on('error', () => upstream.destroy());
    socket.once('close', () => upstream.destroy());
  });
  await new Promise((resolve) => proxy.listen(0, '127.0.0.1', resolve));
  return {
    fetch: async (request) => {
      const url = new URL(request.url());
      assert.equal(url.origin, api.origin);
      const headers = { ...request.headers(), host: api.host, 'accept-encoding': 'identity' };
      const bytes = request.postDataBuffer();
      assert(bytes === null || Buffer.isBuffer(bytes));
      delete headers['transfer-encoding'];
      if (bytes !== null) headers['content-length'] = String(bytes.length);
      return new Promise((resolve, reject) => {
        const call = httpsRequest(
          {
            hostname: '127.0.0.1',
            port: tls.address().port,
            servername: api.hostname,
            ca: cert,
            method: request.method(),
            path: url.pathname + url.search,
            headers,
            agent: false,
          },
          (reply) => {
            const parts = [];
            let length = 0;
            reply.on('data', (part) => {
              length += part.length;
              if (length > 16 * 1024 * 1024) call.destroy(Error('Owned TLS response bound exceeded'));
              else parts.push(part);
            });
            reply.on('error', reject);
            reply.on('end', () => {
              try {
                const body = Buffer.concat(parts),
                  responseHeaders = {};
                for (const [name, value] of Object.entries(reply.headers))
                  if (value !== undefined && !['transfer-encoding', 'connection'].includes(name))
                    responseHeaders[name] = Array.isArray(value) ? value.join(', ') : value;
                assert(!responseHeaders['content-encoding'] || responseHeaders['content-encoding'] === 'identity');
                responseHeaders['content-length'] = String(body.length);
                verifiedTLSRequests++;
                resolve({
                  status: () => reply.statusCode,
                  headers: () => ({ ...responseHeaders }),
                  body: async () => body,
                  text: async () => body.toString(),
                  dispose: async () => {},
                  fulfillment: () => ({ status: reply.statusCode, headers: { ...responseHeaders } }),
                });
              } catch (error) {
                reject(error);
              }
            });
          }
        );
        call.on('socket', own);
        call.on('error', reject);
        call.setTimeout(35000, () => call.destroy(Error('Owned TLS request timed out')));
        if (bytes) call.write(bytes);
        call.end();
      });
    },
    site: site.origin,
    other: other.origin,
    proxy: 'http://127.0.0.1:' + proxy.address().port,
    pin,
    proof: () => ({
      requests,
      denied_tunnels: denied,
      anonymous_key_translations: translations.length,
      authenticated_bearer_unchanged: true,
      hosted_connections: 0,
      independently_verified_TLS_requests: verifiedTLSRequests,
      TLS_public_key_pin: pin,
    }),
    close: async () => {
      for (const s of sockets) s.destroy();
      await Promise.all([new Promise((resolve) => proxy.close(resolve)), new Promise((resolve) => tls.close(resolve))]);
    },
  };
}
export async function launchOwnedBrowser(input, output, servers) {
  const owner = await chromium.launchServer({
    channel: 'chrome',
    headless: true,
    host: '127.0.0.1',
    proxy: { server: servers.proxy },
    args: [
      '--disable-background-networking',
      '--disable-component-update',
      '--disable-sync',
      '--ignore-certificate-errors-spki-list=' + servers.pin,
      '--family-qa-owner=' + input.browserNonce + '-httpscosts303',
    ],
  });
  const parts = execFileSync('/bin/ps', ['-o', 'pid=,ppid=,pgid=,uid=,lstart=', '-p', String(owner.process().pid)], {
    encoding: 'utf8',
    env: { ...process.env, LC_ALL: 'C' },
  })
    .trim()
    .split(/\s+/);
  const [pid, parent_pid, pgid, uid] = parts.slice(0, 4).map(Number);
  assert.equal(parent_pid, process.pid);
  assert.equal(pgid, pid);
  assert.equal(uid, process.getuid());
  await save(output, 'chromium-owner-private.json', {
    format: 'family-booking-chromium-owner.v1',
    nonce: input.browserNonce,
    parent_pid,
    pid,
    pgid,
    uid,
    lstart: parts.slice(4).join(' '),
  });
  return { owner, browser: await chromium.connect(owner.wsEndpoint()) };
}
