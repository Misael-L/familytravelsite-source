import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  cpSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import test from "node:test";
import { codecSourceArchive } from "../source-archive.mjs";

test("source download is deterministic and includes exact libraries, modified wrapper and license", () => {
  const archive = codecSourceArchive();
  assert.deepEqual(archive, codecSourceArchive());
  const listing = spawnSync("tar", ["-tzf", "-"], {
    input: archive,
    encoding: "utf8",
  });
  assert.equal(listing.status, 0);
  for (const name of [
    "src/heic-to.js",
    "src/heic-worker.js",
    "scripts/rebuild.mjs",
    "source/compile-codec.sh",
    "source/run-build.sh",
    "source/libheif-1.23.7.tar.gz",
    "source/libde265-1.1.3.tar.gz",
    "LICENSE",
    "vendor/libheif.wasm",
  ]) {
    assert.ok(listing.stdout.split("\n").includes("heic-to-family/" + name));
    const file = spawnSync("tar", ["-xzOf", "-", "heic-to-family/" + name], {
      input: archive,
      maxBuffer: 16 * 1024 * 1024,
    });
    assert.equal(file.status, 0);
    assert.deepEqual(
      file.stdout,
      readFileSync(new URL("../" + name, import.meta.url)),
    );
  }
});
for (const kind of ["changed-wasm", "changed-source", "source-link"])
  test("refuses " + kind, () => {
    const root = mkdtempSync(join(tmpdir(), "family-codec-source-"));
    try {
      cpSync(new URL("../", import.meta.url), root, { recursive: true });
      if (kind === "changed-wasm")
        writeFileSync(join(root, "vendor/libheif.wasm"), "changed");
      if (kind === "changed-source")
        writeFileSync(join(root, "source/libde265-1.1.3.tar.gz"), "changed");
      if (kind === "source-link") {
        rmSync(join(root, "src/heic-to.js"));
        symlinkSync(join(root, "src/limits.js"), join(root, "src/heic-to.js"));
      }
      assert.throws(() => codecSourceArchive(pathToFileURL(root + "/")));
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
