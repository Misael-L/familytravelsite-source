import countryGeoUrl from '../../../../server/assets/atlas/admin0.geojson.gz?url';

type CountryFeatureCollection = { type: 'FeatureCollection'; features: unknown[] };

let countryGeoTask: Promise<CountryFeatureCollection> | null = null;

/** TREK's bundled admin-0 borders, decompressed in the browser. Nest serves the same gzip. */
export function familyCountryGeo(): Promise<CountryFeatureCollection> {
  if (countryGeoTask == null) {
    countryGeoTask = (async () => {
      const response = await fetch(countryGeoUrl);
      if (!response.ok) throw new Error(`Country borders did not load (${response.status}).`);
      const bytes = new Uint8Array(await response.arrayBuffer());
      const gzip = bytes.length > 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
      const text = gzip
        ? await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text()
        : new TextDecoder().decode(bytes);
      const geo = JSON.parse(text) as CountryFeatureCollection;
      if (geo?.type !== 'FeatureCollection' || !Array.isArray(geo.features) || geo.features.length === 0) {
        throw new Error('Country borders were empty.');
      }
      return geo;
    })();
    void countryGeoTask.catch(() => {
      countryGeoTask = null;
    });
  }
  return countryGeoTask;
}
