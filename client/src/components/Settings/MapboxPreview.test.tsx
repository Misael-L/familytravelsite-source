import { labelsStyle } from '../../../tests/fixtures/basemapLabelsScene';
import { useSettingsStore } from '../../store/settingsStore';
import { basemapNameExpression } from '../Map/basemapLabels';
// FE-COMP-GLPREVIEW-001 to FE-COMP-GLPREVIEW-014
import { act, render, screen } from '../../../tests/helpers/render';

type ClickHandler = (e: { lngLat: { lat: number; lng: number } }) => void;

const glHandlers = vi.hoisted(() => ({
  load: undefined as (() => void) | undefined,
  error: undefined as (() => void) | undefined,
  click: undefined as ClickHandler | undefined,
  reset() {
    this.load = undefined;
    this.error = undefined;
    this.click = undefined;
  },
}));

const glMap = vi.hoisted(() => ({
  on: vi.fn((event: string, cb: unknown) => {
    if (event === 'load') {
      const previous = glHandlers.load;
      glHandlers.load = () => {
        previous?.();
        (cb as () => void)();
      };
    }
    if (event === 'error') glHandlers.error = cb as () => void;
    if (event === 'click') glHandlers.click = cb as ClickHandler;
  }),
  off: vi.fn(),
  isStyleLoaded: vi.fn(() => true),
  getStyle: vi.fn(() => labelsStyle('')),
  setConfigProperty: vi.fn(),
  setLayoutProperty: vi.fn(),
  remove: vi.fn(),
  jumpTo: vi.fn(),
  setTerrain: vi.fn(),
  setProjection: vi.fn(),
  getSource: vi.fn(() => null),
  addSource: vi.fn(),
}));

const mapboxCtor = vi.hoisted(() =>
  vi.fn(function (_options: Record<string, unknown>) {
    return glMap;
  })
);
const maplibreCtor = vi.hoisted(() =>
  vi.fn(function (_options: Record<string, unknown>) {
    return glMap;
  })
);
const mapboxModule = vi.hoisted(() => ({ accessToken: '', Map: mapboxCtor }));

vi.mock('mapbox-gl', () => ({ default: mapboxModule }));
vi.mock('mapbox-gl/dist/mapbox-gl.css', () => ({}));
vi.mock('maplibre-gl', () => ({ Map: maplibreCtor }));
vi.mock('maplibre-gl/dist/maplibre-gl.css', () => ({}));

vi.mock('../Map/mapboxSetup', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../Map/mapboxSetup')>()),
  isStandardFamily: vi.fn(() => false),
  supportsCustom3d: vi.fn(() => true),
  addCustom3dBuildings: vi.fn(),
  addTerrainAndSky: vi.fn(),
}));

import mapboxgl from 'mapbox-gl';
import * as maplibregl from 'maplibre-gl';
import { MAPBOX_DEFAULT_STYLE, OPENFREEMAP_DEFAULT_STYLE } from '../Map/glProviders';
import { addCustom3dBuildings, addTerrainAndSky, isStandardFamily, supportsCustom3d } from '../Map/mapboxSetup';
import GlMapPreviewWithEngine from './MapboxPreview';

// The engine is a prop now, not a module import — that is what keeps mapbox-gl and
// maplibre-gl in separate chunks. This shim preserves the suite's existing call
// shape and makes the same choice glLazy.tsx makes in production, so the vi.mock
// factories below still stand in for the right SDK.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function GlMapPreview(props: any) {
  return <GlMapPreviewWithEngine {...props} gl={props.provider === 'maplibre-gl' ? maplibregl : mapboxgl} />;
}

const STREETS = 'mapbox://styles/mapbox/streets-v12';

function mapOptions(ctor: typeof mapboxCtor): Record<string, unknown> {
  return ctor.mock.calls[0][0] as Record<string, unknown>;
}

beforeEach(() => {
  vi.clearAllMocks();
  glHandlers.reset();
  mapboxModule.accessToken = '';
  document.documentElement.classList.remove('dark');
  vi.mocked(isStandardFamily).mockReturnValue(false);
  vi.mocked(supportsCustom3d).mockReturnValue(true);
});

describe('GlMapPreview', () => {
  it('rebuilds the MapLibre preview when globe or terrain changes and leaves Mapbox configuration separate', () => {
    const props = {
      provider: 'maplibre-gl',
      style: OPENFREEMAP_DEFAULT_STYLE,
      lat: 48,
      lng: 2,
      zoom: 14,
      enable3d: false,
    };
    const { rerender } = render(<GlMapPreview {...props} globe terrain />);
    expect(glMap.setProjection).toHaveBeenCalledWith({ type: 'globe' });
    expect(glMap.setTerrain).toHaveBeenCalledWith({ source: 'family-mapzen-terrain', exaggeration: 1 });
    const created = maplibreCtor.mock.calls.length;
    rerender(<GlMapPreview {...props} globe={false} terrain={false} />);
    expect(maplibreCtor).toHaveBeenCalledTimes(created + 1);
    expect(glMap.remove).toHaveBeenCalled();
    expect(glMap.off).toHaveBeenCalledWith('style.load', expect.any(Function));
    glMap.setProjection.mockClear();
    glMap.setTerrain.mockClear();
    rerender(<GlMapPreview {...props} provider="mapbox-gl" token="pk.fixture" globe terrain />);
    expect(glMap.setProjection).not.toHaveBeenCalled();
    expect(glMap.addSource).not.toHaveBeenCalledWith('mapbox-dem', expect.anything());
  });
  it('updates OpenFreeMap preview names without replacing the camera or map', () => {
    useSettingsStore.setState(({ settings }) => ({ settings: { ...settings, language: 'fr' } }));
    render(
      <GlMapPreview
        provider="maplibre-gl"
        style={OPENFREEMAP_DEFAULT_STYLE}
        lat={48}
        lng={2}
        zoom={14}
        enable3d={false}
      />
    );
    expect(glMap.setLayoutProperty).toHaveBeenCalledWith('city', 'text-field', basemapNameExpression('fr'));
    act(() => useSettingsStore.setState(({ settings }) => ({ settings: { ...settings, language: 'br' } })));
    expect(glMap.setLayoutProperty).toHaveBeenLastCalledWith('city', 'text-field', basemapNameExpression('br'));
    expect(maplibreCtor).toHaveBeenCalledTimes(1);
  });

  it.each(['mapbox-gl', 'maplibre-gl'])('reports %s startup errors and clears them when the map loads', (provider) => {
    render(
      <GlMapPreview
        provider={provider}
        token="pk.test"
        style={STREETS}
        lat={48.8}
        lng={2.3}
        zoom={16}
        enable3d={false}
      />
    );

    act(() => glHandlers.error?.());
    expect(screen.getByRole('alert')).toHaveTextContent('Map preview failed to load. Check the style URL and token.');
    expect(glMap.remove).not.toHaveBeenCalled();

    act(() => glHandlers.load?.());
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    act(() => glHandlers.error?.());
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it.each([
    { provider: 'mapbox-gl', style: MAPBOX_DEFAULT_STYLE },
    { provider: 'maplibre-gl', style: OPENFREEMAP_DEFAULT_STYLE },
  ])('ignores old callbacks after changing to $provider $style', (next) => {
    const props = { token: 'pk.test', lat: 48.8, lng: 2.3, zoom: 16, enable3d: false };
    const { rerender } = render(<GlMapPreview {...props} style={STREETS} />);
    const oldError = glHandlers.error;
    const oldLoad = glHandlers.load;
    act(() => oldError?.());
    expect(screen.getByRole('alert')).toBeInTheDocument();

    rerender(<GlMapPreview {...props} {...next} />);
    expect(glMap.remove).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    act(() => oldError?.());
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    act(() => glHandlers.error?.());
    act(() => oldLoad?.());
    expect(screen.getByRole('alert')).toBeInTheDocument();
    act(() => glHandlers.load?.());
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('FE-COMP-GLPREVIEW-001: without a Mapbox token it shows the hint instead of a map', () => {
    render(<GlMapPreview token="" style={STREETS} lat={48.8} lng={2.3} zoom={16} enable3d={false} />);

    expect(screen.getByText('Enter a Mapbox access token to preview')).toBeInTheDocument();
    expect(mapboxCtor).not.toHaveBeenCalled();
    expect(glMap.jumpTo).not.toHaveBeenCalled();
  });

  it('FE-COMP-GLPREVIEW-002: a token creates a Mapbox map centred on the given coordinates', () => {
    render(<GlMapPreview token="pk.test" style={STREETS} lat={48.8566} lng={2.3522} zoom={16} enable3d={false} />);

    expect(mapboxModule.accessToken).toBe('pk.test');
    expect(mapboxCtor).toHaveBeenCalledTimes(1);
    expect(mapOptions(mapboxCtor)).toMatchObject({
      style: STREETS,
      center: [2.3522, 48.8566],
      zoom: 16,
      pitch: 0,
      antialias: false,
      projection: 'mercator',
    });
    expect(screen.queryByText('Enter a Mapbox access token to preview')).not.toBeInTheDocument();
  });

  it('FE-COMP-GLPREVIEW-003: 3D pitches the camera on mount', () => {
    render(<GlMapPreview token="pk.test" style={STREETS} lat={48.8} lng={2.3} zoom={16} enable3d />);

    expect(mapOptions(mapboxCtor).pitch).toBe(45);
  });

  it('FE-COMP-GLPREVIEW-004: quality mode enables the globe projection and antialiasing', () => {
    render(<GlMapPreview token="pk.test" style={STREETS} lat={48.8} lng={2.3} zoom={16} enable3d={false} quality />);

    expect(mapOptions(mapboxCtor)).toMatchObject({ projection: 'globe', antialias: true });
  });

  it('FE-COMP-GLPREVIEW-005: MapLibre supports a tilted view without a token or globe projection', () => {
    render(
      <GlMapPreview provider="maplibre-gl" style={OPENFREEMAP_DEFAULT_STYLE} lat={48.8} lng={2.3} zoom={16} enable3d />
    );

    expect(maplibreCtor).toHaveBeenCalledTimes(1);
    expect(mapboxCtor).not.toHaveBeenCalled();
    const opts = mapOptions(maplibreCtor);
    expect(opts).toMatchObject({ aroundCenter: false, style: OPENFREEMAP_DEFAULT_STYLE, pitch: 45 });
    expect(opts).not.toHaveProperty('projection');
  });

  it('FE-COMP-GLPREVIEW-006: a Mapbox style is coerced to the OpenFreeMap default under MapLibre', () => {
    render(<GlMapPreview provider="maplibre-gl" style={STREETS} lat={48.8} lng={2.3} zoom={16} enable3d={false} />);

    expect(mapOptions(maplibreCtor).style).toBe(OPENFREEMAP_DEFAULT_STYLE);
  });

  it('FE-COMP-GLPREVIEW-007: loading a terrain-capable style adds terrain and buildings', () => {
    render(
      <GlMapPreview
        token="pk.test"
        style="mapbox://styles/mapbox/satellite-v9"
        lat={48.8}
        lng={2.3}
        zoom={16}
        enable3d
      />
    );
    act(() => glHandlers.load?.());

    expect(addTerrainAndSky).toHaveBeenCalledWith(glMap);
    expect(addCustom3dBuildings).toHaveBeenCalledWith(glMap, false);
    expect(glMap.setTerrain).not.toHaveBeenCalled();
  });

  it.each([STREETS, 'mapbox://styles/mapbox/light-v11', 'mapbox://styles/mapbox/dark-v11'])(
    'keeps the %s preview flat like the planner and Journey',
    (style) => {
      render(<GlMapPreview token="pk.test" style={style} lat={48.8} lng={2.3} zoom={16} enable3d />);
      act(() => glHandlers.load?.());

      expect(addTerrainAndSky).not.toHaveBeenCalled();
      expect(addCustom3dBuildings).toHaveBeenCalledWith(glMap, false);
    }
  );

  it('FE-COMP-GLPREVIEW-008: dark mode is passed through to the 3D building colours', () => {
    document.documentElement.classList.add('dark');
    render(<GlMapPreview token="pk.test" style={STREETS} lat={48.8} lng={2.3} zoom={16} enable3d />);
    act(() => glHandlers.load?.());

    expect(addCustom3dBuildings).toHaveBeenCalledWith(glMap, true);
  });

  it('FE-COMP-GLPREVIEW-009: a Standard-family style skips terrain and the custom building layer', () => {
    vi.mocked(isStandardFamily).mockReturnValue(true);
    vi.mocked(supportsCustom3d).mockReturnValue(false);
    render(<GlMapPreview token="pk.test" style={MAPBOX_DEFAULT_STYLE} lat={48.8} lng={2.3} zoom={16} enable3d />);
    act(() => glHandlers.load?.());

    expect(addTerrainAndSky).not.toHaveBeenCalled();
    expect(addCustom3dBuildings).not.toHaveBeenCalled();
    // The default style ships its own terrain, so the preview clears ours.
    expect(glMap.setTerrain).toHaveBeenCalledWith(null);
  });

  it('FE-COMP-GLPREVIEW-010: a failing setTerrain on load is swallowed', () => {
    glMap.setTerrain.mockImplementationOnce(() => {
      throw new Error('no terrain');
    });
    render(
      <GlMapPreview token="pk.test" style={MAPBOX_DEFAULT_STYLE} lat={48.8} lng={2.3} zoom={16} enable3d={false} />
    );

    expect(() => act(() => glHandlers.load?.())).not.toThrow();
  });

  it('FE-COMP-GLPREVIEW-011: with 3D off nothing is added on load', () => {
    render(<GlMapPreview token="pk.test" style={STREETS} lat={48.8} lng={2.3} zoom={16} enable3d={false} />);
    act(() => glHandlers.load?.());

    expect(addTerrainAndSky).not.toHaveBeenCalled();
    expect(addCustom3dBuildings).not.toHaveBeenCalled();
  });

  it('FE-COMP-GLPREVIEW-012: a map click reports the picked coordinates', () => {
    const onClick = vi.fn();
    render(
      <GlMapPreview token="pk.test" style={STREETS} lat={48.8} lng={2.3} zoom={16} enable3d={false} onClick={onClick} />
    );

    act(() => glHandlers.click?.({ lngLat: { lat: 51.5, lng: -0.12 } }));

    expect(onClick).toHaveBeenCalledWith({ lat: 51.5, lng: -0.12 });
  });

  it('FE-COMP-GLPREVIEW-013: moving the centre recenters instead of rebuilding the map', () => {
    const { rerender } = render(
      <GlMapPreview token="pk.test" style={STREETS} lat={48.8} lng={2.3} zoom={16} enable3d={false} />
    );
    glMap.jumpTo.mockClear();

    rerender(<GlMapPreview token="pk.test" style={STREETS} lat={51.5} lng={-0.12} zoom={12} enable3d={false} />);

    expect(glMap.jumpTo).toHaveBeenCalledWith({ center: [-0.12, 51.5], zoom: 12 });
    expect(mapboxCtor).toHaveBeenCalledTimes(1);
  });

  it('FE-COMP-GLPREVIEW-014: a failing jumpTo is swallowed and unmounting removes the map', () => {
    glMap.jumpTo.mockImplementationOnce(() => {
      throw new Error('not ready');
    });
    const { unmount } = render(
      <GlMapPreview token="pk.test" style={STREETS} lat={48.8} lng={2.3} zoom={16} enable3d={false} />
    );

    expect(glMap.jumpTo).toHaveBeenCalled();
    glMap.remove.mockImplementationOnce(() => {
      throw new Error('already gone');
    });
    expect(() => unmount()).not.toThrow();
    expect(glMap.remove).toHaveBeenCalled();
  });
});
