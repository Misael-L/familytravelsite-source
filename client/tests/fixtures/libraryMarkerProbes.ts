import { journeyEntryUpdateToolSchema } from '@trek/shared';
import type { Map as GlMap, Marker } from 'maplibre-gl';
import {
  RESERVATION_LINE_LAYER_ID,
  RESERVATION_SOURCE_ID,
  ReservationMapboxOverlay,
} from '../../src/components/Map/reservationsMapbox';
import { buildReservation } from '../helpers/factories';
import { CENTER } from './maplibreScene';

type Engine = Pick<typeof import('maplibre-gl'), 'Marker'>;
type Probe = { id: string; anchor: 'bottom' | 'center'; marker: Marker; identity: number };

/** Public SDK markers with the application's anchor options, plus the actual booking manager. */
export function createLibraryMarkerProbes(map: GlMap, engine: Engine) {
  let probes: Probe[] = [];
  let identity = 0;
  let booking: ReservationMapboxOverlay | null = null;
  const clicks: Array<string | number> = [];
  const clear = () => {
    probes.forEach(({ marker }) => marker.remove());
    probes = [];
    booking?.destroy();
    booking = null;
  };
  const point = (id: string, coordinates: [number, number], anchor: Probe['anchor'] = 'center') => {
    const element = document.createElement('button');
    element.className = 'library-pin';
    element.textContent = id;
    element.dataset.widget = id;
    element.addEventListener('click', () => clicks.push(id));
    // Leave covered opacity and pixel rounding at the same SDK defaults used by the app.
    const marker = new engine.Marker({ element, anchor }).setLngLat(coordinates).addTo(map);
    probes.push({ id, anchor, marker, identity: ++identity });
  };
  const terrainSource = (id: string, route: string) => {
    if (!map.getSource(id))
      map.addSource(id, {
        type: 'raster-dem',
        encoding: 'terrarium',
        tileSize: 256,
        maxzoom: 14,
        tiles: [`${location.origin}/${route}/{z}/{x}/{y}.png`],
      });
    map.setTerrain({ source: id, exaggeration: 1 });
  };
  const measure = (element: HTMLElement, coordinates: { lng: number; lat: number }, anchor: Probe['anchor']) => {
    const box = element.getBoundingClientRect(),
      canvas = map.getCanvas().getBoundingClientRect();
    const pixel = map.project(coordinates);
    return {
      visible: getComputedStyle(element).visibility !== 'hidden' && element.style.display !== 'none',
      covered: element.classList.contains('maplibregl-marker-covered'),
      opacity: element.style.opacity,
      error: Math.hypot(
        box.x + box.width / 2 - canvas.x - pixel.x,
        (anchor === 'bottom' ? box.bottom : box.y + box.height / 2) - canvas.y - pixel.y
      ),
    };
  };
  const bookingPoints = [
    { lng: CENTER[0] + 0.004, lat: CENTER[1] - 0.002, name: 'Widget A' },
    { lng: CENTER[0] - 0.004, lat: CENTER[1] + 0.005, name: 'Widget B' },
  ];
  const validation = {
    zero: journeyEntryUpdateToolSchema.safeParse({ location_lat: 0, location_lng: 0 }).success,
    unset: journeyEntryUpdateToolSchema.safeParse({ location_lat: null, location_lng: null }).success,
    invalid: journeyEntryUpdateToolSchema.safeParse({ location_lat: 91, location_lng: 0 }).success,
  };
  return {
    snapshot: () => ({
      validation,
      pins: probes.map(({ id, marker, anchor, identity }) => ({
        id,
        identity,
        ...measure(marker.getElement(), marker.getLngLat(), anchor),
      })),
      bookings: bookingPoints.flatMap((coordinates) => {
        const element = map.getCanvasContainer().querySelector<HTMLElement>(`[title="${coordinates.name}"]`);
        return element ? [{ id: coordinates.name, ...measure(element, coordinates, 'center') }] : [];
      }),
      bookingSource: !!map.getSource(RESERVATION_SOURCE_ID),
      bookingLayer: !!map.getLayer(RESERVATION_LINE_LAYER_ID),
      clicks: [...clicks],
    }),
    globe() {
      clear();
      map.setTerrain(null);
      map.setProjection({ type: 'globe' });
      map.jumpTo({ center: [0, 0], zoom: 1.1, pitch: 0 });
      point('library-near', [0, 0], 'bottom');
      point('library-far', [180, 0]);
    },
    reverse: () => map.jumpTo({ center: [map.getCenter().lng === 0 ? 180 : 0, 0] }),
    hide: () => {
      if (probes[0]) probes[0].marker.getElement().style.display = 'none';
    },
    show: () => {
      if (probes[0]) probes[0].marker.getElement().style.display = '';
    },
    terrain() {
      clear();
      map.setProjection({ type: 'mercator' });
      map.jumpTo({ center: CENTER, zoom: 14, pitch: 50 });
      point('library-bottom', [CENTER[0] + 0.004, CENTER[1] - 0.002], 'bottom');
      point('library-center', [CENTER[0] - 0.004, CENTER[1] + 0.002]);
      terrainSource('library-dem', 'probe-dem');
      // This manager is Mapbox-typed today, but its injected public calls also run
      // on MapLibre. The adapter belongs to qualification, not production code.
      booking = new ReservationMapboxOverlay(
        map as unknown as ConstructorParameters<typeof ReservationMapboxOverlay>[0],
        { showConnections: true, showStats: false, showEndpointLabels: true, onEndpointClick: (id) => clicks.push(id) },
        engine.Marker as unknown as ConstructorParameters<typeof ReservationMapboxOverlay>[2]
      );
      booking.update(
        [
          buildReservation({
            id: 9001,
            type: 'flight',
            endpoints: bookingPoints.map((coordinates, index) => ({
              ...coordinates,
              role: index === 0 ? 'from' : 'to',
              sequence: index,
              code: null,
              timezone: null,
              local_time: null,
              local_date: null,
            })),
          }),
        ],
        { showConnections: true, showStats: false, showEndpointLabels: true, onEndpointClick: (id) => clicks.push(id) }
      );
    },
    ridge() {
      clear();
      map.setProjection({ type: 'mercator' });
      map.jumpTo({ center: CENTER, zoom: 13, pitch: 60 });
      point('library-front', CENTER);
      point('library-covered', [CENTER[0], CENTER[1] + 0.006]);
      terrainSource('library-ridge', 'ridge-dem');
    },
    flat: () => map.setTerrain(null),
    clearBookings: () => {
      booking?.destroy();
      booking = null;
    },
    remove: clear,
  };
}
