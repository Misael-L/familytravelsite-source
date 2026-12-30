import { Route, Routes } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import fixture from '../../../../supabase/functions/public-trip/test-fixtures/credited.json';
import { act, cleanup, fireEvent, render, screen, waitFor } from '../../../tests/helpers/render';
import SharedTripPage from '../../pages/SharedTripPage';
import { _resetNetworkMode } from '../../sync/networkMode';
import { FamilyPublicTripPage, publicMinorAmount } from './FamilyPublicTripPage';
import { activateFamilyFrontend } from './runtime';
const remote = vi.hoisted(() => ({ source: 'http://127.0.0.1:58071', legacy: vi.fn() }));
vi.mock('@family/backend/supabase/env', () => ({ getSupabaseUrl: () => remote.source }));
vi.mock('./legacy/data/supabase/env', () => ({ getSupabaseUrl: () => remote.source }));
vi.mock('../../pages/sharedTrip/useSharedTrip', () => ({
  useSharedTrip: () => {
    remote.legacy();
    throw Error('No legacy reader permitted');
  },
}));
vi.mock('../../pages/sharedTrip/SharedMap', () => ({
  SharedMap: ({ places }: { places: { name: string }[] }) => (
    <div aria-label="Shared map">{places.map((p) => p.name).join(',')}</div>
  ),
}));
const token = 'pr1_' + 'A'.repeat(43);
let data: typeof fixture;
let http: ReturnType<typeof vi.fn>;
const response = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-family-public-response': 'trip' },
  });
const mount = (path = '/shared/' + token, own = false) =>
  render(
    <Routes>
      <Route path="/shared/:token" element={own ? <FamilyPublicTripPage /> : <SharedTripPage />} />
    </Routes>,
    { initialEntries: [path] }
  );
beforeEach(() => {
  activateFamilyFrontend();
  _resetNetworkMode();
  Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
  data = structuredClone(fixture);
  remote.source = 'http://127.0.0.1:58071';
  remote.legacy.mockReset();
  vi.stubEnv('VITE_FAMILY_PUBLIC_TRIP_READ_QUALIFICATION', 'local-credited-v2');
  http = vi.fn(async () => response(data));
  vi.stubGlobal('fetch', http);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  _resetNetworkMode();
});
it('ordinary guest route uses only the strict projection and linked photographer credit', async () => {
  mount();
  await screen.findByRole('heading', { name: 'Synthetic public Trip' });
  expect(screen.getByRole('link', { name: 'Synthetic Créatrice 東京' })).toHaveAttribute(
    'href',
    'https://unsplash.com/@synthetic_creator?utm_source=familytravelsite&utm_medium=referral'
  );
  expect(screen.getByRole('img', { name: 'Synthetic public Trip' })).toHaveAttribute('referrerpolicy', 'no-referrer');
  expect(screen.getByText('12.34 USD')).toBeInTheDocument();
  expect(screen.getAllByText('Day 1').length).toBeGreaterThan(0);
  expect(http).toHaveBeenCalledOnce();
  const [url, opts] = http.mock.calls[0] as unknown as [string, RequestInit];
  expect(url).toBe(remote.source + '/functions/v1/public-trip');
  expect(opts.credentials).toBe('omit');
  expect(opts.redirect).toBe('error');
  expect(opts.referrerPolicy).toBe('no-referrer');
  expect(opts.cache).toBe('no-store');
  expect(new Headers(opts.headers).has('authorization')).toBe(false);
  expect(JSON.parse(opts.body as string)).toEqual({ action: 'read', token });
  expect(remote.legacy).not.toHaveBeenCalled();
});
it('expired and disabled links show the guest error and retry only the exact public reader', async () => {
  http.mockResolvedValueOnce(response({}, 404));
  mount();
  await screen.findByText('This public link has expired or was disabled.');
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  await screen.findByRole('heading', { name: 'Synthetic public Trip' });
  expect(http).toHaveBeenCalledTimes(2);
  expect(remote.legacy).not.toHaveBeenCalled();
});
it.each(['private', 'uncredited', 'hidden'])(
  'a %s projection fails closed without rendering unsafe content or calling legacy',
  async (kind) => {
    if (kind === 'private') (data.trip as unknown as Record<string, unknown>).family_id = 'private-family';
    if (kind === 'uncredited') data.format = 'family.public-trip.v1';
    if (kind === 'hidden') data.permissions.share_hide_images = true;
    mount();
    await screen.findByText('The shared trip is unavailable. Please try again.');
    expect(screen.queryByRole('heading', { name: 'Synthetic public Trip' })).not.toBeInTheDocument();
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
    expect(remote.legacy).not.toHaveBeenCalled();
  }
);
it.each(['hosted', 'closed'])('a %s public cohort makes no request and never falls back', async (kind) => {
  if (kind === 'hosted') remote.source = 'https://other.invalid';
  else vi.stubEnv('VITE_FAMILY_PUBLIC_TRIP_READ_QUALIFICATION', '');
  mount();
  await screen.findByText('The shared trip is unavailable. Please try again.');
  expect(http).not.toHaveBeenCalled();
  expect(remote.legacy).not.toHaveBeenCalled();
});
it('a selected Family page refuses legacy token syntax before any request', async () => {
  mount('/shared/old-token');
  await screen.findByText('The shared trip is unavailable. Please try again.');
  expect(http).not.toHaveBeenCalled();
  expect(remote.legacy).not.toHaveBeenCalled();
});
it('unmount retires the pending reader and ignores its late response', async () => {
  let finish!: (r: Response) => void;
  http.mockImplementation(
    () =>
      new Promise<Response>((r) => {
        finish = r;
      })
  );
  const r = mount();
  await waitFor(() => expect(http).toHaveBeenCalledOnce());
  const opts = http.mock.calls[0][1] as RequestInit;
  r.unmount();
  expect(opts.signal?.aborted).toBe(true);
  await act(async () => finish(response(data)));
  expect(screen.queryByRole('heading', { name: 'Synthetic public Trip' })).not.toBeInTheDocument();
});
it('public costs retain exact decimal minor units beyond safe integer range', () => {
  expect(publicMinorAmount({ total_minor: '9223372036854775807', currency_minor_unit: 2, currency_code: 'USD' })).toBe(
    '92233720368547758.07 USD'
  );
  expect(publicMinorAmount({ total_minor: '-1', currency_minor_unit: 4, currency_code: 'CLF' })).toBe('-0.0001 CLF');
});

it('an invitation token opened on the public route is refused before any public or authenticated request', async () => {
  mount('/shared/ti1_' + 'A'.repeat(43));
  await screen.findByText('The shared trip is unavailable. Please try again.');
  expect(http).not.toHaveBeenCalled();
  expect(remote.legacy).not.toHaveBeenCalled();
});
