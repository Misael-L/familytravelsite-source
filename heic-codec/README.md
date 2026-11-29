# Family HEIC decoder fork

This LGPL-3.0-or-later workspace derives from `heic-to` 1.6.7 by Hopper Gee and contributors. The original license is retained in `LICENSE`. Modified in 2026: the wrapper uses single-use module workers, a serial queue, cancellation, a 30-second decode deadline, a 64 MiB input limit and a 64-megapixel output limit. It retains `isHeic` and `heicTo`, including Blob and ImageBitmap results. Both existing browser consumers use this same workspace.

The codec contains libheif 1.23.7 and libde265 1.1.3, built with Emscripten 7.0.1, dynamic JavaScript evaluation disabled and a 512 MiB WebAssembly heap ceiling. Native version functions are checked in the worker and their values travel with its result. A version mismatch is refused before returning pixels to the application. No decoder worker or decoded image is shared between calls; queued inputs are not read until their turn.

The checksum-pinned complete C/C++ source releases are in `source/`, with their original `COPYING` files inside each archive. `src/` is the complete modified wrapper. `vendor/` contains the generated JavaScript loader and WebAssembly binary; ordinary website builds consume those verified artifacts and do not need a compiler. `build-info.json` records source hashes, compiler image digest, flags and output hashes.

Run `npm run test:heic-codec` from the repository root. Browser checks use an ordinary test photograph, not a production Family file or hostile sample.

## Rebuild and replace

Run `node heic-codec/scripts/rebuild.mjs --out /absolute/fresh/build-directory` from a source checkout with Docker available. The task uses the pinned Linux ARM64 compiler image, four CPUs and 4 GiB of memory. It mounts only a newly prepared directory of public codec sources, disables container networking/capabilities and never reads database credentials or Family files. ARM64 emulation is needed on other host architectures.

The command verifies and extracts the source archives, compiles the maintained codec using the included scripts and writes a separate output/receipt. It never overwrites this workspace automatically. After intentional source modifications, replace the generated `vendor/` artifacts and update the corresponding build receipt, then rebuild the website with `npm run build:web`. A modified library can therefore be recombined with the complete application source. Changes to the library and reverse engineering for debugging those changes are permitted under its license; this source record adds no restriction.

The source release includes the exact compiler inputs and modified wrapper, not a promise that all future compilers produce identical bytes. Clean rebuild comparison and browser/runtime receipts are recorded separately. No private Family backend implementation is required to rebuild this decoder.
