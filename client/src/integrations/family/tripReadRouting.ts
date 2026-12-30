/** Reserved global Trip reads are not Trip identity selectors. Keep matching exact. */
const globalReads = new Set(['/trips/active', '/trips/search', '/trips/recovery', '/trips/cover-images/search']);
export const isGlobalTripReadPath = (path: string) => globalReads.has(path);
