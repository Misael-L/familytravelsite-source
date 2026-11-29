import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate as turn } from "node:timers/promises";
import { heicTo, isHeic } from "../src/heic-to.js";
import {
  MAX_INPUT_BYTES,
  MAX_PIXELS,
  NATIVE_VERSIONS,
  DECODE_TIMEOUT_MS,
} from "../src/limits.js";

class FakeWorker {
  static instances = [];
  constructor(url, options) {
    this.url = url;
    this.options = options;
    FakeWorker.instances.push(this);
  }
  postMessage(value, transfer) {
    this.request = value;
    this.transfer = transfer;
  }
  terminate() {
    this.terminated = true;
  }
  decoded(overrides = {}) {
    this.onmessage?.({
      data: {
        kind: "decoded",
        width: 1,
        height: 1,
        pixels: new Uint8ClampedArray(4).buffer,
        versions: NATIVE_VERSIONS,
        ...overrides,
      },
    });
  }
}
const blob = () => new Blob(["ordinary test bytes"]);
async function workers(count) {
  for (let i = 0; i < 50 && FakeWorker.instances.length < count; i++)
    await turn();
  assert.equal(FakeWorker.instances.length, count);
  return FakeWorker.instances.at(-1);
}
test.beforeEach(() => {
  FakeWorker.instances = [];
  globalThis.Worker = FakeWorker;
  globalThis.ImageData = class {
    constructor(data, width, height) {
      Object.assign(this, { data, width, height });
    }
  };
  globalThis.document = {
    createElement: () => ({
      width: 0,
      height: 0,
      getContext: () => ({ putImageData() {} }),
      toBlob: (callback, type) =>
        queueMicrotask(() => callback(new Blob(["encoded"], { type }))),
    }),
  };
  globalThis.createImageBitmap = async (image) => ({
    width: image.width,
    height: image.height,
  });
});
test.afterEach(() => {
  for (const key of ["Worker", "ImageData", "document", "createImageBitmap"])
    delete globalThis[key];
});

test("detects HEIF brands without decoding and leaves other formats alone", async () => {
  const header = new Uint8Array(16);
  header.set(new TextEncoder().encode("heic"), 8);
  assert.equal(await isHeic(new Blob([header])), true);
  assert.equal(await isHeic(new Blob(["png"])), false);
  assert.equal(FakeWorker.instances.length, 0);
});
test("returns a Blob and terminates the per-operation module worker", async () => {
  const promise = heicTo({ blob: blob(), type: "image/jpeg", quality: 0.92 });
  const worker = await workers(1);
  assert.ok(worker.url.pathname.endsWith("/heic-worker.js"));
  assert.deepEqual(worker.options, { type: "module" });
  assert.equal(worker.transfer[0], worker.request.buffer);
  worker.decoded();
  assert.equal((await promise).type, "image/jpeg");
  assert.equal(worker.terminated, true);
  assert.equal(worker.onmessage, null);
});
test("retains the ImageBitmap API", async () => {
  const promise = heicTo({
    blob: blob(),
    type: "bitmap",
    options: { imageOrientation: "flipY" },
  });
  (await workers(1)).decoded();
  assert.deepEqual(await promise, { width: 1, height: 1 });
});
test("serializes work and starts a fresh worker for the next image", async () => {
  const first = heicTo({ blob: blob(), type: "image/jpeg" });
  const second = heicTo({ blob: blob(), type: "image/png" });
  const a = await workers(1);
  a.decoded();
  await first;
  const b = await workers(2);
  assert.notEqual(a, b);
  assert.equal(a.terminated, true);
  b.decoded();
  await second;
});
test("rejects oversize input before reading it or creating a worker", async () => {
  let read = false;
  await assert.rejects(
    heicTo({
      blob: {
        size: MAX_INPUT_BYTES + 1,
        arrayBuffer: () => {
          read = true;
        },
      },
      type: "image/jpeg",
    }),
    /64 MB/,
  );
  assert.equal(read, false);
  assert.equal(FakeWorker.instances.length, 0);
});
test("rejects an already aborted operation before creating a worker", async () => {
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(
    heicTo({ blob: blob(), type: "image/jpeg", signal: controller.signal }),
    { name: "AbortError" },
  );
  assert.equal(FakeWorker.instances.length, 0);
});
test("cancels a queued operation without reading its file", async () => {
  const first = heicTo({ blob: blob(), type: "image/jpeg" });
  const a = await workers(1);
  const controller = new AbortController();
  let read = false;
  const second = heicTo({
    blob: {
      size: 1,
      arrayBuffer: () => {
        read = true;
      },
    },
    type: "image/jpeg",
    signal: controller.signal,
  });
  controller.abort();
  await assert.rejects(second, { name: "AbortError" });
  assert.equal(read, false);
  a.decoded();
  await first;
  assert.equal(FakeWorker.instances.length, 1);
});
test("terminates a canceled in-flight worker and releases the queue", async () => {
  const controller = new AbortController();
  const first = heicTo({
    blob: blob(),
    type: "image/jpeg",
    signal: controller.signal,
  });
  const a = await workers(1);
  const second = heicTo({ blob: blob(), type: "image/jpeg" });
  controller.abort();
  await assert.rejects(first, { name: "AbortError" });
  assert.equal(a.terminated, true);
  const b = await workers(2);
  b.decoded();
  await second;
});
test("terminates a stalled decoder on its deadline", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const promise = heicTo({ blob: blob(), type: "image/jpeg" });
  const worker = await workers(1);
  const rejected = assert.rejects(promise, /took too long/);
  t.mock.timers.tick(DECODE_TIMEOUT_MS + 1);
  await rejected;
  assert.equal(worker.terminated, true);
  t.mock.timers.reset();
});
for (const [name, value] of [
  [
    "retired codec version",
    { versions: { ...NATIVE_VERSIONS, libde265: 0x01001600 } },
  ],
  ["excess dimensions", { width: MAX_PIXELS, height: 2 }],
  ["wrong pixel buffer size", { width: 2, height: 2 }],
  ["decoder error", { kind: "error" }],
])
  test("refuses " + name + " and terminates its worker", async () => {
    const promise = heicTo({ blob: blob(), type: "image/jpeg" });
    const worker = await workers(1);
    worker.decoded(value);
    await assert.rejects(promise, /Could not convert/);
    assert.equal(worker.terminated, true);
  });
test("a worker initialization error releases the next job", async () => {
  const promise = heicTo({ blob: blob(), type: "image/jpeg" });
  const worker = await workers(1);
  worker.onerror({ message: "initialization failed" });
  await assert.rejects(promise, /Could not convert/);
  const second = heicTo({ blob: blob(), type: "image/jpeg" });
  (await workers(2)).decoded();
  await second;
});
test("a synchronous canvas error removes the abort listener and releases the queue", async () => {
  let listeners = 0;
  const signal = {
    aborted: false,
    addEventListener() {
      listeners++;
    },
    removeEventListener() {
      listeners--;
    },
  };
  const normalCanvas = document.createElement;
  document.createElement = () => ({
    getContext: () => ({ putImageData() {} }),
    toBlob() {
      throw new Error("Canvas failed");
    },
  });
  const first = heicTo({ blob: blob(), type: "image/jpeg", signal });
  (await workers(1)).decoded();
  await assert.rejects(first, /Canvas failed/);
  assert.equal(listeners, 0);
  document.createElement = normalCanvas;
  const second = heicTo({ blob: blob(), type: "image/jpeg" });
  (await workers(2)).decoded();
  await second;
});
