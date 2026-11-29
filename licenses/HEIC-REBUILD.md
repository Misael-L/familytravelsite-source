# HEIC decoder source and rebuild record

The current browser dependency is the local `heic-to@1.6.7-family.1` workspace in `heic-codec/`. Both the TREK client and Family browser adapters resolve to it. It contains libheif 1.23.7 and libde265 1.1.3 compiled to WebAssembly with Emscripten 7.0.1. The stock npm wrapper 1.6.7 embedded libde265 1.0.16; upgrading that wrapper alone did not replace its embedded codec.

## Exact compiler inputs

`heic-codec/build-info.json` records both complete upstream source-release checksums, immutable upstream commits, the native ARM64 compiler image digest, compiler flags, modified build-recipe hashes and generated artifact hashes. `source/` retains both complete release archives, including their original license files. `src/` contains the modified wrapper; `vendor/` contains the generated loader and Wasm binary. The wrapper's original LGPL-3.0-or-later license and modification notice are retained.

The build uses the digest-pinned `emscripten/emsdk` 7.0.1 image. It builds libde265's current CMake-only source as a static scalar library with applications/logging disabled, then links libheif through `em++`. Native threaded C++ tests are disabled in this browser target; separate browser and wrapper checks qualify the result. Dynamic JavaScript evaluation is disabled. The WebAssembly heap has a 512 MiB ceiling. The website already permits `wasm-unsafe-eval` in its CSP; JavaScript `unsafe-eval` remains absent.

## Reproduce and modify

From the complete website source, run with a supported Node version:

```sh
node heic-codec/scripts/rebuild.mjs --out /absolute/fresh/codec-build
npm run test:heic-codec
```

Docker and the pinned Linux ARM64 compiler image are required; other host architectures need ARM64 emulation. The task mounts only a new directory of public codec sources. Compilation runs without network access, extra capabilities or privilege escalation, with four CPUs, 4 GiB container memory and a bounded process count. The script writes separate output and a receipt and never replaces the source checkout automatically.

A clean rebuild using the shipped source archives and recipes reproduced both `libheif.js` and `libheif.wasm` byte for byte. The corresponding receipt and browser validation are recorded in `docs/family-integration/evidence/trek-521/s07b2b-codec-review.json`. After intentional source modifications, update the recipe/input hashes and generated artifacts in `heic-codec/`, then run `npm run build:web` to recombine the library with the application. The source verifier detects drift instead of silently substituting different codec bytes.

## Delivered source and runtime checks

The legal index links `/legal/heic-codec-source.tar.gz`. Its deterministic archive includes the complete modified wrapper, both C/C++ source releases, original licenses, generated artifacts, build metadata, compiler recipes and tests. The build verifies the codec hashes before generating that download. The private Family SQL/Edge implementation is not a codec build input. This library source package does not select or change the separate website/backend publication policy.

The wrapper retains Blob/ImageBitmap conversion. A serial queue reads one input at a time, uses a new module worker per operation and terminates it on completion, cancellation, error or a 30-second deadline. Inputs are limited to 64 MiB and decoded images to 67,108,864 pixels. Native version functions are checked before pixels are returned. Desktop and phone tests decode an ordinary repository photograph online and offline under the emitted CSP, with the expected native versions and worker cleanup. No production Family image or hostile sample is used.

This replaces the inspected libde265 version that was inside GHSA-wqrf-6rf5-v78r and GHSA-653q-9f73-8hvg's affected ranges. It does not claim comprehensive fuzzing, all-format support or browser sandbox escape testing. Source integrity, repeatable compilation, ordinary-image conversion and scoped advisory version disposition are separate evidence.
