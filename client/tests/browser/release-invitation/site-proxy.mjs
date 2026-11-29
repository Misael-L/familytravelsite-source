// Fixed local TLS transport for real service-worker-owned requests. No remote
// socket or DNS lookup exists: both accepted CONNECT names map to one local TLS
// listener, whose API forwarding target is the disposable IPv4 service only.
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import { createHash, X509Certificate } from 'node:crypto';
import { existsSync } from 'node:fs';
import { chmod, readFile, realpath, stat, unlink } from 'node:fs/promises';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import path from 'node:path';
import { URL } from 'node:url';

export async function releaseSiteProxy(fixture, folder, initial, allowedDirectories) {
  assert.match(folder, /^\/private\/tmp\/family-release-product-[^/]+$/);
  assert.equal(await realpath(folder), folder);
  assert.equal((await stat(folder)).mode & 0o077, 0);
  assert.equal(fixture.api, 'http://127.0.0.1:59721');
  const policy = JSON.parse(await readFile(new URL('../../../corePrimaryProfiles.json', import.meta.url), 'utf8'));
  const hash = (value) => createHash('sha256').update(value).digest('hex');
  assert.equal(hash(fixture.logical_site), policy.productionSiteSha256);
  assert.equal(hash(fixture.logical_api), policy.originSha256);
  const site = new URL(fixture.logical_site),
    api = new URL(fixture.logical_api);
  assert.equal(site.protocol, 'https:');
  assert.equal(api.protocol, 'https:');
  assert.equal(site.origin, fixture.logical_site);
  assert.equal(api.origin, fixture.logical_api);
  const directories = new Set();
  for (const entry of allowedDirectories) {
    assert.ok(entry.startsWith('/private/tmp/'));
    assert.equal(await realpath(entry), entry);
    assert.ok((await stat(entry)).isDirectory());
    directories.add(entry);
  }
  assert.ok(directories.has(initial));
  let directory = initial,
    offline = false;
  const keyFile = path.join(folder, 'tls-key-private.pem'),
    certFile = path.join(folder, 'tls-certificate.pem');
  assert.ok(!existsSync(keyFile) && !existsSync(certFile));
  const openssl = '/opt/homebrew/opt/openssl@3/bin/openssl';
  execFileSync(
    openssl,
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-days',
      '1',
      '-subj',
      '/CN=fixture.invalid',
      '-addext',
      'subjectAltName=DNS:' + site.hostname + ',DNS:' + api.hostname,
      '-keyout',
      keyFile,
      '-out',
      certFile,
    ],
    { stdio: 'ignore' }
  );
  await chmod(keyFile, 0o600);
  await chmod(certFile, 0o600);
  const certificate = await readFile(certFile),
    key = await readFile(keyFile);
  const spki = createHash('sha256')
    .update(new X509Certificate(certificate).publicKey.export({ type: 'spki', format: 'der' }))
    .digest('base64');
  const events = [],
    sockets = new Set(),
    types = {
      '.html': 'text/html',
      '.js': 'application/javascript',
      '.mjs': 'application/javascript',
      '.css': 'text/css',
      '.json': 'application/json',
      '.webmanifest': 'application/manifest+json',
      '.svg': 'image/svg+xml',
      '.png': 'image/png',
      '.webp': 'image/webp',
      '.jpg': 'image/jpeg',
      '.woff': 'font/woff',
      '.woff2': 'font/woff2',
      '.ttf': 'font/ttf',
      '.wasm': 'application/wasm',
    };
  const track = (socket) => {
    sockets.add(socket);
    socket.on('error', () => {});
    socket.on('close', () => sockets.delete(socket));
  };
  const contentCache = new Map();
  const read = async (file) => {
    if (contentCache.has(file)) return contentCache.get(file);
    assert.equal(await realpath(file), file);
    const bytes = await readFile(file);
    contentCache.set(file, bytes);
    return bytes;
  };
  const tls = https.createServer({ key, cert: certificate }, async (request, response) => {
    const host = request.headers.host;
    if (
      offline ||
      ![site.host, api.host].includes(host) ||
      !request.url.startsWith('/') ||
      request.url.startsWith('//')
    ) {
      response.writeHead(403);
      return response.end();
    }
    const url = new URL(request.url, 'https:' + '//' + host);
    if (host === api.host) {
      // Retained production bytes embed a PUBLIC key. Substitute only that
      // anonymous transport credential; preserve every real local user JWT.
      const headers = { ...request.headers, apikey: fixture.anon_key, host: new URL(fixture.api).host };
      try {
        if (
          headers.authorization &&
          JSON.parse(Buffer.from(headers.authorization.split('.')[1], 'base64url')).role === 'anon'
        )
          headers.authorization = 'Bearer ' + fixture.anon_key;
      } catch {
        /* A malformed user credential remains malformed at GoTrue. */
      }
      // Forward original body and actual service responses. No successful API
      // response or user JWT is fabricated; redirects are never followed here.
      const upstream = http.request(
        fixture.api + url.pathname + url.search,
        { method: request.method, headers },
        (result) => {
          events.push({ kind: 'api', path: url.pathname, method: request.method, status: result.statusCode });
          response.writeHead(result.statusCode, result.headers);
          result.pipe(response);
        }
      );
      upstream.on('error', () => {
        if (!response.headersSent) response.writeHead(502);
        response.end();
      });
      request.on('aborted', () => upstream.destroy());
      request.pipe(upstream);
      return;
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      response.writeHead(405);
      return response.end();
    }
    try {
      let file = path.resolve(directory, '.' + decodeURIComponent(url.pathname));
      assert.ok(file === directory || file.startsWith(directory + '/'));
      let body;
      try {
        body = await read(file);
      } catch {
        if (!request.headers.accept?.includes('text/html')) {
          response.writeHead(404);
          return response.end();
        }
        file = path.join(directory, 'index.html');
        body = await read(file);
      }
      events.push({
        kind: 'site',
        path: url.pathname,
        status: 200,
        artifact: directory === initial ? 'prior' : 'current',
      });
      response.writeHead(200, {
        'content-type': types[path.extname(file)] ?? 'application/octet-stream',
        'cache-control': 'no-store',
      });
      response.end(request.method === 'HEAD' ? undefined : body);
    } catch {
      response.writeHead(500);
      response.end();
    }
  });
  tls.on('connection', track);
  tls.on('upgrade', (_request, socket) => socket.end('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n'));
  await new Promise((resolve) => tls.listen(0, '127.0.0.1', resolve));
  const tlsPort = tls.address().port,
    authorities = new Set([site.host + ':443', api.host + ':443']);
  const proxy = http.createServer((_request, response) => {
    response.writeHead(403);
    response.end();
  });
  proxy.on('connection', track);
  proxy.on('connect', (request, socket, head) => {
    const denied = offline || !authorities.has(request.url);
    events.push({ kind: 'connect', authority: request.url, denied });
    if (denied) {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      return;
    }
    const upstream = net.connect(tlsPort, '127.0.0.1', () => {
      socket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      if (head.length) upstream.write(head);
      socket.pipe(upstream);
      upstream.pipe(socket);
    });
    track(upstream);
    upstream.on('error', () => socket.destroy());
    socket.on('close', () => upstream.destroy());
  });
  proxy.on('upgrade', (_request, socket) => socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n'));
  await new Promise((resolve) => proxy.listen(0, '127.0.0.1', resolve));
  return {
    url: 'http://127.0.0.1:' + proxy.address().port,
    spki,
    events,
    switchDirectory(next) {
      assert.ok(directories.has(next));
      directory = next;
    },
    setOffline(value) {
      offline = value;
      if (value) for (const socket of sockets) socket.destroy();
    },
    async close() {
      for (const socket of sockets) socket.destroy();
      await Promise.all([new Promise((resolve) => proxy.close(resolve)), new Promise((resolve) => tls.close(resolve))]);
      assert.ok((await readFile(keyFile)).equals(key));
      assert.ok((await readFile(certFile)).equals(certificate));
      await unlink(keyFile);
      await unlink(certFile);
    },
  };
}
