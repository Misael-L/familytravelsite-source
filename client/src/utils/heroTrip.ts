/**
 * Which trip the dashboard features, in one place: the dashboard's hero and
 * startup, saved-list fallback and existing widgets all share its relevance order.
 */
interface DatedTrip {
  id?: number | string;
  family_uuid?: string;
  start_date?: string | null;
  end_date?: string | null;
}

/** 0 running, 1 coming up, 2 past or undated. */
function rank(trip: DatedTrip, today: string): number {
  if (trip.start_date && trip.end_date && trip.start_date <= today && trip.end_date >= today) return 0;
  if (trip.start_date && trip.start_date >= today) return 1;
  return 2;
}

/** Presentation IDs and query order must not change the choice between equal dates. */
function compareIdentity(a: DatedTrip, b: DatedTrip): number {
  const left = a.family_uuid ?? a.id,
    right = b.family_uuid ?? b.id;
  if (left === undefined || right === undefined) return 0;
  if (typeof left === 'number' && typeof right === 'number') return left - right;
  const l = String(left),
    r = String(right);
  return l < r ? -1 : l > r ? 1 : 0;
}

/** Running trips first, then the ones coming up, both soonest first; the rest latest first.
 * Equal dates use canonical Family UUIDs when present, otherwise the existing trip ID. */
export function sortTripsByRelevance<T extends DatedTrip>(trips: T[], today: string): T[] {
  return [...trips].sort((a, b) => {
    const ra = rank(a, today);
    const rb = rank(b, today);
    if (ra !== rb) return ra - rb;
    const ad = a.start_date || '';
    const bd = b.start_date || '';
    const dateOrder = ra <= 1 ? ad.localeCompare(bd) : bd.localeCompare(ad);
    return dateOrder || compareIdentity(a, b);
  });
}

/**
 * The trip the hero features on its own merit: the first running one in that
 * order, else the first coming up; null when every trip is past or undated.
 */
export function heroTrip<T extends DatedTrip>(sorted: T[], today: string): T | null {
  return sorted.find((t) => rank(t, today) === 0) || sorted.find((t) => rank(t, today) === 1) || null;
}

/** Startup may fall back to the most recently started or an undated trip, even
 * when there is no running/upcoming hero. This never supplies access authority. */
export function pickActiveTrip<T extends DatedTrip & { is_archived?: number | boolean | null }>(
  trips: T[],
  today: string
): T | null {
  return (
    sortTripsByRelevance(
      trips.filter((t) => !t.is_archived),
      today
    )[0] ?? null
  );
}
