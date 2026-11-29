import type { ComponentProps } from 'react';
import { lazyWithRetry } from '../../utils/lazyWithRetry';
import type { MapViewGLProps } from './glLazy';
import { normalizeStyleForProvider } from './glProviders';

/** Candidate entry: no Mapbox import, including through a lazy expression. */
const Planner = lazyWithRetry(async () => {
  const [component, engine] = await Promise.all([import('./MapViewGL'), import('./engines/maplibre')]);
  return {
    default: (props: MapViewGLProps) => (
      <component.MapViewGL
        {...props}
        glProvider="maplibre-gl"
        styleOverride={props.styleOverride ? normalizeStyleForProvider('maplibre-gl', props.styleOverride) : undefined}
        gl={engine.default}
      />
    ),
  };
});
const Journey = lazyWithRetry(async () => {
  const [component, engine] = await Promise.all([import('../Journey/JourneyMapGL'), import('./engines/maplibre')]);
  const Journey = component.default;
  return {
    default: (props: Omit<ComponentProps<typeof Journey>, 'gl'>) => (
      <Journey {...props} glProvider="maplibre-gl" gl={engine.default} />
    ),
  };
});
const Preview = lazyWithRetry(async () => {
  const [component, engine] = await Promise.all([import('../Settings/MapboxPreview'), import('./engines/maplibre')]);
  const Preview = component.default;
  return {
    default: (props: Omit<ComponentProps<typeof Preview>, 'gl'>) => (
      <Preview
        {...props}
        provider="maplibre-gl"
        style={normalizeStyleForProvider('maplibre-gl', props.style)}
        gl={engine.default}
      />
    ),
  };
});

// Defensive aliases keep old consumers usable; projection chooses MapLibre first.
export function MapViewGLMaplibre(props: ComponentProps<typeof Planner>) {
  return <Planner {...props} />;
}
export function JourneyMapGLMaplibre(props: ComponentProps<typeof Journey>) {
  return <Journey {...props} />;
}
export function GlMapPreviewMaplibre(props: ComponentProps<typeof Preview>) {
  return <Preview {...props} />;
}
export {
  GlMapPreviewMaplibre as GlMapPreviewMapbox,
  JourneyMapGLMaplibre as JourneyMapGLMapbox,
  MapViewGLMaplibre as MapViewGLMapbox,
};
