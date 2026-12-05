# B02g1 — booking import source fidelity

Local qualification on 2026-12-04. Code commit `4e0979cd4bdf994646af0c116e8de95001206333`. This completes the parser/preview and asynchronous ownership prerequisite; full import creation remains unfinished and disabled.

The parser previously replaced source offsets with UTC, invented midnight for date-only input and dropped seconds, quoted prices and lodging facts before review. It also treated pass expiration as a booking start. The corrected path preserves these source facts, keeps unknown values unknown and requests review instead of choosing a time zone or currency.

Parsing and polling now capture repository actor/source ownership before asynchronous permission and file reads. A delayed result cannot publish after that context changes. Cold recovery checks stable task identity, so an ordinary progress update does not invalidate retained files.

Validation: 33 backend tests and 59 client tests passed (92 total), including actual document/ZIP extraction, extractor-to-review projection, repository source switching and the existing IndexedDB/session/modal cases. Both TypeScript checks and targeted client lint passed. The initial default-heap client check exhausted V8 memory; the bounded 8 GiB rerun passed. All 66 existing source-contract checks passed. [Evidence](evidence/trek-521/b02g1-import-source-fidelity.json) records the exact scope and log hashes.

No database migration, Edge update, build or deployment was performed. Production remains Cloudflare `1baab22c-54df-4b6c-9c7a-2d2caa45b54a`, schema 240, public source `source-20261204-cfab67c`. Family import UI/capability and automated writer gates remain disabled; this evidence does not authorize import writes.

Next is B02g2: durable source-document identity and per-item review/original intent, bound to actor/source/Trip, followed by qualified native save and recovery. File, cost and requested companion outcomes must be explicit; B02h/B03/B04 dependencies cannot be silently omitted. Unconfigured AI/providers remain unavailable. Transport Propose and other general governance contexts remain later B02g work. TREK v5.2.2 remains deferred.
