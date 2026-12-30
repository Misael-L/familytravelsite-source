import { getSupabaseUrl } from '@family/backend/supabase/env';
import { boundedBytes, cancelBody } from '../../../../supabase/functions/public-trip/bytes.ts';
import {
  parsePublicTrip,
  PUBLIC_IMAGE_MAX,
  PUBLIC_JSON_MAX,
  type PublicMedia,
  type PublicTripDocument,
} from '../../../../supabase/functions/public-trip/projection.ts';
import { sanitizePublicWebp } from '../../../../supabase/functions/public-trip/webp.ts';
import policy from '../../../corePrimaryProfiles.json';
import { isNativeApp } from '../../native/platform';
import { isEffectivelyOffline } from '../../sync/networkMode';
import { tripGovernanceHostedProfileSelected, tripGovernanceSourceEnabled } from './completeTripGovernanceProfile';
export class PublicTripReadError extends Error {
  constructor(readonly kind: 'expired' | 'changed' | 'unavailable') {
    super('The shared Trip is unavailable.');
  }
}
/** Guest-only, memory-only reader. No Supabase user SDK, private cache, mutation,
 * refresh token, cookie credentials or predecessor fallback participates. */
export function createPublicTripReader(token: string, current: () => boolean, transport: typeof fetch = fetch) {
  const source = getSupabaseUrl(),
    controller = new AbortController(),
    hosted = tripGovernanceHostedProfileSelected(),
    profile = hosted ? import.meta.env[policy.field] : import.meta.env.VITE_FAMILY_PUBLIC_TRIP_READ_QUALIFICATION;
  let retired = false;
  function check() {
    if (
      retired ||
      !current() ||
      isNativeApp() ||
      isEffectivelyOffline() ||
      getSupabaseUrl() !== source ||
      (hosted
        ? !tripGovernanceSourceEnabled(source) || import.meta.env[policy.field] !== profile
        : tripGovernanceHostedProfileSelected() ||
          source !== 'http://127.0.0.1:58071' ||
          !['local-public-v1', 'local-credited-v2'].includes(profile) ||
          import.meta.env.VITE_FAMILY_PUBLIC_TRIP_READ_QUALIFICATION !== profile) ||
      !/^pr1_[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/.test(token)
    )
      throw new PublicTripReadError('unavailable');
  }
  async function response(body: Record<string, unknown>, kind: 'trip' | 'image') {
    check();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(20000)]);
    const r = await transport(source + '/functions/v1/public-trip', {
      method: 'POST',
      mode: 'cors',
      credentials: 'omit',
      cache: 'no-store',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...body, token }),
      signal,
    });
    try {
      check();
      if (r.status === 404) throw new PublicTripReadError('expired');
      if (r.status === 409) throw new PublicTripReadError('changed');
      if (
        !r.ok ||
        r.headers.get('x-family-public-response') !== kind ||
        !r.headers.get('cache-control')?.includes('no-store') ||
        r.headers.get('content-type')?.split(';')[0] !== (kind === 'trip' ? 'application/json' : 'image/webp')
      )
        throw new PublicTripReadError('unavailable');
      return { r, signal };
    } catch (error) {
      cancelBody(r.body);
      throw error;
    }
  }
  check();
  return {
    async read(): Promise<PublicTripDocument> {
      const { r, signal } = await response({ action: 'read' }, 'trip');
      const bytes = await boundedBytes(r.body, PUBLIC_JSON_MAX, signal);
      check();
      const document = parsePublicTrip(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)));
      check();
      if (
        document.format !==
        (hosted || profile === 'local-credited-v2' ? 'family.public-trip.v2' : 'family.public-trip.v1')
      )
        throw new PublicTripReadError('unavailable');
      return document;
    },
    async image(media: PublicMedia): Promise<Blob> {
      check();
      if (
        !media ||
        !['cover', 'location'].includes(media.kind) ||
        !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(media.id) ||
        Object.keys(media).sort().join(',') !== 'id,kind'
      )
        throw new PublicTripReadError('unavailable');
      const { r, signal } = await response({ action: 'media', kind: media.kind, id: media.id }, 'image');
      const bytes = await boundedBytes(r.body, PUBLIC_IMAGE_MAX, signal);
      check();
      const safe = sanitizePublicWebp(bytes);
      check();
      return new Blob([new Uint8Array(safe).buffer], { type: 'image/webp' });
    },
    retire() {
      retired = true;
      controller.abort();
    },
  };
}
