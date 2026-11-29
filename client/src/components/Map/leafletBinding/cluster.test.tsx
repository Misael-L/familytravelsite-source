import { act, render, waitFor } from '@testing-library/react';
import L from 'leaflet';
import { createRef, StrictMode, useEffect, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CLUSTER_OPTIONS, createClusterIcon, revealInCluster } from '../markerCluster';
import type { ClusterGroup, ClusterMarker } from './clusterMembership';
import { MapContainer, Marker, Tooltip, useMap } from './index';
import MarkerClusterGroup from './MarkerClusterGroup';

const pin = L.divIcon({ html: '<span>pin</span>', iconSize: [20, 20] });

function present<T>(value: T | null | undefined): T {
  if (value == null) throw new Error('Expected an attached cluster object');
  return value;
}

function Observe({ observe }: { observe: (map: L.Map) => void }) {
  const map = useMap();
  useEffect(() => {
    observe(map);
  }, [map, observe]);
  return null;
}

function TestMap({ children, observe = () => {} }: { children?: ReactNode; observe?: (map: L.Map) => void }) {
  return (
    <MapContainer
      center={[0, 181]}
      zoom={6}
      maxZoom={19}
      zoomControl={false}
      renderer={new L.SVG()}
      zoomAnimation={false}
      fadeAnimation={false}
      markerZoomAnimation={false}
    >
      <Observe observe={observe} />
      {children}
    </MapContainer>
  );
}

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(800);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(600);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('owned marker clustering with real Leaflet.markercluster', () => {
  it('keeps a selected fan open when unrelated label/style updates recreate equal coordinate arrays', async () => {
    const group = createRef<ClusterGroup>(),
      marker = createRef<L.Marker>();
    const scene = (label: string) => (
      <TestMap>
        <MarkerClusterGroup ref={group} {...CLUSTER_OPTIONS}>
          <Marker ref={marker} position={[0, 181]} icon={pin} zIndexOffset={label.length}>
            <Tooltip>{label}</Tooltip>
          </Marker>
          <Marker position={[0, 181]} icon={pin} />
        </MarkerClusterGroup>
      </TestMap>
    );
    const view = render(scene('before'));
    await waitFor(() => expect(present(group.current).getLayers()).toHaveLength(2));
    act(() => {
      expect(revealInCluster(present(group.current), present(marker.current))).toBe(true);
    });
    const fanned = present(marker.current).getLatLng().clone();
    expect(fanned.equals([0, 181])).toBe(false);
    view.rerender(scene('after'));
    expect(present(marker.current).getLatLng()).toEqual(fanned);
  });

  it('exposes the actual group/marker refs and keeps counted icons and selection spiderfying without a camera jump', async () => {
    const group = createRef<ClusterGroup>(),
      marker = createRef<L.Marker>();
    const maps: L.Map[] = [];
    const view = render(
      <TestMap observe={(map) => maps.push(map)}>
        <MarkerClusterGroup ref={group} {...CLUSTER_OPTIONS} iconCreateFunction={createClusterIcon}>
          <Marker ref={marker} position={[0, 181]} icon={pin}>
            <Tooltip>Name</Tooltip>
          </Marker>
          <Marker position={[0, 181]} icon={pin} />
          <Marker position={[0, 181]} icon={pin} />
        </MarkerClusterGroup>
      </TestMap>
    );
    await waitFor(() => expect(present(group.current).getLayers()).toHaveLength(3));
    const cluster = present(group.current),
      selected = present(marker.current),
      map = present(maps[0]);
    expect(view.container.querySelector('.marker-cluster-custom')).toHaveTextContent('3');
    const bubble = present(cluster.getVisibleParent(selected)) as ClusterMarker;
    expect(bubble).not.toBe(selected);
    expect(selected.getLatLng().lng).toBe(181);
    const center = map.getCenter(),
      zoom = map.getZoom();
    act(() => {
      expect(revealInCluster(cluster, selected)).toBe(true);
    });
    expect(cluster.getVisibleParent(selected)).toBe(selected);
    expect(map.getZoom()).toBe(zoom);
    expect(map.getCenter()).toEqual(center);
    act(() => {
      bubble.unspiderfy();
    });
    expect(selected.getLatLng().lng).toBe(181);
    view.unmount();
    expect(group.current).toBeNull();
    expect(marker.current).toBeNull();
    expect(cluster.getLayers()).toHaveLength(0);
  });

  it('reconciles added, removed and moved markers on the same group across renders', async () => {
    const group = createRef<ClusterGroup>(),
      marker = createRef<L.Marker>();
    const scene = (moved: boolean, extra: boolean) => (
      <TestMap>
        <MarkerClusterGroup ref={group} {...CLUSTER_OPTIONS}>
          <Marker key="first" ref={marker} position={moved ? [1, 191] : [0, 181]} icon={pin} />
          {extra && <Marker key="extra" position={[0, 181]} icon={pin} />}
        </MarkerClusterGroup>
      </TestMap>
    );
    const view = render(scene(false, true));
    await waitFor(() => expect(present(group.current).getLayers()).toHaveLength(2));
    const cluster = present(group.current),
      first = present(marker.current);
    view.rerender(scene(true, false));
    await waitFor(() => expect(cluster.getLayers()).toHaveLength(1));
    expect(group.current).toBe(cluster);
    expect(marker.current).toBe(first);
    expect(cluster.getBounds().getEast()).toBe(191);
    view.rerender(scene(true, true));
    await waitFor(() => expect(cluster.getLayers()).toHaveLength(2));
  });

  it('supports React 19 StrictMode replay and cluster click events without duplicate membership', async () => {
    const group = createRef<ClusterGroup>(),
      click = vi.fn();
    const view = render(
      <StrictMode>
        <TestMap>
          <MarkerClusterGroup
            ref={group}
            {...CLUSTER_OPTIONS}
            iconCreateFunction={createClusterIcon}
            eventHandlers={{ clusterclick: click }}
          >
            <Marker position={[0, 181]} icon={pin} />
            <Marker position={[0, 181]} icon={pin} />
          </MarkerClusterGroup>
        </TestMap>
      </StrictMode>
    );
    await waitFor(() => expect(present(group.current).getLayers()).toHaveLength(2));
    expect(view.container.querySelectorAll('.marker-cluster-custom')).toHaveLength(1);
    const child = present(group.current).getLayers()[0];
    act(() => {
      present(group.current).fire('click', { layer: present(group.current).getVisibleParent(child) });
    });
    expect(click).toHaveBeenCalledOnce();
  });

  it('cancels queued chunks on unmount, clears membership and never calls the detached plugin again', () => {
    vi.useFakeTimers();
    const group = createRef<ClusterGroup>(),
      progress = vi.fn();
    const view = render(
      <TestMap>
        <MarkerClusterGroup ref={group} {...CLUSTER_OPTIONS} chunkInterval={0} chunkProgress={progress}>
          {Array.from({ length: 601 }, (_, i) => (
            <Marker key={i} position={[0, 181 + i / 100000]} icon={pin} />
          ))}
        </MarkerClusterGroup>
      </TestMap>
    );
    const cluster = present(group.current),
      add = vi.spyOn(cluster, 'addLayers');
    act(() => {
      vi.advanceTimersByTime(0);
    });
    expect(cluster.getLayers()).toHaveLength(200);
    expect(progress).toHaveBeenCalledOnce();
    expect(progress.mock.calls[0].slice(0, 2)).toEqual([200, 601]);
    view.unmount();
    act(() => {
      vi.runAllTimers();
    });
    expect(cluster.getLayers()).toHaveLength(0);
    expect(add).toHaveBeenCalledOnce();
    expect(progress).toHaveBeenCalledOnce();
  });

  it('discards markers removed before a queued addition executes', async () => {
    const group = createRef<ClusterGroup>(),
      progress = vi.fn();
    const view = render(
      <TestMap>
        <MarkerClusterGroup ref={group} {...CLUSTER_OPTIONS} chunkProgress={progress}>
          <Marker position={[0, 181]} icon={pin} />
        </MarkerClusterGroup>
      </TestMap>
    );
    view.rerender(
      <TestMap>
        <MarkerClusterGroup ref={group} {...CLUSTER_OPTIONS} chunkProgress={progress} />
      </TestMap>
    );
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(present(group.current).getLayers()).toHaveLength(0);
    expect(progress).not.toHaveBeenCalled();
  });

  it('preserves the public cluster child/visible-parent contract at the maximum zoom', async () => {
    const group = createRef<ClusterGroup>(),
      marker = createRef<L.Marker>();
    const maps: L.Map[] = [];
    render(
      <TestMap observe={(map) => maps.push(map)}>
        <MarkerClusterGroup ref={group} {...CLUSTER_OPTIONS}>
          <Marker ref={marker} position={[0, 181]} icon={pin} />
          <Marker position={[0, 181]} icon={pin} />
        </MarkerClusterGroup>
      </TestMap>
    );
    await waitFor(() => expect(present(group.current).getLayers()).toHaveLength(2));
    act(() => {
      present(maps[0]).setZoom(19, { animate: false });
    });
    const parent = present(present(group.current).getVisibleParent(present(marker.current))) as ClusterMarker;
    expect(parent.getChildCount()).toBe(2);
    expect(parent.getAllChildMarkers()).toContain(marker.current);
    act(() => {
      parent.spiderfy();
    });
    expect(present(group.current).getVisibleParent(present(marker.current))).toBe(marker.current);
  });
});
