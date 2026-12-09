# Planning-copy history exports — B04e local checkpoint

Schema292 adds preserve-only export12 (`family.financial-export.v11`) for the
planning-aware copy protocol. The separate `costs.planning_copy` rollout remains
disabled by default. This checkpoint changes local source only. TREK v5.2.2 stays
deferred; B04e remains in progress.

## Evidence and privacy

The existing authenticated export worker and private Storage download path carry
the new format. The request wrapper requires the existing current Family export
manager, linked Person, private AAL2 session and FX API admission. Planning and copy
write gates do not prevent inspecting retained export evidence. Requester and
Person ownership are checked together; sharing a Person identifier does not grant
another account's originals. Another manager cannot obtain a download link for a
job they did not request. New authorization refuses a revoked session. A signed
URL already issued remains valid until its existing expiry.

Original commands, recorded sign-ins and complete saved results are exported only
to their original requester. Family exports also retain published, scope-free copy
business: observed source money/FX and counts, exact acknowledgements and fresh
unallocated destination provenance. These projections contain no other author's
Auth user, sign-in, permission flags or executable command. The reader validates
published business directly; it never manufactures an authenticated scope to make
foreign evidence pass an owned-command parser.

Eight explicit projections retain originals/results, count origins, published
copy effects, visible frozen Direct/governance/resolution links and historical
People. Foreign cancelled/private originals and their lineage IDs/counts remain
hidden. Source history hashes seal the opaque observed set; visible lineage counts
bind the disclosed projection, not a claim to disclose every private source row.
Pending proposal references and published decisions keep their existing privacy
rules. Decisions created after copying do not enter the frozen resolution list.
The format is preservation evidence, not a replayable database backup or a signed
attestation of external file authenticity.

An opaque unique copy identity is separate from the existing account/operation
key. Existing RPC command and acknowledgement bytes are unchanged. Existing copies
are backfilled, including empty copies with no expense origins. The new export
includes their otherwise omitted legacy receipt. Older completed artifacts retain
their exact bytes; new older-generation requests refuse to drop copy history.
Generation locks prevent a new copy racing an older queued export. Format12 jobs
and new copy commands may coexist; the existing builder captures a consistent
snapshot.

## Historical integrity and validation

The source financial snapshot can outlive its expense rows. A normalized immutable
copy/Family/Person junction pins historical creators and allocation participants,
including People not otherwise retained by a planning journal. Indexed foreign
keys prevent deleting or moving those People after source expenses and traveler
links are removed. Backfill fails atomically if a referenced historical Person is
missing or belongs to another Family. It never invents a replacement Person.
Private tables have forced RLS and closed grants. New private helpers are invokers;
only the narrow authenticated request wrapper uses the existing definer boundary.

The standalone reader owns a format11 validation view for preceding financial
rules, then validates the complete format12 copy graph and returns a frozen,
unchanged document. Receipt projection affects only that validation view. It checks
actual owned originals against stored results, money/FX/count mappings, exact
amounts, independent count clocks, People closure, original ownership, frozen
lineage and declared row counts. Its table inventory is closed. Deleted or edited
live expenses never replace historical source evidence. Unknown formats, missing
projections, conflicting receipts and extra Auth scope are refused. There is no
restore writer, automatic retry or native admission.

Unused rollback verifies function definitions/owners/grants, triggers,
constraints, indexes and the new identity column. Failure rolls back atomically.
An installation that backfilled existing copies, captured a new copy or requested
export12 is used and requires forward recovery. All predecessor migrations remain
unchanged.

All 44 owned service checks and 1,888 backend tests in 45 files passed. The
86 new export-reader tests also passed against actual service bytes; overlapping
runs are not additive. Both TypeScript checks, targeted formatting, 74 source
preservation checks and backend carryover passed. All 432 advisor entries,
including duplicates, are unchanged. Exact source hashes and owned-service cleanup
evidence are in the checkpoint receipt.

## Next

Implement explicit cancellation of an unseen original, retaining terminal evidence
without creating a destination. Then connect source-owned application journals,
cold recovery and ordinary copy/Persons/Days controls; finish remaining Costs
parity and localization. Whole-App desktop/phone flows, competing tabs,
interrupted publication and history/capacity qualification still precede paired
rollout. No website or native financial admission is added here. IndexedDB18,
archive19, queue2 and the 8 MiB original/result/export bounds stay unchanged.
