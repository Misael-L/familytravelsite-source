// SPDX-License-Identifier: AGPL-3.0-only
/** Visit MapLibre's shorthand and ranged font URLs without mutating style data. */
export function mapFontFaceUrls(value: unknown, visit: (url: string, family: string) => string): unknown {
  const record = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
  if (!record(value)) return value;
  return Object.fromEntries(
    Object.entries(value).map(([family, face]) => [
      family,
      typeof face === 'string'
        ? visit(face, family)
        : Array.isArray(face)
          ? face.map((item) =>
              record(item) && typeof item.url === 'string' ? { ...item, url: visit(item.url, family) } : item
            )
          : face,
    ])
  );
}
