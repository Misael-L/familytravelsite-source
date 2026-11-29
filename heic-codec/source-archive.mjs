import assert from "node:assert/strict";
import { lstatSync, readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { verifyCodecArtifacts } from "./verify.mjs";

export const CODEC_SOURCE_FILES = Object.freeze([
  "package.json",
  "index.d.ts",
  "LICENSE",
  "README.md",
  "build-info.json",
  "verify.mjs",
  "source-archive.mjs",
  "src/heic-to.js",
  "src/heic-worker.js",
  "src/limits.js",
  "scripts/rebuild.mjs",
  "source/compile-codec.sh",
  "source/run-build.sh",
  "source/libheif-1.23.7.tar.gz",
  "source/libde265-1.1.3.tar.gz",
  "vendor/libheif.js",
  "vendor/libheif.wasm",
  "test/wrapper.test.mjs",
  "test/source.test.mjs",
]);

export function codecSourceArchive(root = new URL("./", import.meta.url)) {
  verifyCodecArtifacts(root);
  const blocks = [];
  for (const name of [...CODEC_SOURCE_FILES].sort()) {
    const parts = name.split("/");
    for (let i = 1; i <= parts.length; i++)
      assert.equal(
        lstatSync(new URL(parts.slice(0, i).join("/"), root)).isSymbolicLink(),
        false,
        "Source archive link refused",
      );
    const path = new URL(name, root);
    assert.ok(lstatSync(path).isFile());
    const body = readFileSync(path),
      header = Buffer.alloc(512),
      fullName = "heic-to-family/" + name;
    assert.ok(
      Buffer.byteLength(fullName) < 100 && body.length < 32 * 1024 * 1024,
    );
    const put = (value, start, length) =>
      header.write(value, start, length, "ascii");
    put(fullName, 0, 100);
    put("0000644\0", 100, 8);
    put("0000000\0", 108, 8);
    put("0000000\0", 116, 8);
    put(body.length.toString(8).padStart(11, "0") + "\0", 124, 12);
    put("00000000000\0", 136, 12);
    put("        ", 148, 8);
    put("0", 156, 1);
    put("ustar\0", 257, 6);
    put("00", 263, 2);
    const checksum = header.reduce((sum, byte) => sum + byte, 0);
    put(checksum.toString(8).padStart(6, "0") + "\0 ", 148, 8);
    blocks.push(header, body, Buffer.alloc((512 - (body.length % 512)) % 512));
  }
  blocks.push(Buffer.alloc(1024));
  return gzipSync(Buffer.concat(blocks), { level: 9 });
}
