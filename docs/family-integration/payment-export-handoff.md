# B04d3 — lossless published-payment export prerequisite

This checkpoint adds managed format6 (`family.financial-export.v5`) for exact
published payment state. It precedes retained payment commands. It does not
complete B04d3, enable ordinary/native payment controls, change production, or
qualify the compiled website. TREK v5.2.2 remains deferred.

## Canonical relational state

Migration `20261207122732_family_lossless_payment_exports.sql` extends the managed
export protocol, not the payment ledger. The canonical source remains
`public.trip_expense_settlements` from schema279. Its exact 21-column projection
includes immutable identity/recording origin, source amount and exponent, bigint
minor units, row revision, actual civil payment date, note and frozen FX evidence.
Numeric amounts, rates, revisions and minor units cross JSON as text; timestamps
use UTC with six fractional digits. Unknown legacy precision, FX target and date
remain unknown, including observed legacy non-finite rate text. No current catalog
value or recording timestamp fills historical gaps.

The same snapshot includes private per-Trip payment generation records, including
clocks surviving deletion of the last payment. Only immutable provider quotes
referenced by exported payment or existing expense evidence join the existing
quote collection. No second payment ledger or duplicate exported payment-state
collection is introduced. Archived/removed participant identities remain available
for history. Existing expense originals, receipt/bundle evidence, deletion/copy
provenance and requester privacy retain their established version5 contracts.

The sole new table is a private installation/rollback receipt. It has RLS and no
application grants. The only predecessor routine body changed is the managed
builder. Older request routines, Auth/Storage rules, payment write restrictions,
legacy settle RPC closure and export worker/download code remain unchanged.

## Explicit request and original-byte download

`request_family_payment_export_v1` explicitly requests format6 under the existing
current signed-session/MFA, Family export-manager, linked Person and Costs FX
qualification checks. An active older export conflicts; there is no fallback or
reinterpretation of an older job. The browser adapter is available only through
the existing local qualification gate. Normal AdminPage request wiring and full
Costs product acceptance remain in B04e; native/offline requests stay closed.

The unchanged compiled Edge worker builds and uploads the managed artifact. The
existing requester-only signer checks current authorization, then issues a
short-lived private Storage URL. The browser delivers original bytes only after
saved size and SHA-256 checks for both formats5 and6. Downloading an existing job
does not request a new export or require the current FX request gate. A retired
Family/source/session cannot deliver a delayed result. Already-issued signed URLs
remain bearer capabilities until expiry; sign-out does not revoke those URLs.

Retained versions1–5 and their stored artifacts remain readable under their
original contracts. New payment evidence continues to refuse older serializers
rather than silently omit fields. Format6 is an explicit new snapshot version.

## Preservation and future commands

The envelope binds `family.payment-export-policy.v1`, mode `preserve_only`,
`payment_command_history: not_installed`, and `replay_allowed: false`. The strict
reader validates exact payment shapes, own-Family Person/Trip closure, source
precision, bigint values, date/note, generations and matching quote evidence.
The result is deeply immutable data; it provides no restore, submit or authority.
This is published-state preservation, not a payment command journal.

Before admitting retained payment commands, add their complete versioned
original-operation/outcome/proposal/correction provenance and matching export
closure. Change the explicit policy/version rather than claiming this snapshot
contains command history that does not yet exist. Then qualify observed
individual/quick/settle-all operations, atomic current-summary settlement,
permissions/concurrency and cold lost-reply recovery. Full B04d3/B04e acceptance
and paired deployment remain outstanding. IDB/archive18 and queue schema2 do not
change in this checkpoint.

## Qualification and rollback

The permanent local driver `supabase/tests/payment_exports280_qualification.py`
restores only schema/static metadata and creates synthetic actors, GoTrue/TOTP
sessions and data on nonce-owned services. It uses actual PostgREST, compiled
export Edge functions, a private Storage upload/signed download and the strict
SDK reader against the original downloaded bytes. Payment seeds are owner SQL
fixture writes; they do not establish application payment write admission.

All 52 database/service/rollback checks passed. The strict reader passed 33 tests
against actual managed download bytes. Focused regression passed 336 tests in eight
files; 40 client request/download tests, both TypeScript checks, carryover and
74 source checks passed. Security advisors remain unchanged, including the inherited
synthetic pg_cron placement warning. Owned services were retired; all preexisting
containers remain preserved. The committed fixture is synthetic generated export
data; private credentials and signing URLs are excluded.

The unused280 reverse checks the exact migration predecessor, installed routine
hashes/owners/ACLs, private installation authority and absence of retained
format6 jobs/use. It restores the prior builder and removes only this unused
installation. Dependencies refuse removal rather than cascade. Used format6 jobs
and artifacts require forward recovery. Failed forwards/reverses leave the prior
state intact. Prior migrations remain byte-identical.
