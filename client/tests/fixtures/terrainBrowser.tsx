// Actual terrain hook with generated provider responses; no Family records.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { TourBaseLayer } from '../../src/components/Map/MapLayerSwitcher';
import { DEM_SOURCE, loadedTemplates, trackData } from '../../src/components/Tours/terrain/terrainLayers';
import { useTerrainMap, type TerrainScene } from '../../src/components/Tours/terrain/useTerrainMap';
import '../../src/validationRuntime';
import { CENTER } from './maplibreScene';
import './terrainBrowser.css';

export default function TerrainProbe() {
  const [mounted, setMounted] = useState(true);
  return (
    <>
      <button onClick={() => setMounted((value) => !value)}>{mounted ? 'Remove tour map' : 'Create tour map'}</button>
      {mounted && <TerrainSceneProbe />}
    </>
  );
}

function TerrainSceneProbe() {
  const [baseLayer, setBaseLayer] = useState<TourBaseLayer>('default');
  const [exaggeration, setExaggeration] = useState(1.5);
  const output = useRef<HTMLOutputElement>(null);
  const data = useMemo(
    () =>
      trackData(
        [],
        [
          [
            [CENTER[1] - 0.001, CENTER[0] - 0.001],
            [CENTER[1] + 0.001, CENTER[0] + 0.001],
          ],
        ],
        'tour',
        '#0a84ff'
      ),
    []
  );
  const current: TerrainScene = {
    data,
    exaggeration,
    baseLayer,
    panels: { leftWidth: 0, rightWidth: 0 },
    trackColor: '#0a84ff',
    pins: [],
    framePoints: [[CENTER[1], CENTER[0]]],
  };
  const scene = useRef(current);
  useLayoutEffect(() => {
    scene.current = current;
  });
  const { setContainer, gl, ready, styleGeneration } = useTerrainMap({ scene, baseLayer, data, exaggeration });
  useEffect(() => {
    if (!gl) return;
    const sample = () => {
      if (!output.current) return;
      if (!gl.map.isStyleLoaded()) return;
      output.current.textContent = JSON.stringify({
        ready: ready && gl.map.loaded(),
        styleGeneration,
        baseLayer,
        terrain: gl.map.getTerrain(),
        elevation: gl.map.queryTerrainElevation(CENTER),
        source: gl.map.getStyle().sources[DEM_SOURCE],
        templates: loadedTemplates(gl.map),
        layers: gl.map.getStyle().layers.map(({ id }) => id),
        canvasCount: gl.map.getContainer().querySelectorAll('canvas').length,
      });
    };
    gl.map.on('idle', sample);
    gl.map.on('render', sample);
    sample();
    return () => {
      gl.map.off('idle', sample);
      gl.map.off('render', sample);
    };
  }, [gl, ready, styleGeneration, baseLayer]);
  return (
    <>
      <nav>
        <button onClick={() => setBaseLayer('topo')}>Topographic tour</button>
        <button onClick={() => setBaseLayer('default')}>Vector tour</button>
        <button onClick={() => setExaggeration((value) => (value === 1.5 ? 2.5 : 1.5))}>Change relief</button>
      </nav>
      <div ref={setContainer} className="terrain-probe" />
      <output ref={output} data-testid="terrain-state" />
    </>
  );
}
