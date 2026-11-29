// Derived from heic-to 1.6.7, Hopper Gee and contributors, LGPL-3.0-or-later.
// Modified to use a maintained WebAssembly codec and bounded, single-use jobs.
import createLibheif from "../vendor/libheif.js";
import { MAX_INPUT_BYTES, MAX_PIXELS, NATIVE_VERSIONS } from "./limits.js";

const ready = createLibheif({
  locateFile: () => new URL("../vendor/libheif.wasm", import.meta.url).href,
  print: () => {},
  printErr: () => {},
})
  .then((lib) => {
    const versions = {
      libheif: lib._heif_get_version_number() >>> 0,
      libde265: lib._de265_get_version_number() >>> 0,
    };
    if (
      versions.libheif !== NATIVE_VERSIONS.libheif ||
      versions.libde265 !== NATIVE_VERSIONS.libde265
    )
      throw Error("Unexpected codec version");
    return { lib, versions };
  })
  .catch(() => ({ error: true }));

self.onmessage = async ({ data: request }) => {
  const state = await ready;
  let decoder, images, result;
  try {
    if (
      state.error ||
      !(request?.buffer instanceof ArrayBuffer) ||
      request.buffer.byteLength < 1 ||
      request.buffer.byteLength > MAX_INPUT_BYTES
    )
      throw Error("Invalid image");
    const { lib } = state;
    decoder = new lib.HeifDecoder();
    images = decoder.decode(request.buffer);
    const image = images.find((value) => value.is_primary()) || images[0];
    if (!image) throw Error("Missing image");
    const width = image.get_width(),
      height = image.get_height();
    if (
      !Number.isSafeInteger(width) ||
      !Number.isSafeInteger(height) ||
      width < 1 ||
      height < 1 ||
      width * height > MAX_PIXELS
    )
      throw Error("Image dimensions exceed limit");
    const target = new ImageData(width, height);
    for (let i = 3; i < target.data.length; i += 4) target.data[i] = 255;
    const decoded = await new Promise((resolve, reject) =>
      image.display(target, (value) =>
        value ? resolve(value) : reject(Error("Decode failed")),
      ),
    );
    result = {
      kind: "decoded",
      width,
      height,
      pixels: decoded.data.buffer,
      versions: state.versions,
    };
  } catch {
    result = { kind: "error" };
  } finally {
    for (const image of images || []) {
      try {
        image.free();
      } catch {}
    }
    if (decoder?.decoder) {
      try {
        state.lib.heif_context_free(decoder.decoder);
      } catch {}
    }
  }
  self.postMessage(result, result.pixels ? [result.pixels] : []);
};
