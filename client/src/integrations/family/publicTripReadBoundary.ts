import { tripGovernanceSourceEnabled } from './completeTripGovernanceProfile';
const endpoint = '/functions/v1/public-trip';
const token = /^pr1_[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/;
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
/** The guest reader is an anonymous capability read, including its media POST.
 * Admit only its bounded, credential-free wire contract through the private
 * transport fence. Never turn this into generic Edge Function admission. */
export function allowsPublicTripRead(input: RequestInfo | URL, init: RequestInit | undefined, url: URL): boolean {
  if (
    input instanceof Request ||
    !tripGovernanceSourceEnabled(url.origin) ||
    url.pathname !== endpoint ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    init?.method !== 'POST' ||
    init.mode !== 'cors' ||
    init.credentials !== 'omit' ||
    init.cache !== 'no-store' ||
    init.redirect !== 'error' ||
    init.referrerPolicy !== 'no-referrer' ||
    init.referrer !== undefined ||
    typeof init.body !== 'string' ||
    init.body.length > 1024
  )
    return false;
  try {
    const headers = new Headers(init.headers);
    if ([...headers.keys()].join(',') !== 'content-type' || headers.get('content-type') !== 'application/json')
      return false;
    const p: unknown = JSON.parse(init.body);
    if (!p || typeof p !== 'object' || Array.isArray(p) || JSON.stringify(p) !== init.body) return false;
    const body = p as Record<string, unknown>;
    if (typeof body.token !== 'string' || !token.test(body.token)) return false;
    const keys = Object.keys(body).sort().join(',');
    if (body.action === 'read') return keys === 'action,token';
    return (
      body.action === 'media' &&
      keys === 'action,id,kind,token' &&
      (body.kind === 'cover' || body.kind === 'location') &&
      typeof body.id === 'string' &&
      uuid.test(body.id)
    );
  } catch {
    return false;
  }
}
