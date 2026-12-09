# Planning export history — B04e local checkpoint

Schema289 introduces managed export schema11 (`family.financial-export.v10`) and
its preserve-only planning policy. This is a local checkpoint, with the existing
`costs.planning` rollout still disabled by default. It does not complete B04e or
enable ordinary website/native controls. TREK v5.2.2 remains deferred.

## Complete snapshot and privacy

The versioned serializer extends the preceding exact financial export without
rewriting its ten formats. Its ten planning projections retain live count rows,
including cleared counts and their positive revisions, requester-owned Direct and
governance originals, published Direct effects, safe proposal references,
normalized terminal resolutions, approved scope-free business and exact referenced
People. Historical expense UUIDs survive subject deletion; only live count rows
are removed with the expense. Currency amounts and all preceding financial graphs
retain their exact string representation.

Complete originals require both the actual Auth user and Family Person to match
the export requester. Published effects and proposal headers carry a boolean
`requester_owned` derived from those two identities; the reader does not infer Auth
ownership from a Person identifier. Other authors' Auth/session identifiers,
permission flags and unpublished proposal bodies are omitted. Rejected/withdrawn
proposals expose safe references, referenced business People and terminal decisions,
without exporting their unpublished business. Approved business is published data.
The requester retains their own cancelled/unreviewed originals as private evidence.

Existing current-session/private-assurance and Family export-manager authorization
remain in force. Existing financial export listing/download authorization already
binds the original requester user and Person, so another export manager cannot
obtain this private artifact. The Edge worker and download source are unchanged.
A revoked session cannot issue a new signed URL. An already-issued Storage signed
URL remains a bearer capability until its expiry; logout is not claimed to revoke
it. See [Supabase Storage access control](https://supabase.com/docs/guides/storage/security/access-control).

## Reader, generations and copy safety

The new reader owns its input and validates every planning table, row count,
requester-bound command, published effect, proposal/decision relationship and
People closure. It validates the preceding financial graph using a separate owned
version10 compatibility view, while returning the complete, frozen version11
snapshot. The old reader still refuses unknown formats. Historical formats and
existing completed artifacts retain their bytes. The reader is preserve-only:
there is no executable restore, replay, authorization or command dispatcher.
Opaque server digests are syntax/binding evidence, not an independent signature
or proof that an arbitrary imported document came from the server.

The shared Family generation lock prevents new older exports from omitting
planning rows/history. Older queued/processing exports block first retained
planning operations; version11 jobs can coexist with complete planning writes.
Snapshot generation remains one stable database snapshot, bounded to eight MiB.
No live currency rate lookup or lossy numeric conversion is introduced.

Older copy engines now refuse publication if the source has planning rows or
retained Direct/governance history. The refusal occurs inside the original copy
transaction and rolls back its destination. Existing receipts still recover
unchanged. **A planning-aware copy protocol is not implemented by this guard.** It
remains the next delivery unit and must preserve observed source basis and history
with explicit destination provenance, instead of silently dropping them.

Only the export builder and two temporary export-barrier routine bodies change.
The narrow new authenticated request wrapper reuses existing export/FX admission;
closing the planning write gate does not prevent data export. Private helpers are
invokers with fixed search paths and revoked execution. Installation metadata has
forced RLS, closed grants and immutable use/configuration history. Unused rollback
compares exact routine bodies/authorities and triggers; used exports require forward
recovery. No client grant or definer helper is added to bypass a permission failure.

## Verification and remaining work

Verification uses a fresh schema288 prefix restored from retained schema and static
catalogs only, followed by migration289. All Auth and business data are new synthetic
fixtures on nonce-owned local services. Actual GoTrue/TOTP, PostgREST, existing Edge
export workers and private Storage exercise requester-specific downloads and
preserved historical artifacts. SDK tests read the actual downloaded documents and
mutate graph relationships, private ownership, money, counts and decision evidence.
All 46 owned service checks and 1,655 backend tests in 42 files passed. The 63
new reader tests also passed against actual worker/Storage bytes; these runs
overlap and are not additive. Both TypeScript checks, targeted formatting,
74 source preservation checks and backend carryover passed. Complete advisor
results (including duplicates) are unchanged. Source hashes and cleanup evidence
are recorded in checkpoint evidence.

Planning-aware copy, source-owned application cold recovery, inline Persons/Days
controls, remaining Costs parity/localization and whole-application qualification
remain. IndexedDB18, archive19, queue2 and the eight MiB bound are unchanged.
Production admission, source publication and paired hosted rollout remain false;
Cloudflare and hosted Supabase were neither inspected anew nor changed here.
