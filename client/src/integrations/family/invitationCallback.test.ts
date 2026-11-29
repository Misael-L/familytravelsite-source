import { afterEach, describe, expect, it } from 'vitest';
import { routeFamilyInvitationCallback } from './invitationCallback';

afterEach(() => window.history.replaceState(null, '', '/'));

describe('Family initial-password callback navigation', () => {
  it.each(['/', '/dashboard', '/trips/proposed'])('routes an invitation from %s before SDK consumption', (path) => {
    const fragment = '#access_token=synthetic-access&refresh_token=synthetic-refresh&type=invite';
    window.history.replaceState({ remembered: true }, '', path + '?next=https://other.invalid' + fragment);
    routeFamilyInvitationCallback();
    expect(window.location.pathname).toBe('/reset-password');
    expect(window.location.search).toBe('');
    expect(window.location.hash).toBe(fragment);
    expect(window.history.state).toEqual({ remembered: true });
  });
  it('leaves an explicitly selected reset page unchanged', () => {
    window.history.replaceState(null, '', '/reset-password?display=kept#type=invite&access_token=synthetic');
    routeFamilyInvitationCallback();
    expect(window.location.pathname + window.location.search + window.location.hash).toBe(
      '/reset-password?display=kept#type=invite&access_token=synthetic'
    );
  });
  it('routes an incomplete invitation to the existing invalid-session screen', () => {
    window.history.replaceState(null, '', '/#type=invite');
    routeFamilyInvitationCallback();
    expect(window.location.pathname).toBe('/reset-password');
  });
  it.each([
    '/dashboard',
    '/dashboard?type=invite',
    '/dashboard#type=recovery&access_token=synthetic',
    '/dashboard#type=signup&access_token=synthetic',
    '/dashboard#type=invite&type=recovery',
    '/dashboard#type=invite&type=invite',
    '/dashboard#other=type%3Dinvite',
    '/dashboard#type=invitation',
    '/dashboard#error=access_denied',
  ])('does not reinterpret unrelated or ambiguous callback %s', (path) => {
    window.history.replaceState(null, '', path);
    routeFamilyInvitationCallback();
    expect(window.location.pathname + window.location.search + window.location.hash).toBe(path);
  });
});
