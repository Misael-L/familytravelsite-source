import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile, realpath, stat, unlink, writeFile } from 'node:fs/promises';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import path from 'node:path';
import process from 'node:process';
import { URL } from 'node:url';
import policy from '../../../corePrimaryProfiles.json' with { type: 'json' };

const hash = (v) => createHash('sha256').update(v).digest('hex');
const mime = {
  '.html': 'text/html',
  '.js': 'application/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.wasm': 'application/wasm',
  '.txt': 'text/plain',
  '.md': 'text/plain',
  '.mp4': 'video/mp4',
};

/** Only these two reviewed logical HTTPS origins can reach nonce-owned loopback services. */
export async function primaryProxy({ site, api, localApi, publicKey, gatewayKey, directory, directories, stage }) {
  assert.equal(hash(site), policy.productionSiteSha256);
  assert.equal(hash(api), policy.originSha256);
  for (const origin of [site, api]) {
    const u = new URL(origin);
    assert.equal(u.origin, origin);
    assert.equal(u.protocol, 'https:');
    assert.equal(u.port, '');
  }
  const target = new URL(localApi);
  assert.equal(target.origin, localApi);
  assert.equal(target.hostname, '127.0.0.1');
  assert.equal(target.protocol, 'http:');
  assert.ok(Number(target.port) >= 59840 && Number(target.port) <= 59950);
  assert.match(publicKey, /^sb_publishable_[A-Za-z0-9_-]+$/);
  assert.match(gatewayKey, /^eyJ[A-Za-z0-9_.-]+$/);
  assert.match(stage, /^\/private\/tmp\/family-planner-worker-[^/]+$/);
  assert.equal(await realpath(stage), stage);
  const owner = await stat(stage);
  assert.equal(owner.uid, process.getuid());
  assert.equal(owner.mode & 0o077, 0);
  assert.ok(Array.isArray(directories) && directories.length === 2 && new Set(directories).size === 2);
  for (const root of directories) {
    assert.match(root, /^\/private\/tmp\/family-/);
    assert.equal(await realpath(root), root);
    assert.ok((await stat(root)).isDirectory());
  }
  const roots = new Set(directories);
  assert.ok(roots.has(directory));
  const hosts = new Map([
    [new URL(site).host, site],
    [new URL(api).host, api],
  ]);
  const allowed = new Set([...hosts.keys()].map((h) => h + ':443'));
  const keyPath = path.join(stage, 'proxy-key-private.pem'),
    certPath = path.join(stage, 'proxy-cert.pem'),
    configPath = path.join(stage, 'proxy-cert-private.cnf');
  for (const p of [keyPath, certPath, configPath]) assert.equal(await stat(p).catch(() => null), null);
  await writeFile(
    configPath,
    '[req]\nprompt=no\ndistinguished_name=dn\nx509_extensions=extensions\n[dn]\nCN=' +
      new URL(site).hostname +
      '\n[extensions]\nsubjectAltName=' +
      [...hosts.keys()].map((h) => 'DNS:' + h).join(',') +
      '\n',
    { mode: 0o600 }
  );
  const taskMask = process.umask(0o077);
  try {
    execFileSync(
      'openssl',
      [
        'req',
        '-x509',
        '-newkey',
        'rsa:2048',
        '-nodes',
        '-days',
        '1',
        '-config',
        configPath,
        '-keyout',
        keyPath,
        '-out',
        certPath,
      ],
      { stdio: 'ignore', env: process.env }
    );
  } finally {
    process.umask(taskMask);
  }
  // OpenSSL inherits this isolated process's private umask; never install the test CA globally.
  for (const p of [keyPath, certPath]) {
    const s = await stat(p);
    assert.equal(s.uid, process.getuid());
    assert.equal(s.mode & 0o077, 0);
  }
  const tokens = new Map();
  const knownSessions = new Map(),
    logoutEvents = [];
  let sequence = 0,
    profile = 'infra',
    phase = 'infra';
  const identity = (authorization = '') => {
    try {
      const value = JSON.parse(Buffer.from(authorization.replace(/^Bearer /, '').split('.')[1], 'base64url'));
      if (value.role !== 'authenticated' || !value.sub || !value.session_id) return null;
      const person = hash(value.sub),
        session = hash(value.session_id);
      if (!knownSessions.has(person)) knownSessions.set(person, new Set());
      knownSessions.get(person).add(session);
      return { person, session, aal: value.aal };
    } catch {
      return null;
    }
  };
  const sockets = new Set(),
    events = [],
    errors = [],
    faults = [];
  let offline = false,
    selected = directory,
    apiFault = null,
    siteFault = null,
    closing = false;
  const remember = (socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    socket.on('error', () => {});
  };
  const headerRules = async (root, url) => {
    const rows = (await readFile(path.join(root, '_headers'), 'utf8')).split(/\r?\n/),
      result = {};
    let active = false;
    for (const row of rows) {
      if (!row.trim() || row.trim().startsWith('#')) continue;
      if (!/^\s/.test(row)) active = row === '/*' || row === url.pathname;
      else if (active) {
        const i = row.indexOf(':');
        if (i > 0) result[row.slice(0, i).trim()] = row.slice(i + 1).trim();
      }
    }
    return result;
  };
  const server = https.createServer(
    { key: await readFile(keyPath), cert: await readFile(certPath) },
    async (req, res) => {
      const origin = hosts.get(req.headers.host),
        u = origin ? new URL(req.url, origin) : null;
      if (!u || offline) {
        res.writeHead(403, { 'cache-control': 'no-store' });
        res.end();
        return;
      }
      const event = {
        kind: 'https',
        origin: u.origin,
        path: u.pathname,
        method: req.method,
        profile,
        phase,
        startSequence: ++sequence,
        status: null,
      };
      events.push(event);
      const send = (status, headers, body) => {
        event.status = status;
        res.writeHead(status, headers);
        res.end(req.method === 'HEAD' ? undefined : body);
      };
      try {
        if (origin === site) {
          if (!['GET', 'HEAD'].includes(req.method)) return send(405, {}, '');
          if (siteFault === u.pathname) {
            faults.push({ kind: 'precache-install-refusal', path: u.pathname });
            return send(503, { 'cache-control': 'no-store' }, 'Controlled incomplete install');
          }
          const root = selected;
          assert.equal(await realpath(root), root);
          let file = path.resolve(root, '.' + decodeURIComponent(u.pathname));
          if (!file.startsWith(root + '/')) return send(403, {}, '');
          let body;
          try {
            if (!(await stat(file)).isFile()) throw Error('route');
            body = await readFile(file);
          } catch {
            if (!req.headers.accept?.includes('text/html') || u.pathname.startsWith('/api/')) return send(404, {}, '');
            file = path.join(root, 'index.html');
            body = await readFile(file);
          }
          assert.equal(await realpath(file), file);
          return send(
            200,
            {
              'content-type': mime[path.extname(file)] ?? 'application/octet-stream',
              'cache-control': 'no-store',
              ...(await headerRules(root, u)),
            },
            body
          );
        }
        const chunks = [];
        let size = 0;
        for await (const chunk of req) {
          size += chunk.length;
          assert.ok(size <= 2 * 1024 * 1024);
          chunks.push(chunk);
        }
        const who = identity(req.headers.authorization);
        event.sessionHash = who?.session;
        const logout =
          req.method === 'POST' &&
          u.pathname === '/auth/v1/logout' &&
          (u.searchParams.get('scope') ?? 'global') === 'global' &&
          who
            ? {
                profile: event.profile,
                scope: 'global',
                startSequence: event.startSequence,
                sessionHashes: [...knownSessions.get(who.person)],
              }
            : null;
        const body = Buffer.concat(chunks),
          headers = { ...req.headers };
        if (headers.apikey !== undefined) {
          assert.equal(headers.apikey, publicKey);
          headers.apikey = gatewayKey;
        } else assert.ok(['GET', 'HEAD', 'OPTIONS'].includes(req.method));
        if (headers.authorization === 'Bearer ' + publicKey) headers.authorization = 'Bearer ' + gatewayKey;
        for (const h of ['host', 'connection', 'transfer-encoding', 'content-length']) delete headers[h];
        if (body.length) headers['content-length'] = body.length;
        const armed = req.method === 'POST' && apiFault?.path === u.pathname ? apiFault : null;
        if (armed) {
          event.fault = armed.mode;
          apiFault = null;
          faults.push({ kind: armed.mode, path: u.pathname });
          if (armed.mode === 'blocked-before-dispatch') {
            req.resume();
            res.destroy();
            return;
          }
        }
        const forward = http.request(localApi + u.pathname + u.search, { method: req.method, headers }, (upstream) => {
          event.status = upstream.statusCode;
          event.endSequence = ++sequence;
          if (
            who?.aal === 'aal2' &&
            req.method === 'POST' &&
            u.pathname.startsWith('/rest/v1/rpc/') &&
            upstream.statusCode === 200
          )
            tokens.set(event.profile, req.headers.authorization.slice('Bearer '.length));
          if (logout) logoutEvents.push({ ...logout, status: upstream.statusCode });
          if (armed?.mode === 'committed-reply-dropped') {
            assert.equal(upstream.statusCode, 200);
            upstream.resume();
            upstream.on('end', () => res.destroy());
            return;
          }
          const responseHeaders = { ...upstream.headers, 'access-control-allow-origin': site };
          if (req.method === 'OPTIONS')
            responseHeaders['access-control-allow-headers'] = [
              ...new Set(
                (upstream.headers['access-control-allow-headers'] ?? '')
                  .split(',')
                  .map((x) => x.trim())
                  .filter(Boolean)
                  .concat(['accept-profile', 'content-profile'])
              ),
            ].join(',');
          res.writeHead(upstream.statusCode, responseHeaders);
          upstream.pipe(res);
        });
        forward.on('socket', remember);
        forward.on('error', (e) => {
          if (!closing && !offline && !res.destroyed) errors.push({ kind: 'owned-api-transport', code: e.code });
          if (!res.headersSent) res.writeHead(502);
          res.end();
        });
        res.on('close', () => {
          if (!res.writableEnded) forward.destroy();
        });
        forward.end(body);
      } catch (e) {
        if (!closing && !offline) errors.push({ kind: 'proxy-refusal', name: e.name });
        if (!res.headersSent) res.writeHead(500);
        res.end();
      }
    }
  );
  server.on('connection', remember);
  server.on('upgrade', (req, socket) => {
    events.push({ kind: 'websocket', path: req.url, denied: true });
    socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const proxy = http.createServer((req, res) => {
    events.push({ kind: 'plain-http', denied: true });
    res.writeHead(403);
    res.end();
  });
  proxy.on('connection', remember);
  proxy.on('connect', (req, socket, head) => {
    const denied = offline || !allowed.has(req.url);
    events.push({ kind: 'connect', authority: req.url, denied });
    if (denied) {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      return;
    }
    const upstream = net.connect(server.address().port, '127.0.0.1', () => {
      socket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      if (head.length) upstream.write(head);
      socket.pipe(upstream);
      upstream.pipe(socket);
    });
    remember(upstream);
    upstream.on('error', () => socket.destroy());
    socket.on('close', () => upstream.destroy());
  });
  proxy.on('upgrade', (req, socket) => {
    events.push({ kind: 'plain-websocket', denied: true });
    socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
  });
  await new Promise((resolve) => proxy.listen(0, '127.0.0.1', resolve));
  return {
    url: 'http://127.0.0.1:' + proxy.address().port,
    events,
    errors,
    faults,
    logoutEvents,
    tokenFor(selectedProfile) {
      return tokens.get(selectedProfile);
    },
    setPhase(nextProfile, nextPhase) {
      profile = nextProfile;
      phase = nextPhase;
    },
    switchDirectory(root) {
      assert.ok(roots.has(root));
      selected = root;
    },
    failPrecache(pathname) {
      siteFault = pathname;
    },
    apiFault(pathname, mode) {
      assert.equal(apiFault, null);
      assert.ok(['blocked-before-dispatch', 'committed-reply-dropped'].includes(mode));
      apiFault = { path: pathname, mode };
    },
    setOffline(value) {
      offline = value;
      if (value) for (const s of sockets) s.destroy();
    },
    async close() {
      closing = true;
      for (const s of sockets) s.destroy();
      await Promise.all([new Promise((r) => proxy.close(r)), new Promise((r) => server.close(r))]);
      for (const p of [keyPath, certPath, configPath]) {
        assert.equal(await realpath(p), p);
        await unlink(p);
      }
    },
  };
}
