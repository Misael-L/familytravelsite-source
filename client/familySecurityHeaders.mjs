import { readFileSync, writeFileSync } from 'node:fs';
import { URL } from 'node:url';
import { resolve } from 'node:path';

// Keep the browser's outbound destinations explicit. The stock Node middleware
// is not present in an assets-only Cloudflare deployment.
const MAP_AND_WEATHER = [
  'https://nominatim.openstreetmap.org',
  'https://elevation-tiles-prod.s3.amazonaws.com',
  'https://overpass-api.de',
  'https://places.googleapis.com',
  'https://api.openweathermap.org',
  'https://en.wikipedia.org',
  'https://commons.wikimedia.org',
  'https://basemaps.cartocdn.com',
  'https://*.basemaps.cartocdn.com',
  'https://tile.openstreetmap.org',
  'https://*.tile.openstreetmap.org',
  'https://tile.openstreetmap.de',
  'https://tiles.stadiamaps.com',
  'https://tile.opentopomap.org',
  'https://*.tile.opentopomap.org',
  'https://server.arcgisonline.com',
  'https://tiles.openseamap.org',
  'https://tiles.opensnowmap.org',
  'https://tile.openmaps.fr',
  'https://a.tile-cyclosm.openstreetmap.fr',
  'https://b.tile-cyclosm.openstreetmap.fr',
  'https://c.tile-cyclosm.openstreetmap.fr',
  'https://*.is.autonavi.com',
  'https://unpkg.com',
  'https://open-meteo.com',
  'https://api.open-meteo.com',
  'https://archive-api.open-meteo.com',
  'https://geocoding-api.open-meteo.com',
  'https://api.frankfurter.dev',
  'https://router.project-osrm.org',
  'https://routing.openstreetmap.de',
  'https://valhalla1.openstreetmap.de',
  'https://api.mapbox.com',
  'https://*.tiles.mapbox.com',
  'https://events.mapbox.com',
  'https://tiles.openfreemap.org',
];

function backendOrigin(value) {
  const url = new URL(value);
  const local = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
  if (
    url.origin !== value ||
    url.username ||
    url.password ||
    (url.protocol !== 'https:' && !(local && url.protocol === 'http:'))
  )
    throw new Error('Family security headers require an exact HTTPS backend origin or loopback fixture.');
  return url;
}

export function familySecurityHeadersForBackend(value) {
  const backend = backendOrigin(value);
  const socket = new URL(backend);
  socket.protocol = backend.protocol === 'https:' ? 'wss:' : 'ws:';
  const directives = {
    'default-src': ["'self'"],
    // Both Family and native image converters use heic-to/csp; string evaluation
    // is not needed. WASM compilation remains available to installed decoders.
    'script-src': ["'self'", "'wasm-unsafe-eval'"],
    'style-src': ["'self'", "'unsafe-inline'"],
    'img-src': ["'self'", 'data:', 'blob:', 'https:', 'trek-tile:'],
    'font-src': ["'self'", 'data:'],
    // Private previews are checked local Blob leases, never arbitrary remote downloads.
    'connect-src': ["'self'", 'blob:', backend.origin, socket.origin, ...MAP_AND_WEATHER],
    'worker-src': ["'self'", 'blob:'],
    'child-src': ["'self'", 'blob:'],
    'frame-src': ["'self'", 'blob:'],
    'media-src': ["'self'", 'blob:', 'data:', backend.origin],
    'manifest-src': ["'self'"],
    'object-src': ["'none'"],
    'base-uri': ["'none'"],
    'form-action': ["'self'"],
    'frame-ancestors': ["'none'"],
  };
  if (backend.protocol === 'https:') directives['upgrade-insecure-requests'] = [];
  return {
    'Content-Security-Policy': Object.entries(directives)
      .map(([name, sources]) => [name, ...sources].join(' '))
      .join('; '),
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy':
      'camera=(self), microphone=(self), geolocation=(self), fullscreen=(self), clipboard-read=(self), clipboard-write=(self), payment=(), usb=(), display-capture=()',
    // No includeSubDomains/preload: this application does not own sibling hosts.
    'Strict-Transport-Security': 'max-age=31536000',
  };
}

export function renderFamilySecurityHeaders(origin, existing = '') {
  const rules = Object.entries(familySecurityHeadersForBackend(origin))
    .map(([name, value]) => `  ${name}: ${value}`)
    .join('\n');
  return `/*\n${rules}\n\n${existing.trim()}\n`;
}

export function familySecurityHeaders() {
  let config;
  let origin;
  return {
    name: 'family-cloudflare-security-headers',
    apply: 'build',
    configResolved(resolved) {
      config = resolved;
      const value = (key) => {
        const defined = resolved.define?.[`import.meta.env.${key}`];
        return defined === undefined ? resolved.env[key] : JSON.parse(defined);
      };
      if (value('VITE_DATA_PLANE') === 'supabase') {
        origin = value('VITE_SUPABASE_URL');
        backendOrigin(origin);
      }
    },
    writeBundle() {
      if (!origin) return;
      const original = readFileSync(resolve(config.publicDir, '_headers'), 'utf8');
      writeFileSync(
        resolve(config.root, config.build.outDir, '_headers'),
        renderFamilySecurityHeaders(origin, original)
      );
    },
  };
}
