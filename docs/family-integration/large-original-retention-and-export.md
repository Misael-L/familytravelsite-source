# B03c4 — large-original retention and recovery export

Locally qualified client preservation candidate. Production remains schema240 and its frozen Cloudflare/source version. Candidate schema248 and all existing native/API/cleanup admission gates are unchanged. No migration, hosted setting, Edge Function, scheduler, deployment, source publication or external backup copy changed in this unit. B03c is locally qualified; full Files release acceptance remains B03d.

## Corrected capacity mismatch

The upload journal admits64 originals and256MiB per source/account database; each prepared Trip file is limited to50MiB. The old JSON export admitted only16MiB of binary data. A valid large retained original therefore could not be exported. The correction changes the client preservation path, not the relational schema or upload limit. Originals and registration/confirmation records remain retained, including after a successful download; export is not a quota-release or replay operation.

Small snapshots continue to use the existing inline JSON v2–v5 formats. Only a byte-capacity failure, including inline-envelope expansion, selects the new v6 binary container. Credential, unsupported-data, source/session, read or row-bound failures do not become permissive fallback. The same atomic account-owned read snapshot, source owner and authentication/connection guards cover both formats. The exporter performs no network request and never enumerates other accounts or sources.

## Versioned, checksummed binary container

`family-original-work-v6.ftwork` is a preservation container. Its byte layout is the UTF-8 literal `FAMILY-ORIGINAL-WORK-V6` followed by LF; four bytes of unsigned big-endian manifest length; that many UTF-8 JSON manifest bytes; then consecutive raw binary segments. The manifest has `format: family.original-work.v6`, a SHA-256 and an exact JSON `payload` string. The checksum covers the UTF-8 payload bytes. The payload retains the database, source owner, capture metadata, counts and graph, plus `automatic_replay:false` and `binary_encoding:segments.v1`.

Graph binary nodes retain their kind, length, MIME type and File name/last-modified metadata where applicable. Each binds an ordered zero-based segment index, exact byte length and SHA-256. An independent reader verifies the manifest hash, every segment, total binary bytes, exact end-of-file, graph identity, sparse slots, undefined, dates, ArrayBuffers and unknown fields. Changing a segment, manifest, length or trailing bytes cannot verify as the original package. This is integrity checking, not encryption, a signature, an application restore feature or command admission.

The export reuses immutable Blob parts and hashes/scans1MiB slices; it does not materialize whole-file buffers or base64 strings for large Blobs. ArrayBuffers are copied to obtain an immutable snapshot within the binary bound. The binary cap is272MiB: the existing256MiB upload allowance plus the earlier16MiB import allowance. Graph/manifest metadata remains bounded to32MiB,100000 nodes, depth100 and5000 snapshot rows. The exact framed total has an additional fixed64-byte allowance. Oversized or unsupported work is refused in full, with no truncation, partial download, database update or original removal. Browser storage, allocation or download failures may still refuse the operation; no device-memory or successful-save guarantee is inferred from handing a Blob to the browser.

Credential-shaped metadata remains checked without redaction. Binary checks use streaming UTF-8 decoding and constant cross-chunk recognizer state, including mixed-case markers, split tokens, overlapping URL candidates and arbitrarily long JWT/userinfo candidates. Every read and final handoff rechecks the captured source/account/session. Successful export does not clear or acknowledge local history.

## Complete original history

Original-command archive v12 remains at key-4. For compatibility it is exported under the established `booking_creation_terminal_originals` payload field; this includes all domains, including Files selection receipts and their refused items. Key-2 remains the separate packing terminal archive under `settled_originals`. No journal is moved, merged, normalized or rewritten. Unknown future archives and fields remain opaque preservation data, without permission to replay them. Generic queue and recovery admission code is unchanged.

## Qualification and limits

166 focused client tests in9 files pass without skips. They include a real50MiB retained upload and1000 complete v12 partial-result entries after Trip eviction, refused Clear cache, logout and reopen; all exact metadata/history and source bytes survive. A separate test fills the actual256MiB journal with six registered/confirmed originals, refuses the next byte without pruning, and independently verifies all six exported segments. Existing64-original admission checks remain in the selection. Large legacy imports and metadata-plus-small-binary fallback are also verified.

Tests cover interrupted reads, same-account session replacement, source replacement, account close after preparation, failed browser download, unknown future generations, oversized metadata/binaries/rows, independent SHA-256, cross-boundary credential shapes and damaged/truncated/appended packages. The production reader/restore path is not used by the independent format verifier. Existing upload, cohort, retained-recovery, selection contracts and archive compatibility checks remain passing.

Full client TypeScript passes. Lint has zero errors and zero additional warnings against B03c3. All66 source contracts pass. The source checkpoint retains every new client/test/helper byte; all1052 private-backend exclusion rows, eight pending migration files, dependencies and the frozen production artifact remain unchanged. The consumed240 packet continues to refuse newer migrations. Exact input hashes and a separate source-export verification are retained locally. No containers, hosted credentials, private media capture or external-drive write were needed.

These checks use source-owned `fake-indexeddb` fixtures and Node Blob/File APIs under Vitest. They do not replace B03d's built-website desktop/phone acceptance, real-service full-flow checks or a superseding release packet. TREK v5.2.2 remains deferred. No outside-chat action is needed for B03d local qualification.
