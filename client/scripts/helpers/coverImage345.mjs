/** External cover images never enter the first-party reply adapter. */
import assert from 'node:assert/strict';
export async function externalCoverImage345(route, { environment, site, image }) {
  assert(['managed-primary', 'owned-local-synthetic'].includes(environment));
  const request = route.request(),
    url = new URL(request.url());
  assert.equal(url.origin, 'https://images.unsplash.com');
  assert(!url.username && !url.password);
  assert.equal(request.method(), 'GET');
  const headers = Object.fromEntries(Object.entries(request.headers()).map(([k, v]) => [k.toLowerCase(), v]));
  assert(
    !headers.authorization && !headers.cookie && !headers['cf-access-client-id'] && !headers['cf-access-client-secret']
  );
  const referrer = headers.referer;
  assert(!referrer || referrer === new URL(site).origin + '/');
  const observed = { authorization: false, cookie: false, referrer_scope: referrer ? 'site-origin' : 'none' };
  if (environment === 'managed-primary') await route.continue();
  else {
    const bytes = Buffer.from(image, 'base64');
    assert.equal(bytes.length, 69);
    await route.fulfill({ status: 200, contentType: 'image/png', body: bytes });
  }
  return observed;
}
