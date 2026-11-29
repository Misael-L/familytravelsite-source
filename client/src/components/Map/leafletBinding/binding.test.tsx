import { act, fireEvent, render } from '@testing-library/react';
import type { FeatureCollection } from 'geojson';
import L from 'leaflet';
import { createRef, StrictMode, useEffect, type ReactNode } from 'react';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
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
} from './index';

function present<T>(value: T | null | undefined): T {
  if (value == null) throw new Error('Expected an attached Leaflet object');
  return value;
}

function Probe({ observe, handlers }: { observe: (map: L.Map) => void; handlers?: L.LeafletEventHandlerFnMap }) {
  const map = useMapEvents(handlers ?? {});
  useEffect(() => {
    observe(map);
  }, [map, observe]);
  return null;
}

function TestMap({ children }: { children?: ReactNode }) {
  return (
    <MapContainer
      center={[0, 179]}
      zoom={4}
      maxZoom={19}
      zoomControl={false}
      zoomAnimation={false}
      fadeAnimation={false}
      markerZoomAnimation={false}
      renderer={new L.SVG()}
    >
      {children}
    </MapContainer>
  );
}

const pin = L.divIcon({ html: '<span>pin</span>', iconSize: [24, 24] });
const dimensions = ['clientWidth', 'clientHeight'] as const;
const originals = new Map<string, PropertyDescriptor | undefined>();
beforeAll(() => {
  for (const dimension of dimensions) {
    originals.set(dimension, Object.getOwnPropertyDescriptor(HTMLElement.prototype, dimension));
    Object.defineProperty(HTMLElement.prototype, dimension, {
      configurable: true,
      get: () => (dimension === 'clientWidth' ? 800 : 600),
    });
  }
});
afterAll(() => {
  for (const dimension of dimensions) {
    const original = originals.get(dimension);
    if (original) Object.defineProperty(HTMLElement.prototype, dimension, original);
    else Reflect.deleteProperty(HTMLElement.prototype, dimension);
  }
});

describe('independent Leaflet binding prototype with real Leaflet', () => {
  it('isolates simultaneous maps, their layers and subscriptions when one map is removed', () => {
    const firstMaps: L.Map[] = [],
      secondMaps: L.Map[] = [];
    const firstMarker = createRef<L.Marker>();
    const secondMarker = createRef<L.Marker>();
    const firstClick = vi.fn(),
      secondClick = vi.fn();
    const firstObserve = (map: L.Map) => firstMaps.push(map);
    const secondObserve = (map: L.Map) => secondMaps.push(map);
    const first = (
      <TestMap key="first">
        <Probe observe={firstObserve} handlers={{ click: firstClick }} />
        <Marker ref={firstMarker} position={[0, 179]} icon={pin} />
      </TestMap>
    );
    const second = (
      <TestMap key="second">
        <Probe observe={secondObserve} handlers={{ click: secondClick }} />
        <Marker ref={secondMarker} position={[0, 179]} icon={pin} />
      </TestMap>
    );
    const view = render(
      <>
        {first}
        {second}
      </>
    );
    const map = present(secondMaps[0]);
    expect(map.hasLayer(present(firstMarker.current))).toBe(false);
    expect(present(firstMaps[0]).hasLayer(present(secondMarker.current))).toBe(false);
    view.rerender(<>{second}</>);
    act(() => {
      map.fire('click');
    });
    expect(secondClick).toHaveBeenCalledOnce();
    expect(firstClick).not.toHaveBeenCalled();
    expect(map.hasLayer(present(secondMarker.current))).toBe(true);
  });

  it('attaches nested groups to their actual parent, exposes refs and tears everything down', () => {
    const maps: L.Map[] = [];
    const group = createRef<L.FeatureGroup>();
    const marker = createRef<L.Marker>();
    const view = render(
      <TestMap>
        <Probe observe={(map) => maps.push(map)} />
        <FeatureGroup ref={group}>
          <Marker ref={marker} position={[0, 181]} icon={pin} />
        </FeatureGroup>
      </TestMap>
    );
    const map = present(maps[0]);
    const ownedGroup = present(group.current);
    const ownedMarker = present(marker.current);
    expect(ownedGroup.hasLayer(ownedMarker)).toBe(true);
    expect(map.hasLayer(ownedGroup)).toBe(true);
    expect(map.hasLayer(ownedMarker)).toBe(true);
    expect(ownedMarker.getLatLng().lng).toBe(181);
    const unload = vi.fn();
    map.on('unload', unload);
    view.unmount();
    expect(unload).toHaveBeenCalledOnce();
    expect(group.current).toBeNull();
    expect(marker.current).toBeNull();
    expect(ownedGroup.hasLayer(ownedMarker)).toBe(false);
    expect(map.hasLayer(ownedMarker)).toBe(false);
    expect(map.getContainer().querySelector('.leaflet-pane')).toBeNull();
  });

  it('survives React 19 StrictMode ref/effect replay and can reuse the DOM after unmount', () => {
    const maps: L.Map[] = [];
    const click = vi.fn();
    const observe = (map: L.Map) => maps.push(map);
    const view = render(
      <StrictMode>
        <TestMap>
          <Probe observe={observe} handlers={{ click }} />
          <Marker position={[0, 179]} icon={pin}>
            <Tooltip permanent>Strict pin</Tooltip>
          </Marker>
        </TestMap>
      </StrictMode>
    );
    const map = present(maps[maps.length - 1]);
    act(() => {
      map.fire('click');
    });
    expect(click).toHaveBeenCalledOnce();
    expect(view.container.querySelectorAll('.leaflet-map-pane')).toHaveLength(1);
    expect(view.container.querySelectorAll('.leaflet-marker-icon')).toHaveLength(1);
    view.unmount();
    expect(map.listens('click')).toBe(false);
    const again = render(
      <TestMap>
        <Marker position={[0, 0]} icon={pin} />
      </TestMap>
    );
    expect(again.container.querySelectorAll('.leaflet-map-pane')).toHaveLength(1);
  });

  it('replaces map subscriptions, removes stale closures and leaves no handler after unmount', () => {
    const maps: L.Map[] = [];
    const observe = (map: L.Map) => maps.push(map);
    const first = vi.fn();
    const second = vi.fn();
    const view = render(
      <TestMap>
        <Probe observe={observe} handlers={{ click: first }} />
      </TestMap>
    );
    const map = present(maps[0]);
    view.rerender(
      <TestMap>
        <Probe observe={observe} handlers={{ click: second }} />
      </TestMap>
    );
    act(() => {
      map.fire('click');
    });
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledOnce();
    view.unmount();
    act(() => {
      map.fire('click');
    });
    expect(second).toHaveBeenCalledOnce();
  });

  it('updates marker coordinates, icons, opacity, stacking and drag capability without replacing the marker', () => {
    const marker = createRef<L.Marker>();
    const view = render(
      <TestMap>
        <Marker ref={marker} position={[0, 181]} icon={pin} />
      </TestMap>
    );
    const instance = present(marker.current);
    const icon = L.divIcon({ html: '<span>changed</span>' });
    const moved = vi.fn();
    view.rerender(
      <TestMap>
        <Marker
          ref={marker}
          position={[5, 182]}
          icon={icon}
          draggable
          opacity={0.5}
          zIndexOffset={1200}
          eventHandlers={{ move: moved }}
        />
      </TestMap>
    );
    expect(marker.current).toBe(instance);
    expect(instance.getLatLng()).toEqual(L.latLng(5, 182));
    expect(instance.getIcon()).toBe(icon);
    expect(instance.dragging?.enabled()).toBe(true);
    expect(instance.getElement()?.style.opacity).toBe('0.5');
    expect(instance.options.zIndexOffset).toBe(1200);
    expect(moved).toHaveBeenCalledOnce();
    view.rerender(
      <TestMap>
        <Marker ref={marker} position={[5, 182]} icon={icon} />
      </TestMap>
    );
    expect(instance.dragging?.enabled()).toBe(false);
    expect(instance.options.opacity).toBe(1);
  });

  it('does not emit another move or duplicate a click subscription on a render at equal coordinates', () => {
    const marker = createRef<L.Marker>();
    const click = vi.fn();
    const move = vi.fn();
    const view = render(
      <TestMap>
        <Marker ref={marker} position={[1, 2]} icon={pin} eventHandlers={{ click, move }} />
      </TestMap>
    );
    view.rerender(
      <TestMap>
        <Marker ref={marker} position={[1, 2]} icon={pin} eventHandlers={{ click, move }} />
      </TestMap>
    );
    act(() => {
      present(marker.current).fire('click');
    });
    expect(click).toHaveBeenCalledOnce();
    expect(move).not.toHaveBeenCalled();
  });

  it('cleans a replaced marker ref and keeps both ref APIs on the real object', () => {
    const first = createRef<L.Marker>();
    const second = vi.fn();
    const view = render(
      <TestMap>
        <Marker ref={first} position={[0, 0]} icon={pin} />
      </TestMap>
    );
    const instance = present(first.current);
    view.rerender(
      <TestMap>
        <Marker ref={second} position={[0, 0]} icon={pin} />
      </TestMap>
    );
    expect(first.current).toBeNull();
    expect(second).toHaveBeenLastCalledWith(instance);
    view.unmount();
    expect(second).toHaveBeenLastCalledWith(null);
  });

  it('updates accessible image marker text without recreating the layer', () => {
    const marker = createRef<L.Marker>();
    const icon = L.icon({ iconUrl: '/test-pin.png', iconSize: [20, 20] });
    const view = render(
      <TestMap>
        <Marker ref={marker} position={[0, 0]} icon={icon} alt="first" title="old" />
      </TestMap>
    );
    const instance = present(marker.current);
    view.rerender(
      <TestMap>
        <Marker ref={marker} position={[0, 0]} icon={icon} alt="second" title="new" />
      </TestMap>
    );
    expect(instance.getElement()).toHaveAttribute('alt', 'second');
    expect(instance.getElement()).toHaveAttribute('title', 'new');
  });

  it('portals text and React interactions into a popup without interpreting user text as HTML', () => {
    const marker = createRef<L.Marker>();
    const clicked = vi.fn();
    const text = '<img src=x onerror=alert(1)>';
    const view = render(
      <TestMap>
        <Marker ref={marker} position={[0, 179]} icon={pin}>
          <Popup>
            <span>{text}</span>
            <button onClick={clicked}>Action</button>
          </Popup>
        </Marker>
      </TestMap>
    );
    act(() => {
      present(marker.current).openPopup();
    });
    const popup = present(view.container.querySelector('.leaflet-popup'));
    expect(popup.textContent).toContain(text);
    expect(popup.querySelector('img')).toBeNull();
    fireEvent.click(present(popup.querySelector('button')));
    expect(clicked).toHaveBeenCalledOnce();
  });

  it('updates an open popup and permanent tooltip in place and unbinds removed overlays', () => {
    const marker = createRef<L.Marker>();
    const view = render(
      <TestMap>
        <Marker ref={marker} position={[0, 179]} icon={pin}>
          <Popup>before</Popup>
          <Tooltip permanent>before tip</Tooltip>
        </Marker>
      </TestMap>
    );
    const instance = present(marker.current);
    act(() => {
      instance.openPopup();
    });
    const popup = instance.getPopup();
    const tooltip = instance.getTooltip();
    view.rerender(
      <TestMap>
        <Marker ref={marker} position={[0, 179]} icon={pin}>
          <Popup>after</Popup>
          <Tooltip permanent>after tip</Tooltip>
        </Marker>
      </TestMap>
    );
    expect(instance.getPopup()).toBe(popup);
    expect(instance.getTooltip()).toBe(tooltip);
    expect(instance.isPopupOpen()).toBe(true);
    expect(view.container.querySelector('.leaflet-popup-content')).toHaveTextContent('after');
    expect(view.container.querySelector('.leaflet-tooltip')).toHaveTextContent('after tip');
    view.rerender(
      <TestMap>
        <Marker ref={marker} position={[0, 179]} icon={pin} />
      </TestMap>
    );
    expect(instance.getPopup()).toBeNull();
    expect(instance.getTooltip()).toBeNull();
    expect(view.container.querySelector('.leaflet-tooltip')).toBeNull();
  });

  it('updates line/polygon geometry and styles and retains real Leaflet events and bounds', () => {
    const line = createRef<L.Polyline>();
    const polygon = createRef<L.Polygon>();
    const click = vi.fn();
    const view = render(
      <TestMap>
        <Polyline
          ref={line}
          positions={[
            [0, 179],
            [1, 181],
          ]}
        />
        <Polygon
          ref={polygon}
          positions={[
            [0, 179],
            [1, 179],
            [1, 180],
          ]}
        />
      </TestMap>
    );
    const first = present(line.current);
    view.rerender(
      <TestMap>
        <Polyline
          ref={line}
          positions={[
            [0, 181],
            [2, 183],
          ]}
          pathOptions={{ weight: 7 }}
          eventHandlers={{ click }}
        />
        <Polygon
          ref={polygon}
          positions={[
            [0, 181],
            [2, 181],
            [2, 182],
          ]}
          pathOptions={{ fillOpacity: 0.3 }}
        />
      </TestMap>
    );
    expect(line.current).toBe(first);
    expect(first.getBounds().getEast()).toBe(183);
    expect(first.options.weight).toBe(7);
    expect(present(polygon.current).getBounds().getEast()).toBe(182);
    expect(present(polygon.current).options.fillOpacity).toBe(0.3);
    act(() => {
      first.fire('click');
    });
    expect(click).toHaveBeenCalledOnce();
  });

  it('updates metre circles and pixel circles using their distinct radius contracts', () => {
    const circle = createRef<L.Circle>();
    const point = createRef<L.CircleMarker>();
    const view = render(
      <TestMap>
        <Circle ref={circle} center={[0, 179]} radius={1000} />
        <CircleMarker ref={point} center={[0, 179]} radius={5} />
      </TestMap>
    );
    view.rerender(
      <TestMap>
        <Circle ref={circle} center={[2, 181]} radius={5000} pathOptions={{ weight: 4 }} />
        <CircleMarker ref={point} center={[2, 181]} radius={12} pathOptions={{ fillOpacity: 0.4 }} />
      </TestMap>
    );
    expect(present(circle.current).getRadius()).toBe(5000);
    expect(present(point.current).getRadius()).toBe(12);
    expect(present(circle.current).getLatLng().lng).toBe(181);
    expect(present(point.current).options.fillOpacity).toBe(0.4);
  });

  it('preserves tile policy/zoom options and updates URL, attribution, opacity and ordering', () => {
    const layer = createRef<L.TileLayer>();
    const view = render(
      <TestMap>
        <TileLayer
          ref={layer}
          url="/tiles/old/{z}/{x}/{y}.png"
          attribution="Old source"
          keepBuffer={8}
          maxNativeZoom={18}
          maxZoom={19}
          updateWhenIdle
          referrerPolicy="strict-origin"
        />
      </TestMap>
    );
    const tile = present(layer.current);
    expect(tile.options.keepBuffer).toBe(8);
    expect(tile.options.maxNativeZoom).toBe(18);
    expect(tile.options.referrerPolicy).toBe('strict-origin');
    view.rerender(
      <TestMap>
        <TileLayer ref={layer} url="/tiles/new/{z}/{x}/{y}.png" attribution="New source" opacity={0.4} zIndex={3} />
      </TestMap>
    );
    expect(layer.current).toBe(tile);
    expect(tile.getTileUrl(Object.assign(L.point(0, 0), { z: 4 }))).toContain('/tiles/new/');
    expect(tile.options.opacity).toBe(0.4);
    expect(tile.options.zIndex).toBe(3);
    expect(view.container.querySelector('.leaflet-control-attribution')).toHaveTextContent('New source');
    expect(view.container.querySelector('.leaflet-control-attribution')).not.toHaveTextContent('Old source');
  });

  it('replaces GeoJSON data once per update and honors custom coordinate conversion and feature hooks', () => {
    const geo = createRef<L.GeoJSON>();
    const each = vi.fn();
    const data: FeatureCollection = {
      type: 'FeatureCollection',
      features: [{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [-179, 1] } }],
    };
    const convert = (coords: number[]) => L.latLng(coords[1], coords[0] + 360);
    const point = (_: GeoJSON.Feature<GeoJSON.Point>, latlng: L.LatLng) => L.circleMarker(latlng, { radius: 7 });
    const view = render(
      <TestMap>
        <GeoJSON ref={geo} data={data} coordsToLatLng={convert} pointToLayer={point} onEachFeature={each} />
      </TestMap>
    );
    expect(each).toHaveBeenCalledOnce();
    expect(present(geo.current).getBounds().getEast()).toBe(181);
    const old = present(geo.current).getLayers()[0];
    const changed: FeatureCollection = {
      ...data,
      features: [{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [-177, 2] } }],
    };
    view.rerender(
      <TestMap>
        <GeoJSON ref={geo} data={changed} coordsToLatLng={convert} pointToLayer={point} onEachFeature={each} />
      </TestMap>
    );
    expect(each).toHaveBeenCalledTimes(2);
    expect(present(geo.current).getLayers()).toHaveLength(1);
    expect(present(geo.current).hasLayer(old)).toBe(false);
    expect(present(geo.current).getBounds().getEast()).toBe(183);
  });

  it('keeps the current camera during ordinary rerenders and rebuilds only when its React key changes', () => {
    const maps: L.Map[] = [];
    const observe = (map: L.Map) => maps.push(map);
    const view = render(
      <MapContainer key="first" center={[0, 179]} zoom={4}>
        <Probe observe={observe} />
      </MapContainer>
    );
    const first = present(maps[0]);
    act(() => {
      first.setView([3, 181], 6, { animate: false });
    });
    view.rerender(
      <MapContainer key="first" center={[10, 10]} zoom={2}>
        <Probe observe={observe} />
      </MapContainer>
    );
    expect(first.getCenter().lng).toBeCloseTo(181);
    expect(first.getZoom()).toBe(6);
    view.rerender(
      <MapContainer key="changed-crs" center={[10, 10]} zoom={2}>
        <Probe observe={observe} />
      </MapContainer>
    );
    const second = present(maps[maps.length - 1]);
    expect(second).not.toBe(first);
    expect(second.getZoom()).toBe(2);
  });

  it('fits bounds during initial map construction', () => {
    const maps: L.Map[] = [];
    render(
      <MapContainer
        bounds={[
          [0, 179],
          [2, 181],
        ]}
        boundsOptions={{ padding: [20, 20] }}
        maxZoom={19}
      >
        <Probe observe={(map) => maps.push(map)} />
      </MapContainer>
    );
    const map = present(maps[0]);
    expect(
      map.getBounds().contains([
        [0, 179],
        [2, 181],
      ])
    ).toBe(true);
  });

  it('refuses use outside a map rather than sharing another map instance', () => {
    function Outside() {
      useMap();
      return null;
    }
    const report = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      expect(() => render(<Outside />)).toThrow('require a MapContainer');
    } finally {
      report.mockRestore();
    }
  });
});
