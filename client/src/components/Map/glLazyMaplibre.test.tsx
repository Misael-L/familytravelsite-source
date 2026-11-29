import { Suspense } from 'react';
import { expect, it, vi } from 'vitest';
import { render, screen } from '../../../tests/helpers/render';
import { GlMapPreviewMapbox, JourneyMapGLMapbox, MapViewGLMapbox } from './glLazyMaplibre';

const { engine } = vi.hoisted(() => ({ engine: { candidate: 'maplibre' } }));
vi.mock('./engines/maplibre', () => ({ default: engine }));
vi.mock('./engines/mapbox', () => {
  throw new Error('Mapbox must never load');
});
vi.mock('./MapViewGL', () => ({
  MapViewGL: (props: { gl: unknown; glProvider: string }) => {
    expect(props.gl).toBe(engine);
    return <div>{'planner:' + props.glProvider}</div>;
  },
}));
vi.mock('../Journey/JourneyMapGL', () => ({
  default: (props: { gl: unknown; glProvider: string }) => {
    expect(props.gl).toBe(engine);
    return <div>{'journey:' + props.glProvider}</div>;
  },
}));
vi.mock('../Settings/MapboxPreview', () => ({
  default: (props: { gl: unknown; provider: string; style: string }) => {
    expect(props.gl).toBe(engine);
    expect(props.style).toBe('https://tiles.openfreemap.org/styles/liberty');
    return <div>{'preview:' + props.provider}</div>;
  },
}));

it('keeps an old planner binding usable with only the MapLibre engine', async () => {
  render(
    <Suspense>
      <MapViewGLMapbox places={[]} glProvider="mapbox-gl" />
    </Suspense>
  );
  expect(await screen.findByText('planner:maplibre-gl')).toBeInTheDocument();
});
it('keeps an old Journey binding usable with only the MapLibre engine', async () => {
  render(
    <Suspense>
      <JourneyMapGLMapbox checkins={[]} entries={[]} trail={[]} glProvider="mapbox-gl" />
    </Suspense>
  );
  expect(await screen.findByText('journey:maplibre-gl')).toBeInTheDocument();
});
it('does not pass a retained Mapbox style URL to the candidate preview', async () => {
  render(
    <Suspense>
      <GlMapPreviewMapbox
        provider="mapbox-gl"
        style="mapbox://styles/mapbox/standard"
        lat={0}
        lng={0}
        zoom={4}
        enable3d={false}
      />
    </Suspense>
  );
  expect(await screen.findByText('preview:maplibre-gl')).toBeInTheDocument();
});
