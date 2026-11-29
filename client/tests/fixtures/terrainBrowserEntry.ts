// Run interpreter setup before the production hook's schema-bearing graph loads.
import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import '../../src/validationRuntime';

void import('./terrainBrowser').then(({ default: TerrainProbe }) => {
  const root = document.getElementById('root');
  if (!root) throw Error('Missing terrain fixture root');
  createRoot(root).render(createElement(TerrainProbe));
});
