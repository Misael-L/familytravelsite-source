const paths = new Set([
  '/rest/v1/rpc/get_my_effective_preferences',
  '/rest/v1/rpc/get_my_effective_features',
  '/rest/v1/rpc/get_my_effective_map_settings',
  '/rest/v1/rpc/get_my_profile_display_preferences',
]);

// Evidence classification only: never authorizes a request or alters an API response.
export function expectedLogoutRead(entry, events) {
  return (
    entry.status === 403 &&
    entry.method === 'POST' &&
    paths.has(entry.path) &&
    typeof entry.sessionHash === 'string' &&
    /^[a-f0-9]{64}$/.test(entry.sessionHash) &&
    Number.isSafeInteger(entry.endSequence) &&
    entry.endSequence > 0 &&
    events.some(
      (event) =>
        event.profile === entry.profile &&
        event.scope === 'global' &&
        event.status === 204 &&
        event.sessionHashes.includes(entry.sessionHash) &&
        Number.isSafeInteger(event.startSequence) &&
        event.startSequence > 0 &&
        event.startSequence <= entry.endSequence
    )
  );
}
