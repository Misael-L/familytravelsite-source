import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { lstatSync, readFileSync } from "node:fs";

export function verifyCodecArtifacts(root = new URL("./", import.meta.url)) {
  const info = JSON.parse(
    readFileSync(new URL("build-info.json", root), "utf8"),
  );
  assert.equal(info.libheif.version, "1.23.7");
  assert.equal(info.libde265.version, "1.1.3");
  for (const [name, expected] of Object.entries(info.artifacts)) {
    assert.ok(["libheif.js", "libheif.wasm"].includes(name));
    const path = new URL("vendor/" + name, root);
    assert.equal(lstatSync(path).isSymbolicLink(), false);
    const bytes = readFileSync(path);
    assert.equal(bytes.length, expected.bytes);
    assert.equal(
      createHash("sha256").update(bytes).digest("hex"),
      expected.sha256,
      "Codec artifact drift",
    );
  }
  assert.equal(Object.keys(info.artifacts).length, 2);
  for (const [name, expected] of Object.entries(info.source_archives)) {
    assert.ok(
      ["libheif-1.23.7.tar.gz", "libde265-1.1.3.tar.gz"].includes(name),
    );
    const path = new URL("source/" + name, root);
    assert.equal(lstatSync(path).isSymbolicLink(), false);
    assert.equal(
      createHash("sha256").update(readFileSync(path)).digest("hex"),
      expected,
      "Codec source drift",
    );
  }
  assert.equal(Object.keys(info.source_archives).length, 2);
  for (const [name, expected] of [
    ["compile-codec.sh", info.patched_build_script_sha256],
    ["run-build.sh", info.orchestrator_sha256],
  ])
    assert.equal(
      createHash("sha256")
        .update(readFileSync(new URL("source/" + name, root)))
        .digest("hex"),
      expected,
      "Codec build recipe drift",
    );
  return info;
}
