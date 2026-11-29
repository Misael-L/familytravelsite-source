// Derived from heic-to 1.6.7, Hopper Gee and contributors, LGPL-3.0-or-later.
// Modified for per-operation workers, cancellation, limits and maintained codecs.
import {
  DECODE_TIMEOUT_MS,
  MAX_INPUT_BYTES,
  MAX_PIXELS,
  NATIVE_VERSIONS,
} from "./limits.js";

const canceled = () =>
  new DOMException("Image conversion was canceled.", "AbortError");
const failed = () => new Error("Could not convert this HEIC image.");
const queue = [];
let busy = false;

function next() {
  if (busy || !queue.length) return;
  const job = queue.shift();
  job.signal?.removeEventListener("abort", job.abort);
  if (job.signal?.aborted) {
    job.reject(canceled());
    next();
    return;
  }
  busy = true;
  let released = false;
  job.resolve(() => {
    if (!released) {
      released = true;
      busy = false;
      next();
    }
  });
}

function acquire(signal) {
  if (signal?.aborted) return Promise.reject(canceled());
  return new Promise((resolve, reject) => {
    const job = { signal, resolve, reject, abort: null };
    job.abort = () => {
      const at = queue.indexOf(job);
      if (at < 0) return;
      queue.splice(at, 1);
      signal.removeEventListener("abort", job.abort);
      reject(canceled());
    };
    queue.push(job);
    signal?.addEventListener("abort", job.abort, { once: true });
    next();
  });
}

export async function isHeic(file) {
  if (file.size < 12) return false;
  const brand = new TextDecoder()
    .decode(await file.slice(8, 12).arrayBuffer())
    .replace("\0", " ")
    .trim();
  return ["mif1", "msf1", "heic", "heix", "hevc", "hevx"].includes(brand);
}

function decode(buffer, signal) {
  return new Promise((resolve, reject) => {
    let worker,
      timer,
      settled = false;
    const abort = () => finish(canceled());
    function finish(error, value) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
      if (worker) {
        worker.onmessage = null;
        worker.onerror = null;
        worker.terminate();
      }
      error ? reject(error) : resolve(value);
    }
    if (signal?.aborted) {
      finish(canceled());
      return;
    }
    try {
      worker = new Worker(new URL("./heic-worker.js", import.meta.url), {
        type: "module",
      });
      timer = setTimeout(
        () =>
          finish(
            new Error("Image conversion took too long. Try a smaller image."),
          ),
        DECODE_TIMEOUT_MS,
      );
      signal?.addEventListener("abort", abort, { once: true });
      worker.onerror = () => finish(failed());
      worker.onmessage = ({ data }) => {
        if (
          data?.kind !== "decoded" ||
          data.versions?.libheif !== NATIVE_VERSIONS.libheif ||
          data.versions?.libde265 !== NATIVE_VERSIONS.libde265 ||
          !Number.isSafeInteger(data.width) ||
          !Number.isSafeInteger(data.height) ||
          data.width < 1 ||
          data.height < 1 ||
          data.width * data.height > MAX_PIXELS ||
          !(data.pixels instanceof ArrayBuffer) ||
          data.pixels.byteLength !== data.width * data.height * 4
        ) {
          finish(failed());
          return;
        }
        finish(null, data);
      };
      worker.postMessage({ buffer }, [buffer]);
    } catch {
      finish(failed());
    }
  });
}

export async function heicTo({ blob, type, quality, options, signal }) {
  if (
    !Number.isSafeInteger(blob?.size) ||
    blob.size < 1 ||
    blob.size > MAX_INPUT_BYTES ||
    typeof blob.arrayBuffer !== "function"
  )
    throw new Error("Choose a HEIC image no larger than 64 MB.");
  if (
    type !== "bitmap" &&
    (typeof type !== "string" || !type.startsWith("image/"))
  )
    throw failed();
  if (
    quality !== undefined &&
    (!Number.isFinite(quality) || quality < 0 || quality > 1)
  )
    throw failed();
  const release = await acquire(signal);
  let canvas;
  try {
    const buffer = await blob.arrayBuffer();
    if (signal?.aborted) throw canceled();
    const result = await decode(buffer, signal);
    if (signal?.aborted) throw canceled();
    const image = new ImageData(
      new Uint8ClampedArray(result.pixels),
      result.width,
      result.height,
    );
    if (type === "bitmap") return await createImageBitmap(image, options);
    canvas = document.createElement("canvas");
    canvas.width = result.width;
    canvas.height = result.height;
    const context = canvas.getContext("2d");
    if (!context) throw failed();
    context.putImageData(image, 0, 0);
    return await new Promise((resolve, reject) => {
      const abort = () => {
        signal?.removeEventListener("abort", abort);
        reject(canceled());
      };
      if (signal?.aborted) {
        reject(canceled());
        return;
      }
      signal?.addEventListener("abort", abort, { once: true });
      try {
        canvas.toBlob(
          (value) => {
            signal?.removeEventListener("abort", abort);
            if (signal?.aborted) reject(canceled());
            else if (value) resolve(value);
            else reject(failed());
          },
          type,
          quality,
        );
      } catch (error) {
        signal?.removeEventListener("abort", abort);
        reject(error);
      }
    });
  } finally {
    if (canvas) {
      canvas.width = 1;
      canvas.height = 1;
    }
    release();
  }
}
