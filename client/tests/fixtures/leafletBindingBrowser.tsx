// Local qualification entry only; never imported by the application.
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { StrictMode, useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { createRoot } from 'react-dom/client';
import {
  Circle,
  CircleMarker,
  FeatureGroup,
  GeoJSON,
  MapContainer,
  Marker,
  Polygon,
  Polyline,
  Popup,
  TileLayer,
  Tooltip,
  useMap,
  useMapEvents,
} from '../../src/components/Map/leafletBinding';
import MarkerClusterGroup from '../../src/components/Map/leafletBinding/MarkerClusterGroup';
import type { ClusterGroup } from '../../src/components/Map/leafletBinding/clusterMembership';
import { CLUSTER_OPTIONS, revealInCluster } from '../../src/components/Map/markerCluster';
import './leafletBindingBrowser.css';

const pin = L.divIcon({ html: '<span>PIN</span>', className: 'binding-pin', iconSize: [40, 32], iconAnchor: [20, 16] });
const clusterPin = L.divIcon({ html: '<span>stop</span>', className: 'binding-cluster-child', iconSize: [24, 24] });
const hazard: GeoJSON.Feature = { type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [179, 5] } };

function Observe({ targetRef, onMove }: { targetRef: RefObject<L.Map | null>; onMove: () => void }) {
  const map = useMap();
  useMapEvents({ moveend: onMove });
  useEffect(() => {
    targetRef.current = map;
    return () => {
      targetRef.current = null;
    };
  }, [map, targetRef]);
  return null;
}

export function Fixture() {
  const map = useRef<L.Map | null>(null);
  const marker = useRef<L.Marker | null>(null);
  const cluster = useRef<ClusterGroup | null>(null);
  const [position, setPosition] = useState<[number, number]>([0, 181]);
  const [label, setLabel] = useState('First label');
  const [drags, setDrags] = useState(0);
  const [moves, setMoves] = useState(0);
  const [layers, setLayers] = useState(true);
  const [epoch, setEpoch] = useState(0);
  const [shown, setShown] = useState(true);
  const [narrow, setNarrow] = useState(false);
  const [many, setMany] = useState(false);
  const [progress, setProgress] = useState(0);
  const [reveals, setReveals] = useState(0);
  const moved = useCallback(() => setMoves((value) => value + 1), []);
  useEffect(() => {
    map.current?.invalidateSize({ animate: false });
  }, [narrow]);
  return (
    <>
      <div className="binding-controls">
        <button onClick={() => marker.current?.openPopup()}>Open popup</button>
        <button
          onClick={() =>
            setLabel((value) => (value === 'First label' ? '<img src=x onerror=alert(1)>' : 'First label'))
          }
        >
          Change label
        </button>
        <button onClick={() => setPosition([1, 182])}>Move marker</button>
        <button onClick={() => map.current?.panTo([1, 182], { animate: false })}>Pan map</button>
        <button onClick={() => setLayers((value) => !value)}>Toggle layers</button>
        <button onClick={() => setEpoch((value) => value + 1)}>Remount map</button>
        <button onClick={() => setShown((value) => !value)}>Toggle map</button>
        <button onClick={() => setNarrow((value) => !value)}>Resize map</button>
        <button
          onClick={() => {
            const first = cluster.current?.getLayers()[0];
            if (first && revealInCluster(cluster.current, first)) setReveals((value) => value + 1);
          }}
        >
          Reveal cluster
        </button>
        <button
          onClick={() => {
            setProgress(0);
            setMany(true);
          }}
        >
          Load many pins
        </button>
      </div>
      <output data-testid="position">{JSON.stringify(position)}</output>
      <output data-testid="drags">{drags}</output>
      <output data-testid="moves">{moves}</output>
      <output data-testid="cluster-progress">{progress}</output>
      <output data-testid="reveals">{reveals}</output>
      {shown && (
        <MapContainer
          key={epoch}
          center={[0, 181]}
          zoom={4}
          maxZoom={19}
          zoomControl={false}
          zoomAnimation={false}
          fadeAnimation={false}
          markerZoomAnimation={false}
          className={narrow ? 'binding-map binding-narrow' : 'binding-map'}
        >
          <Observe targetRef={map} onMove={moved} />
          <TileLayer url="/tiles/{z}/{x}/{y}.png" attribution="Local fixture tiles" referrerPolicy="strict-origin" />
          {layers && (
            <>
              <Marker
                ref={marker}
                position={position}
                icon={pin}
                draggable
                alt="Fixture pin"
                eventHandlers={{
                  dragend: () => {
                    const point = marker.current?.getLatLng();
                    if (point) setPosition([point.lat, point.lng]);
                    setDrags((value) => value + 1);
                  },
                }}
              >
                <Popup>
                  <strong>{label}</strong>
                </Popup>
                <Tooltip permanent>{label}</Tooltip>
              </Marker>
              <FeatureGroup>
                <Polyline
                  positions={[
                    [3, 175],
                    [4, 176],
                  ]}
                  pathOptions={{ weight: 4 }}
                />
                <Polygon
                  positions={[
                    [2, 173],
                    [3, 173],
                    [3, 174],
                  ]}
                />
                <Circle center={[-3, 177]} radius={20000} />
                <CircleMarker center={[-5, 179]} radius={9} />
                <GeoJSON data={hazard} pointToLayer={(_, point) => L.circleMarker(point, { radius: 7 })} />
              </FeatureGroup>
              <MarkerClusterGroup
                ref={cluster}
                key={many ? 'large' : 'small'}
                {...CLUSTER_OPTIONS}
                chunkInterval={0}
                chunkDelay={many ? 80 : 0}
                chunkProgress={(processed) => setProgress(processed)}
                iconCreateFunction={(group) =>
                  L.divIcon({ html: String(group.getChildCount()), className: 'binding-cluster', iconSize: [32, 32] })
                }
              >
                {Array.from({ length: many ? 1200 : 2 }, (_, index) => (
                  <Marker key={index} position={[0, 174]} icon={clusterPin} />
                ))}
              </MarkerClusterGroup>
            </>
          )}
        </MapContainer>
      )}
    </>
  );
}

const host = document.getElementById('root');
if (!host) throw new Error('Missing fixture root');
createRoot(host).render(
  <StrictMode>
    <Fixture />
  </StrictMode>
);
