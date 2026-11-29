import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { isAbsolute, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { verifyCodecArtifacts } from "../verify.mjs";

assert.equal(
  process.argv.length,
  4,
  "Use --out /absolute/fresh/build-directory",
);
assert.equal(process.argv[2], "--out");
assert.ok(isAbsolute(process.argv[3]));
const out = resolve(process.argv[3]);
assert.ok(!/[\x00-\x1f,]/.test(out), "Unsupported mount path");
assert.equal(existsSync(out), false, "Refusing to replace build files");
const root = fileURLToPath(new URL("../", import.meta.url));
const info = verifyCodecArtifacts();
for (const name of ["", "src", "build"])
  mkdirSync(resolve(out, name), { mode: 0o700 });
copyFileSync(
  resolve(root, "source/libde265-1.1.3.tar.gz"),
  resolve(out, "build/libde265-1.1.3.tar.gz"),
);
const unpack = spawnSync(
  "tar",
  [
    "-xzf",
    resolve(root, "source/libheif-1.23.7.tar.gz"),
    "-C",
    resolve(out, "src"),
  ],
  { stdio: "inherit" },
);
assert.equal(unpack.status, 0);
copyFileSync(
  resolve(root, "source/compile-codec.sh"),
  resolve(out, "compile-codec.sh"),
);
copyFileSync(
  resolve(root, "source/run-build.sh"),
  resolve(out, "run-build.sh"),
);
// The sources are pinned trusted archives; extraction and generated files stay in this fresh directory.
const result = spawnSync(
  "docker",
  [
    "run",
    "--rm",
    "--network",
    "none",
    "--cap-drop",
    "ALL",
    "--security-opt",
    "no-new-privileges",
    "--pids-limit",
    "256",
    "--memory",
    "4g",
    "--cpus",
    "4",
    "--platform",
    "linux/arm64",
    "--mount",
    `type=bind,src=${out},dst=/work`,
    "--workdir",
    "/work/build",
    "--env",
    "CORES=4",
    "--env",
    "LIBDE265_VERSION=1.1.3",
    "--env",
    "USE_UNSAFE_EVAL=0",
    "--env",
    "USE_WASM=1",
    "--env",
    "USE_TYPESCRIPT=0",
    "--env",
    "USE_ES6=1",
    info.image,
    "bash",
    "/work/run-build.sh",
  ],
  { stdio: "inherit" },
);
assert.equal(result.status, 0, "Codec compilation failed");
const artifacts = {};
for (const name of ["libheif.js", "libheif.wasm"]) {
  const bytes = readFileSync(resolve(out, "build", name));
  artifacts[name] = {
    bytes: bytes.length,
    sha256: createHash("sha256").update(bytes).digest("hex"),
    matches_recorded:
      createHash("sha256").update(bytes).digest("hex") ===
      info.artifacts[name].sha256,
  };
}
writeFileSync(
  resolve(out, "rebuild-receipt.json"),
  JSON.stringify({ image: info.image, artifacts, network: "none" }, null, 2) +
    "\n",
);
console.log(JSON.stringify({ out, artifacts }));
