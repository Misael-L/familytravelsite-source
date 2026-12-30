import sharp from 'sharp';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { PublicMedia } from '../../../../supabase/functions/public-trip/projection';
import document from '../../../../supabase/functions/public-trip/test-fixtures/projection.json';
import { createPublicTripReader } from './publicTripReader';
const state = vi.hoisted(() => ({ source: 'http://127.0.0.1:58071', native: false, offline: false }));
vi.mock('@family/backend/supabase/env', () => ({ getSupabaseUrl: () => state.source }));
vi.mock('../../native/platform', () => ({ isNativeApp: () => state.native }));
vi.mock('../../sync/networkMode', () => ({ isEffectivelyOffline: () => state.offline }));
const token = 'pr1_' + 'A'.repeat(43);
const trip = () =>
  new Response(JSON.stringify(document), {
    headers: {
      'content-type': 'application/json',
      'cache-control': 'private, no-store',
      'x-family-public-response': 'trip',
    },
  });
beforeEach(() => {
  Object.assign(state, { source: 'http://127.0.0.1:58071', native: false, offline: false });
  vi.stubEnv('VITE_FAMILY_PUBLIC_TRIP_READ_QUALIFICATION', 'local-public-v1');
});
afterEach(() => {
  vi.unstubAllEnvs();
});
it('reads the public document without user credentials or cache admission', async () => {
  const transport = vi.fn<typeof fetch>(async () => trip());
  expect((await createPublicTripReader(token, () => true, transport).read()).trip.id).toBe(document.trip.id);
  const [url, init] = transport.mock.calls[0];
  expect(url).toBe(state.source + '/functions/v1/public-trip');
  expect(init).toMatchObject({
    method: 'POST',
    cache: 'no-store',
    credentials: 'omit',
    redirect: 'error',
    referrerPolicy: 'no-referrer',
  });
  expect(init?.headers).toEqual({ 'Content-Type': 'application/json' });
  expect(JSON.parse(init?.body as string)).toEqual({ action: 'read', token });
});
it.each(['native', 'offline', 'source', 'profile', 'current', 'digest', 'invite'])(
  'refuses %s before network activity',
  (kind) => {
    const transport = vi.fn();
    let current = true;
    let secret = token;
    if (kind === 'native') state.native = true;
    if (kind === 'offline') state.offline = true;
    if (kind === 'source') state.source = 'https://project.invalid';
    if (kind === 'profile') vi.stubEnv('VITE_FAMILY_PUBLIC_TRIP_READ_QUALIFICATION', '');
    if (kind === 'current') current = false;
    if (kind === 'digest') secret = 'a'.repeat(64);
    if (kind === 'invite') secret = 'ti1_' + token.slice(4);
    expect(() => createPublicTripReader(secret, () => current, transport)).toThrow();
    expect(transport).not.toHaveBeenCalled();
  }
);
it.each([404, 409, 429, 503])('represents HTTP %s without a predecessor request', async (code) => {
  const transport = vi.fn<typeof fetch>(async () => new Response('{}', { status: code }));
  await expect(createPublicTripReader(token, () => true, transport).read()).rejects.toMatchObject({
    kind: code === 404 ? 'expired' : code === 409 ? 'changed' : 'unavailable',
  });
  expect(transport).toHaveBeenCalledTimes(1);
});
it.each(['html', 'private-field', 'cached', 'wrong-kind', 'oversize'])('withholds %s response bytes', async (kind) => {
  const transport = vi.fn<typeof fetch>(async () => {
    const r = trip();
    if (kind === 'cached') r.headers.set('cache-control', 'public, max-age=60');
    if (kind === 'wrong-kind') r.headers.set('x-family-public-response', 'private');
    if (kind === 'html') r.headers.set('content-type', 'text/html');
    if (kind === 'private-field')
      return new Response(JSON.stringify({ ...document, private_bundle: {} }), { headers: r.headers });
    if (kind === 'oversize') return new Response('x'.repeat(4194305), { headers: r.headers });
    return r;
  });
  await expect(createPublicTripReader(token, () => true, transport).read()).rejects.toThrow();
});
it('retires in-flight bytes and never reuses a retired reader', async () => {
  let deliver!: (r: Response) => void;
  const transport = vi.fn<typeof fetch>(
    () =>
      new Promise<Response>((resolve) => {
        deliver = resolve;
      })
  );
  const reader = createPublicTripReader(token, () => true, transport);
  const pending = reader.read();
  reader.retire();
  deliver(trip());
  await expect(pending).rejects.toThrow();
  expect(transport.mock.calls[0][1]?.signal?.aborted).toBe(true);
  await expect(reader.read()).rejects.toThrow();
  expect(transport).toHaveBeenCalledTimes(1);
});
it('withholds bytes if the screen or source changes during fetch', async () => {
  let current = true;
  const transport = vi.fn<typeof fetch>(async () => {
    current = false;
    return trip();
  });
  await expect(createPublicTripReader(token, () => current, transport).read()).rejects.toThrow();
  current = true;
  const swapped = vi.fn<typeof fetch>(async () => {
    state.source = 'https://changed.invalid';
    return trip();
  });
  await expect(createPublicTripReader(token, () => current, swapped).read()).rejects.toThrow();
});
it('returns a metadata-free image Blob without retaining an object URL', async () => {
  const bytes = await sharp({ create: { width: 3, height: 2, channels: 3, background: '#418276' } })
    .webp()
    .withExifMerge({ IFD0: { Artist: 'PRIVATE_ARTIST_SENTINEL' } })
    .toBuffer();
  const transport = vi.fn<typeof fetch>(
    async () =>
      new Response(new Uint8Array(bytes), {
        headers: {
          'content-type': 'image/webp',
          'cache-control': 'private, no-store',
          'x-family-public-response': 'image',
        },
      })
  );
  const image = await createPublicTripReader(token, () => true, transport).image(
    document.trip.cover_media as PublicMedia
  );
  expect(image.type).toBe('image/webp');
  expect(image.size).toBeLessThan(bytes.length);
  expect(JSON.parse(transport.mock.calls[0][1]?.body as string)).toEqual({
    action: 'media',
    token,
    ...document.trip.cover_media,
  });
});
it('refuses extended media descriptors before fetch', async () => {
  const transport = vi.fn();
  const reader = createPublicTripReader(token, () => true, transport);
  await expect(
    reader.image({ ...document.trip.cover_media, storage_path: 'private/path' } as unknown as PublicMedia)
  ).rejects.toThrow();
  expect(transport).not.toHaveBeenCalled();
});

it.each(['status', 'headers', 'current', 'source'])('cancels an unread response refused by %s', async (kind) => {
  let cancelled = false,
    current = true;
  const transport = vi.fn<typeof fetch>(async () => {
    if (kind === 'current') current = false;
    if (kind === 'source') state.source = 'https://changed.invalid';
    return new Response(
      new ReadableStream({
        start(c) {
          c.enqueue(new Uint8Array([1]));
        },
        cancel() {
          cancelled = true;
        },
      }),
      {
        status: kind === 'status' ? 404 : 200,
        headers: {
          'content-type': kind === 'headers' ? 'text/html' : 'application/json',
          'cache-control': 'no-store',
          'x-family-public-response': 'trip',
        },
      }
    );
  });
  await expect(createPublicTripReader(token, () => current, transport).read()).rejects.toThrow();
  expect(cancelled).toBe(true);
});
it.each(['read', 'image'] as const)('retirement cancels the pending %s body and publishes no value', async (kind) => {
  let cancelled = false,
    entered!: () => void;
  const pulling = new Promise<void>((resolve) => {
    entered = resolve;
  });
  const transport = vi.fn<typeof fetch>(
    async () =>
      new Response(
        new ReadableStream({
          start(c) {
            c.enqueue(new TextEncoder().encode(kind === 'read' ? '{' : 'R'));
          },
          pull() {
            entered();
          },
          cancel() {
            cancelled = true;
          },
        }),
        {
          headers: {
            'content-type': kind === 'read' ? 'application/json' : 'image/webp',
            'cache-control': 'no-store',
            'x-family-public-response': kind === 'read' ? 'trip' : 'image',
          },
        }
      )
  );
  const reader = createPublicTripReader(token, () => true, transport);
  const pending = kind === 'read' ? reader.read() : reader.image(document.trip.cover_media as PublicMedia);
  await pulling;
  reader.retire();
  await expect(pending).rejects.toThrow();
  expect(cancelled).toBe(true);
  expect(transport.mock.calls[0][1]?.signal?.aborted).toBe(true);
});
