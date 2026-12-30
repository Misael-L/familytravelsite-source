/** Allowlisted provider data only. This module performs no network, Auth,
 * persistence, tracking request or public-admission action. */
export interface ExternalPhoto {
  format: "family.external-photo.v1";
  provider: "unsplash";
  photo_id: string;
  author: { id: string; name: string; username: string };
  width: number;
  height: number;
  download_location: string;
  renditions: { role: "regular" | "thumb"; url: string }[];
}
const ID = /^[A-Za-z0-9_-]{1,64}$/;
const IXID = /^[A-Za-z0-9_-]{1,1024}((%3[Dd]){1,2}|={1,2})?$/;
const bytes = (s: string) => new TextEncoder().encode(s).length;
const object = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
const exact = (v: unknown, keys: string[]): v is Record<string, unknown> =>
  object(v) &&
  Object.keys(v).length === keys.length &&
  keys.every((k) => Object.prototype.hasOwnProperty.call(v, k));
export function unsplashImageUrlValid(value: unknown): value is string {
  if (
    typeof value !== "string" ||
    bytes(value) > 4096 ||
    /[\s\u007f-\u009f\\#]/.test(value) ||
    !/^https:\/\/images\.unsplash\.com\/photo-[0-9]{8,20}-[a-f0-9]{8,64}(\?[^#]+)?$/.test(
      value,
    )
  )
    return false;
  const at = value.indexOf("?");
  if (at < 0) return true;
  const seen = new Set<string>();
  for (const pair of value.slice(at + 1).split("&")) {
    const eq = pair.indexOf("="),
      key = pair.slice(0, eq),
      v = pair.slice(eq + 1);
    if (eq < 0 || !v || seen.has(key)) return false;
    seen.add(key);
    const rules: Record<string, (v: string) => boolean> = {
      ixid: (v) => IXID.test(v),
      ixlib: (v) => /^[A-Za-z0-9_.-]{1,64}$/.test(v),
      auto: (v) =>
        [
          "format",
          "format,compress",
          "format%2Ccompress",
          "format%2ccompress",
        ].includes(v),
      fit: (v) => ["crop", "max", "min", "clip", "fill", "scale"].includes(v),
      w: (v) => /^[1-9][0-9]{0,4}$/.test(v),
      h: (v) => /^[1-9][0-9]{0,4}$/.test(v),
      q: (v) => /^([1-9][0-9]?|100)$/.test(v),
      fm: (v) => ["jpg", "jpeg", "pjpg", "png", "webp", "avif"].includes(v),
      crop: (v) => /^[a-z]+((,|%2[Cc])[a-z]+)*$/.test(v) && bytes(v) <= 96,
      cs: (v) => ["srgb", "strip", "adobergb", "tinysrgb"].includes(v),
      dpr: (v) => /^[1-3](\.[0-9]{1,2})?$/.test(v),
    };
    if (!Object.prototype.hasOwnProperty.call(rules, key) || !rules[key](v))
      return false;
  }
  return true;
}
export function unsplashDownloadUrlValid(
  url: unknown,
  id: string,
): url is string {
  if (typeof url !== "string" || !ID.test(id) || bytes(url) > 2048)
    return false;
  const base = `https://api.unsplash.com/photos/${id}/download`;
  return (
    url === base ||
    (url.startsWith(base + "?ixid=") && IXID.test(url.slice(base.length + 6)))
  );
}
export function normalizeExternalPhoto(value: unknown): ExternalPhoto {
  const bad = () => Error("Invalid provider photo fact");
  if (
    !exact(value, [
      "format",
      "provider",
      "photo_id",
      "author",
      "width",
      "height",
      "download_location",
      "renditions",
    ]) ||
    bytes(JSON.stringify(value)) > 16384 ||
    value.format !== "family.external-photo.v1" ||
    value.provider !== "unsplash" ||
    typeof value.photo_id !== "string" ||
    !ID.test(value.photo_id) ||
    !unsplashDownloadUrlValid(value.download_location, value.photo_id)
  )
    throw bad();
  const a = value.author;
  if (
    !exact(a, ["id", "name", "username"]) ||
    typeof a.id !== "string" ||
    !ID.test(a.id) ||
    typeof a.username !== "string" ||
    !ID.test(a.username) ||
    typeof a.name !== "string" ||
    bytes(a.name) < 1 ||
    bytes(a.name) > 512 ||
    !a.name.trim() ||
    /[\u0000-\u001f\u007f-\u009f]/.test(a.name)
  )
    throw bad();
  if (
    ![value.width, value.height].every(
      (v) =>
        typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= 999999,
    )
  )
    throw bad();
  const r = value.renditions;
  if (
    !Array.isArray(r) ||
    r.length !== 2 ||
    !r.every(
      (v) =>
        exact(v, ["role", "url"]) &&
        ["regular", "thumb"].includes(String(v.role)) &&
        unsplashImageUrlValid(v.url),
    ) ||
    new Set(r.map((v) => v.role)).size !== 2
  )
    throw bad();
  return {
    format: "family.external-photo.v1",
    provider: "unsplash",
    photo_id: value.photo_id,
    author: { id: a.id, name: a.name, username: a.username },
    width: value.width as number,
    height: value.height as number,
    download_location: value.download_location,
    renditions: r
      .map((v) => ({ role: v.role, url: v.url }))
      .sort((a, b) => a.role.localeCompare(b.role)),
  };
}
/** Called only on a server response fetched from the fixed provider photo API.
 * Unknown API fields (EXIF, location, social profiles) are never persisted. */
export function parseUnsplashPhoto(
  requestedId: string,
  response: unknown,
): ExternalPhoto {
  if (
    !ID.test(requestedId) ||
    !object(response) ||
    response.id !== requestedId ||
    !object(response.user) ||
    !object(response.urls) ||
    !object(response.links)
  )
    throw Error("Invalid provider photo response");
  return normalizeExternalPhoto({
    format: "family.external-photo.v1",
    provider: "unsplash",
    photo_id: response.id,
    author: {
      id: response.user.id,
      name: response.user.name,
      username: response.user.username,
    },
    width: response.width,
    height: response.height,
    download_location: response.links.download_location,
    renditions: [
      { role: "regular", url: response.urls.regular ?? response.urls.small },
      {
        role: "thumb",
        url:
          response.urls.thumb ?? response.urls.small ?? response.urls.regular,
      },
    ],
  });
}
