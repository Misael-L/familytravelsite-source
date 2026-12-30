import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import { tripsApi } from '../../api/client';
import { onPrivateSessionEnd } from '../../db/privateSessionEvents';
import { captureFamilyActor, onFamilyActorChange } from '../../integrations/family/actorContext';
import { isEffectivelyOffline, onNetworkModeChange } from '../../sync/networkMode';
import { captureReadSession } from '../../sync/readSession';
import type { DashboardTrip } from './dashboardModel';

/** Lower-cased, accents folded, so "cafe" finds "Café". */
const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/**
 * Whether a trip's own words match (#2190): its title, its description, and its
 * dates both as written (2024-05) and as read (May 2024, in the viewer's language).
 */
export function tripMatchesText(trip: DashboardTrip, query: string, locale?: string): boolean {
  const q = fold(query.trim());
  if (!q) return true;
  const dates = [trip.start_date, trip.end_date].filter((d): d is string => !!d);
  const spoken = dates.map((d) => {
    const parsed = new Date(`${d}T00:00:00`);
    return Number.isNaN(parsed.getTime()) ? '' : parsed.toLocaleDateString(locale, { month: 'long', year: 'numeric' });
  });
  const haystack = [trip.title, trip.description ?? '', ...dates, ...spoken].map(fold).join(' \n ');
  return q.split(/\s+/).every((word) => haystack.includes(word));
}

const DEBOUNCE_MS = 250;

/**
 * The dashboard's trip search (#2190). Searches every trip, archived ones too,
 * by its own words on the device and by its places on the server; offline the
 * place half simply stays out. Returns the matching trips and, per trip, the
 * places that made it match.
 */
export function useTripSearch(
  trips: DashboardTrip[],
  archivedTrips: DashboardTrip[],
  locale?: string,
  refreshTrips?: () => Promise<void>
) {
  const [query, setQuery] = useState('');
  const [generation, setGeneration] = useState(0);
  const [response, setResponse] = useState<{
    query: string;
    trips: DashboardTrip[];
    archived: DashboardTrip[];
    generation: number;
    current: () => boolean;
    hits: Map<number, string[]>;
  } | null>(null);
  type Status = 'ready' | 'unavailable' | 'refreshing';
  const [settled, setSettled] = useState<{
    query: string;
    trips: DashboardTrip[];
    archived: DashboardTrip[];
    generation: number;
    value: Status;
  } | null>(null);
  const refreshed = useRef('');
  const refresh = useEffectEvent(async () => {
    await refreshTrips?.();
  });
  const canRefresh = Boolean(refreshTrips);
  const active = query.trim().length > 0;
  useEffect(() => {
    const expire = () => {
      setResponse(null);
      setGeneration((n) => n + 1);
    };
    const off = [onPrivateSessionEnd(expire), onFamilyActorChange(expire), onNetworkModeChange(expire)];
    return () => {
      off.forEach((fn) => fn());
    };
  }, []);

  useEffect(() => {
    const q = query.trim(),
      length = [...q].length;
    if (length < 2 || length > 200 || isEffectivelyOffline()) return;
    const controller = new AbortController(),
      read = captureReadSession(),
      actor = captureFamilyActor();
    const current = () => !controller.signal.aborted && read.current() && actor.current() && !isEffectivelyOffline();
    const mark = (value: Status) => setSettled({ query, trips, archived: archivedTrips, generation, value });
    const timer = setTimeout(() => {
      tripsApi
        .search(q, controller.signal)
        .then(async ({ matches }) => {
          if (!current()) return;
          const ids = new Set([...trips, ...archivedTrips].map((t) => t.id));
          if (matches.some((m) => !ids.has(m.trip_id))) {
            // A Trip may have been created since the list read. Refresh once for
            // this query/private generation; never claim a partial result is complete.
            const key = JSON.stringify([q, generation]);
            if (canRefresh && refreshed.current !== key) {
              refreshed.current = key;
              mark('refreshing');
              await refresh();
            }
            if (current()) mark('unavailable');
            return;
          }
          setResponse({
            query,
            trips,
            archived: archivedTrips,
            generation,
            current,
            hits: new Map(matches.map((m) => [m.trip_id, m.places])),
          });
          mark('ready');
        })
        .catch(() => {
          if (current()) {
            setResponse(null);
            mark('unavailable');
          }
        });
    }, DEBOUNCE_MS);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [query, trips, archivedTrips, generation, canRefresh]);

  // Validate during render as well as completion: old matches cannot flash for
  // a new query/list or remain visible during private-session teardown.
  const placeHits = useMemo(
    () =>
      response &&
      response.query === query &&
      response.trips === trips &&
      response.archived === archivedTrips &&
      response.generation === generation &&
      response.current()
        ? response.hits
        : new Map<number, string[]>(),
    [response, query, trips, archivedTrips, generation]
  );
  const results = useMemo(() => {
    if (!active) return [];
    const seen = new Set<number>();
    return [...trips, ...archivedTrips].filter((trip) => {
      if (seen.has(trip.id)) return false;
      seen.add(trip.id);
      return tripMatchesText(trip, query, locale) || placeHits.has(trip.id);
    });
  }, [active, trips, archivedTrips, query, locale, placeHits]);
  const length = [...query.trim()].length;
  const placeSearchStatus =
    length < 2 || length > 200 || isEffectivelyOffline()
      ? 'idle'
      : settled?.query === query &&
          settled.trips === trips &&
          settled.archived === archivedTrips &&
          settled.generation === generation
        ? settled.value
        : 'loading';
  return { query, setQuery, active, results, placeHits, placeSearchStatus };
}
