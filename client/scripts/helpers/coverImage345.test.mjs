import assert from 'node:assert/strict';
import test from 'node:test';
import { externalCoverImage345 } from './coverImage345.mjs';
const image = Buffer.alloc(69).toString('base64'),
  site = 'https://preview.example.test';
function route(delta = {}) {
  const events = [];
  return {
    events,
    request: () => ({
      url: () => delta.url ?? 'https://images.unsplash.com/owned-image?w=200',
      method: () => delta.method ?? 'GET',
      headers: () => delta.headers ?? {},
    }),
    continue: async () => events.push('continued'),
    fulfill: async (value) => events.push(value),
  };
}
test('owned cover image fixture stays outside the first-party adapter', async () => {
  const r = route();
  const result = await externalCoverImage345(r, { environment: 'owned-local-synthetic', site, image });
  assert.equal(r.events[0].body.length, 69);
  assert.equal(r.events[0].status, 200);
  assert.deepEqual(result, { authorization: false, cookie: false, referrer_scope: 'none' });
});
test('managed external image uses its unchanged original browser request', async () => {
  const r = route({ headers: { referer: site + '/' } });
  await externalCoverImage345(r, { environment: 'managed-primary', site, image: 'unused' });
  assert.deepEqual(r.events, ['continued']);
});
test('credentials and private referrer paths refuse before external delivery', async () => {
  for (const headers of [
    { authorization: 'withheld' },
    { cookie: 'withheld' },
    { 'CF-Access-Client-Secret': 'withheld' },
    { referer: site + '/private-trip' },
  ]) {
    const r = route({ headers });
    await assert.rejects(externalCoverImage345(r, { environment: 'managed-primary', site }));
    assert.deepEqual(r.events, []);
  }
});
test('alternate external origins, credentials, methods and environment refuse', async () => {
  for (const delta of [
    { url: 'http://images.unsplash.com/image' },
    { url: 'https://images.unsplash.com.foreign.test/image' },
    { url: 'https://user@images.unsplash.com/image' },
    { method: 'POST' },
  ]) {
    const r = route(delta);
    await assert.rejects(externalCoverImage345(r, { environment: 'owned-local-synthetic', site, image }));
    assert.deepEqual(r.events, []);
  }
  const r = route();
  await assert.rejects(externalCoverImage345(r, { environment: 'unobserved', site, image }));
  assert.deepEqual(r.events, []);
});
