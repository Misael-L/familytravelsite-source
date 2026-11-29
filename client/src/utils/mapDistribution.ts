/** Build policy changes rendering only; it never rewrites a saved preference. */
export function maplibreOnlyBuild(): boolean {
  return typeof __FAMILY_MAPLIBRE_ONLY__ !== 'undefined' && __FAMILY_MAPLIBRE_ONLY__ === true;
}

export function mapEngineAvailable(engine: string): boolean {
  return engine !== 'mapbox-gl' || !maplibreOnlyBuild();
}

export function mapProviderForBuild<T extends string | null | undefined>(provider: T): T | 'maplibre-gl' {
  return provider === 'mapbox-gl' && maplibreOnlyBuild() ? 'maplibre-gl' : provider;
}
