# S07b2b maintained HEIC codec and source delivery

Historical codec checkpoint: [S07c](regression-closure.md) subsequently closes its 37 known integration assertions. The original full-run and codec evidence below is retained; 92 existing client formatting failures are the current next prerequisite.

The candidate now uses libheif 1.23.7 and libde265 1.1.3 in one local `heic-to@1.6.7-family.1` workspace shared by both browser consumers. Stock heic-to 1.6.7 still embedded libde265 1.0.16; that was the prerequisite this batch replaces. The implementation checkpoint is `2e8a025f41e93bc03091a4b060b267d1bdbe80f2`; two subsequently verified regression corrections are in `e27ebb8a3`. No production service, account, database, source mirror or cleanup schedule is changed.

## Result and architecture

The modified LGPL wrapper retains `isHeic` and Blob/ImageBitmap conversion. It creates a module worker per operation, serializes jobs without reading queued files, checks native codec versions and terminates the worker after success, failure, cancellation or its 30-second deadline. It bounds input bytes, output pixels and the native Wasm heap. These changes keep conversion in the browser and release each decoder's state between images.

The compiler uses current Emscripten 7.0.1 with `USE_UNSAFE_EVAL=0` and WebAssembly. The existing website CSP already permits Wasm compilation and continues to forbid JavaScript `unsafe-eval`. Workbox precaches the worker and Wasm so a fresh worker can decode offline. The large source archive is downloadable online and is deliberately absent from automatic precaching.

Both complete upstream C/C++ source releases, original licenses, modified wrapper, generated outputs, compiler recipes and flags are retained in `heic-codec/`. A digest-pinned ARM64 compiler container builds without networking and mounts only task-owned public codec sources. A second clean build from the shipped recipes produced byte-identical loader and Wasm outputs. Replacing the library from the actual downloadable source and rebuilding the full website produces 3,803 byte-identical assets after removing the 509 protected backend files and 126 exact copies. This is a private technical build proof, rather than publication permission. [Build and modification instructions](../../licenses/HEIC-REBUILD.md) explain how to replace the library and recombine it with the application.

## Source delivery

The licenses page links the exact wrapper license and deterministic `/legal/heic-codec-source.tar.gz`. The build verifies source/compiler/output hashes and refuses symlinked source inputs before producing the archive. This is complete local codec source delivery, not a change to the website/backend license boundary. The existing publisher still refuses public publication of the imported private backend.

## Qualification scope

Final local browser checks pass on desktop and phone: four online/offline conversions with correct native version values, fresh-worker cleanup, no CSP violations and no external requests; 32 exact online/offline legal documents plus two exact source downloads. The 29 wrapper/source/legal tests and 549 Family adapter tests pass, along with both TypeScript programs, the asset secret scan and the patched Wrangler asset-only dry run. The emitted graph retains 185 unchanged external npm packages; the new workspace and its separately emitted worker/Wasm are qualified through source hashes, compiler reproduction and browser checks, rather than claimed to be covered by npm advisory lookup.

The complete client run reports 33,975 passed, 48 failed and 420 skipped tests. Four failing files are now resolved: exact packaged URL-asset access for isolated tests (including raw query and clean path) and logical tour-preview padding. All 70 tests in those four files pass. There remain 37 failed assertions in eight files, covering navigation/Tours contracts, Family date/catalog parity and theme tokens. These remain release prerequisites; this report does not describe the complete client suite as green. The evidence records the original full-run result separately from the scoped rerun, and preserves the exact compiler/source checkpoint separately from the subsequent two-file correction. No hostile sample, production account or private Family file is involved. Native advisory descriptions are not presented as evidence of a browser sandbox escape; no blanket vulnerability or license compatibility clearance is claimed.

## Next prerequisite

First resolve the 37 remaining broader regression assertions. The [follow-up inventory](evidence/trek-521/s07b2b-regression-followup.json) groups the exact files and checks without declaring each failure a production defect. Preserve the owner-approved navigation order and inspect Tours permissions/filtering before adjusting contracts; restore the Family translation catalog and use theme tokens rather than merely raising baselines. Then finish the exact website-source publication policy and remaining map-library terms before changing the public publisher guard. Hosted Edge/Auth qualification and recovery/staging remain separate release gates. No outside-chat action is needed for this completed local batch or that next local review.
