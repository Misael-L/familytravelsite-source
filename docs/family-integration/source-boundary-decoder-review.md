# S07b2a source boundary and embedded decoder review

Historical S07b2a checkpoint: the embedded-codec follow-up below is completed by [S07b2b](maintained-heic-codec.md). Its original evidence remains unchanged.

This batch fixes an additional decoder prerequisite and qualifies the technical website/private-backend boundary. The implementation checkpoint is `aa3f02d852ff3cd279f610e9aaf71e9d2ab5abc1`. Nothing is deployed, relicensed or publicly published. Supabase schema, Auth, Storage and function deployments are unchanged; cleanup remains paused.

## Decoder prerequisite found and fixed in the candidate

The Family browser adapter still pinned `heic-to@1.5.2`, whose source header identifies libheif 1.22.2. The native client already used wrapper 1.6.7, whose header identifies libheif 1.23.7. npm's package-level result does not inventory these embedded C/C++ libraries. Both consumers now pin the existing 1.6.7 wrapper, and the lock removes the duplicate older package. The emitted graph has one decoder, 186 verified packages and 396 chunks. Other package versions and integrity values are unchanged.

The older libheif version falls inside the published affected ranges for [GHSA-jvmp-j3cw-84mh](https://github.com/strukturag/libheif/security/advisories/GHSA-jvmp-j3cw-84mh) and [GHSA-48p4-gj45-w9v6](https://github.com/strukturag/libheif/security/advisories/GHSA-48p4-gj45-w9v6). Version 1.23.7 is outside both ranges. This closes those inspected version findings; it is not a complete codec security clearance.

The wrapper still embeds libde265 1.0.16. That version appears in the affected ranges for [GHSA-wqrf-6rf5-v78r](https://github.com/strukturag/libde265/security/advisories/GHSA-wqrf-6rf5-v78r) and [GHSA-653q-9f73-8hvg](https://github.com/strukturag/libde265/security/advisories/GHSA-653q-9f73-8hvg). These advisories describe native-code behavior. Our distributed decoder is compiled JavaScript with a worker, so the native impact must not be presented as proof of browser sandbox escape. Patched embedded-codec qualification remains a release prerequisite. Upstream [libde265 1.1.3](https://github.com/strukturag/libde265/releases/tag/v1.1.3) is a maintained candidate to evaluate; simply changing the wrapper version does not update its embedded codec.

The added HEIC notice names the embedded components, retains copyright/license terms and links immutable source revisions. GPL/LGPL texts remain unchanged. The website serves the notice with an exact UTF-8 rule, includes it in the legal index and precaches it for offline use. [The rebuild record](../../licenses/HEIC-REBUILD.md) distinguishes an inspected recipe from an independently reproduced compiler build and source-delivery proof. No license text or upstream code is changed by these notices.

## Website source-package proof

The boundary inventory identifies 509 canonical backend/import files and 126 exact nonempty copies elsewhere, largely historical documentation packets. A directory-only exclusion would miss the copies. The inventory reports all matching paths and original blob IDs; it does not infer rights, revoke earlier publication approvals for older copies, or detect modified excerpts. The publisher's backend guard remains unchanged.

Two private extracts are reconstructed from the same immutable Git tree, with every retained body and executable bit checked. The existing hash-pinned private operational plan is omitted from both. One extract retains the backend; the other removes the 509 protected files and 126 exact copies. The latter retains every application root, shared/browser API contract, dependency manifest, atlas asset and build input. No implementation file remains under its raw `supabase/` tree.

Workspace dependency links point into each extract, including `@family/backend`, `@family/shared-compat` and `@trek/shared`. Third-party caches are reused; no other checkout's application source is used. The proof includes module collection and the canonical `npm run build:web` recipe with icon generation and precompression. The full and reduced website outputs are compared by filename and SHA-256, including generated assets. Exact counts and hashes are in `evidence/trek-521/s07b2-source-build-proof.json`.

This is an extracted-source build using verified existing third-party packages, not a fresh `npm ci`, a hosted backend replacement, a licence grant or a public source offer. It proves a technical build boundary. The browser uses the separately hosted backend's HTTP APIs through retained client/SDK contracts; there is no shared JavaScript address space or import of the SQL/Edge implementation. Transport alone does not decide all corresponding-source obligations. The final publication policy must preserve the complete website source and applicable interfaces, retain notices, and explicitly account for the reviewed omissions before the guard changes.

Adjacent replay templates accept the synthetic fixture URL as `FAMILY_REVIEW_FIXTURE_URL`, using the fixture configuration already defined in `scripts/family/collect-runtime.mjs`. They are archived templates, not byte-identical copies of the executed scripts; exact executed-script digests are recorded separately. This keeps the existing artifact scanner unchanged rather than adding URL exemptions for audit recipes.

## Other terms retained

React Leaflet 5 and its core package carry Hippocratic 2.1 terms, including notice requirements and additional conditions. Older MIT portions do not relicense the modern package. The [license text](https://firstdonoharm.dev/version/2/1/license/) must be assessed as written before making a blanket AGPL-compatibility claim. Mapbox GL carries its account/product terms and attribution requirements; its earlier BSD portions do not relicense the current SDK. The [current Mapbox terms](https://www.mapbox.com/legal/tos) and the installed full SDK license were inspected. This batch changes neither map providers nor account settings and does not attest to the operator account's status. No permission from a third-party copyright holder is invented.

## Validation and next work

The affected client suite passes 206 tests, the legal-asset suite passes nine and the exact-copy inventory passes five. Real desktop and phone browsers decode the ordinary repository HEIC fixture to a 128×128 JPEG under the emitted CSP with zero violations or external requests. Seven legal documents pass 28 online/offline document checks. TypeScript, the artifact scan, package provenance, Wrangler's local asset-only dry run and backend carryover/import checks pass. No hostile sample, production account or Family file is used.

Next, qualify a maintained embedded libde265 build and its reproducible source/recombination delivery, then finish the exact source-publication policy and remaining map-library terms. Hosted Auth/Edge qualification and recovery/staging remain separate gates. No outside-chat action is needed for the completed batch or the next local qualification work.
