import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { parsePublicTrip } from '../../../../supabase/functions/public-trip/projection';
import fixture from '../../../../supabase/functions/public-trip/test-fixtures/credited.json';
import { PublicTripExternalCover } from './PublicTripExternalCover';
import { createPublicTripReader } from './publicTripReader';
const state = vi.hoisted(() => ({ source: 'http://127.0.0.1:58071', native: false, offline: false }));
vi.mock('@family/backend/supabase/env', () => ({ getSupabaseUrl: () => state.source }));
vi.mock('../../native/platform', () => ({ isNativeApp: () => state.native }));
vi.mock('../../sync/networkMode', () => ({ isEffectivelyOffline: () => state.offline }));
beforeEach(() => vi.stubEnv('VITE_FAMILY_PUBLIC_TRIP_READ_QUALIFICATION', 'local-credited-v2'));
afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
});
it('renders the unchanged provider rendition and visible linked photographer/Unsplash credit', () => {
  render(<PublicTripExternalCover document={parsePublicTrip(fixture)} />);
  expect(screen.getByRole('img')).toHaveAttribute('src', fixture.trip.cover_external.image_url);
  expect(screen.getByRole('img')).toHaveAttribute('referrerpolicy', 'no-referrer');
  expect(screen.getByRole('link', { name: 'Synthetic Créatrice 東京' })).toHaveAttribute(
    'href',
    'https://unsplash.com/@synthetic_creator?utm_source=familytravelsite&utm_medium=referral'
  );
  expect(screen.getByRole('link', { name: 'Unsplash' })).toHaveAttribute(
    'href',
    'https://unsplash.com/photos/SyntheticPhoto1?utm_source=familytravelsite&utm_medium=referral'
  );
  for (const a of screen.getAllByRole('link')) expect(a).toHaveAttribute('rel', 'noopener noreferrer');
});
it('hidden or unverified covers produce neither an image nor a credit link', () => {
  const d = {
    ...fixture,
    trip: { ...fixture.trip, cover_external: null },
    permissions: { ...fixture.permissions, share_hide_images: true },
    sections: { ...fixture.sections, locations: fixture.sections.locations.map((row) => ({ ...row, media: null })) },
  };
  render(<PublicTripExternalCover document={parsePublicTrip(d)} />);
  expect(screen.queryByRole('img')).toBeNull();
  expect(screen.queryByRole('link')).toBeNull();
});
it('renders provider text through React text escaping', () => {
  const d = structuredClone(fixture);
  d.trip.cover_external.author_name = '<img src=x onerror=alert(1)>';
  const result = render(<PublicTripExternalCover document={parsePublicTrip(d)} />);
  expect(screen.getByRole('link', { name: d.trip.cover_external.author_name })).toBeVisible();
  expect(result.container.querySelectorAll('img')).toHaveLength(1);
});
it('ordinary guest read sends no credentials and preserves the v2 document', async () => {
  const transport = vi.fn<typeof fetch>(
    async () =>
      new Response(JSON.stringify(fixture), {
        headers: {
          'cache-control': 'private, no-store',
          'content-type': 'application/json',
          'x-family-public-response': 'trip',
        },
      })
  );
  expect(await createPublicTripReader('pr1_' + 'A'.repeat(43), () => true, transport).read()).toEqual(fixture);
  expect(transport.mock.calls[0][1]).toMatchObject({
    credentials: 'omit',
    redirect: 'error',
    referrerPolicy: 'no-referrer',
    headers: { 'Content-Type': 'application/json' },
  });
});
it.each(['local-public-v1', 'local-credited-v2'])(
  'refuses response-version mismatch for %s without a fallback',
  async (profile) => {
    vi.stubEnv('VITE_FAMILY_PUBLIC_TRIP_READ_QUALIFICATION', profile);
    const d = structuredClone(fixture);
    if (profile === 'local-credited-v2') {
      d.format = 'family.public-trip.v1';
      delete (d.trip as any).cover_external;
    }
    const transport = vi.fn<typeof fetch>(
      async () =>
        new Response(JSON.stringify(d), {
          headers: {
            'cache-control': 'private, no-store',
            'content-type': 'application/json',
            'x-family-public-response': 'trip',
          },
        })
    );
    await expect(createPublicTripReader('pr1_' + 'A'.repeat(43), () => true, transport).read()).rejects.toThrow();
    expect(transport).toHaveBeenCalledOnce();
  }
);
