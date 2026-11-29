/** Choose the initial-password page before the Auth SDK consumes its callback.
 * The fragment only selects a page; GoTrue still validates the session.
 */
export function routeFamilyInvitationCallback(): void {
  const callback = new URLSearchParams(window.location.hash.slice(1));
  if (callback.getAll('type').length !== 1 || callback.get('type') !== 'invite') return;
  if (window.location.pathname === '/reset-password') return;
  window.history.replaceState(window.history.state, '', '/reset-password' + window.location.hash);
}
