# Observed planning-copy source — B04e local checkpoints

The schema 290 checkpoint below is retained as history. The latest schema 298 removal-aware observation checkpoint is recorded at the end; copy execution remains closed.

Schema290 adds the exact financial/planning source context needed by the new
planning-aware copy command. It does not implement that command, create a
copy destination, replace the old-copy refusal or complete B04e. The default
`costs.planning` rollout stays disabled; TREK v5.2.2 remains deferred.

## Source and intended copy semantics

Preparation binds the actual current source account, Family, Person, Trip and
sign-in. It contains the complete exact-money/receipt/FX snapshot plus one planning
state for every live source expense. Unwritten counts retain revision0; cleared
counts retain their positive clock. No participant count is inferred from shares,
no historical price is converted through floating point and no new FX quote is
invented.

The explicit policy keeps future destination expenses fresh and unallocated,
retains FX as historical provenance, excludes receipt cloning, gives destination
planning its own clock and retains source history as lineage without replay.
Source approval/rejection is evidence about the source Trip. It must not become a
live decision or executable command on the destination. The future copy journal
must preserve the source's observed clocks and decision state separately from the
new destination clocks and author.

The source observation binds the Trip row/root revision, exact financial
collection generation and snapshot, planning states and raw planning-row
provenance, and current currency definitions used to qualify new budget amounts.
Changing current currency precision invalidates preparation without repricing the
historical source snapshot. The context concerns the financial/planning copy
slice; it does not certify every unrelated planner child relation for a whole-Trip
copy operation.

Two opaque history digests also bind all source Direct/governance originals,
People closures and terminal resolutions, including deleted-subject history.
Proposals, rejections, cancellations and no-op saves can change that history
without advancing the normal Trip revision. They therefore invalidate prior
preparation independently. No other author's Auth/session identifiers, raw command
body or private history row counts are returned by this observation. Digests are
opaque server observations, not signatures or independently verified proof of
an arbitrary imported source's authenticity.

The private helper hashes each canonical row before concatenating fixed-length
row digests in primary-key order. It avoids aggregating all private command bodies
in memory and refuses a complete history larger than20,000 journal/link/resolution
rows. The combined context is bounded to eight MiB; neither path paginates,
truncates or substitutes an older snapshot. Full production capacity qualification
remains outstanding.

## Authorization, locking and client preparation

The narrow authenticated RPC reuses live private AAL/session checks, current
Trip/Family access, Trip proposal authority, Costs proposal authority and the
existing FX/planning feature gates. Private helpers remain invokers with fixed
search paths and revoked execution. Installation metadata has forced RLS, closed
client privileges, immutable read-use/configuration history and drift-aware unused
rollback. No preceding routine body or grant changes.

The reader holds the existing Trip recovery gate, gathers the complete source
and rechecks its financial/history/currency/Trip observations and live authority
before returning. A future writer must acquire its actor/operation gate before
this Trip gate, recheck the exact captured source and publish every destination
row and lineage relation in one transaction. This read grants no permission to
execute a copy later.

The typed client owns and freezes preparation and validates exact scope,
financial/planning closure, counts, clocks, digests and policy. It fences source,
surface, account, Family, Person, Trip, session and lifetime before and after
asynchronous results and rejected I/O. A new read may invalidate a draft; it never
rebases it, enables writing, retries a command or becomes a queue entry. No raw
transport or default copy dispatcher is provided.

## Verification and next work

The owned fixture restores retained schema/static catalogs only, replays the
exact schema289 prefix and applies migration290. All business/Auth records are
new synthetic data. Actual GoTrue/TOTP and PostgREST exercise empty/unwritten and
cleared sources, exact money, independent history changes, changed current
currency definitions, source deletion, successor sign-in, disabled gates,
suspended membership and revoked sessions. A real reader and writer contend at
the Trip gate; the returned source must match one complete before/after state.
All 43 owned service checks and 1,724 backend tests in 43 files passed. The
69 new context/preparation tests also passed against actual API bytes; these
runs overlap and are not additive. Both TypeScript checks, targeted formatting,
74 source preservation checks and private backend carryover passed. Complete
advisor results, including duplicate entries, are unchanged. Exact source hashes
and owned-service cleanup evidence are recorded in the checkpoint receipt.

Next: implement the new versioned copy command, atomic destination count
initialization and explicit immutable source lineage; qualify original-command
recovery and the corresponding history-aware export format before replacing the
old-copy refusal. Then integrate application cold recovery and inline controls,
finish remaining Costs parity/localization and qualify the complete application,
competing tabs, interrupted publication and capacity before paired rollout.

IndexedDB 18, archive19, queue 2, existing copy dialects and the managed eight MiB
export bound remain unchanged. No source was published. Cloudflare and hosted
Supabase were neither inspected anew nor changed. The authenticated RPC boundary
follows the [Supabase function security guidance](https://supabase.com/docs/guides/database/functions).


## Removal-aware source — schema 298

Qualified code: `ea45ca948f3c7f3f82660d29ff41c18360ddb223`; source basis: `9b6a1c81938e33c3609dacc0c9283d198b591a65`. Migration `20261208110217` adds read-only context v2, an immutable bounded draft and a narrow authenticated reader. All 297 earlier migrations, predecessor routine bodies/owners/ACLs, old copy dialects, export14 and both removal-copy barriers remain unchanged. This checkpoint creates no copy original, destination, queue entry, website/native control or execution admission.

The old observation misses proposals, rejections, withdrawals and private cancellations that leave money, planning and Trip clocks unchanged. The new opaque removal-history digest binds every immutable removal/review original, outcome, effect, resolution, command-era People link and additional historical People link, including deleted subjects. It also changes the source digest. Auth/session bodies and private counts never leave the private helper. Source decisions remain lineage, without destination replay. These are opaque server observations, not client-recomputed signatures.

The function reuses the existing Trip recovery gate and checks exact source/history and current authority again before returning. Removal, review and cancellation writers take that same Trip gate. The actual reader/cancellation race returns one complete before-or-after source. No Family export lock is acquired ahead of the Trip lock. Existing private AAL2 session, membership, Trip proposer, Costs proposer and FX/planning requirements remain authoritative. Closing the separate removal write rollout does not erase source history. Successor scope cannot silently rebase an older draft.

The helper counts the combined preceding planning and new removal journal/link/resolution set before aggregating fixed-size per-row hashes in primary-key order. More than 20,000 retained rows is refused, and context/draft retain the 8 MiB limit. No truncation, pagination or fallback is introduced. Full extreme-history/capacity acceptance remains outstanding; the SQL row-count boundary was not exercised with 20,001 actual retained rows. Existing indexed Trip/original and junction keys serve the history lookups; no redundant index or business JSON cache is added.

Private installation metadata has forced RLS, closed application privileges and immutable read-use/catalog history. The guarded unused reverse verifies routine bodies/owners/ACLs, triggers, constraints, indexes, RLS and policies. Forward and unused-reverse failure injection are atomic. Used observations require forward recovery. The new metadata table records installation provenance only; normalized atomic business lineage capture is the next contract.

The typed reader owns and freezes v2 preparation. A separate compatibility view reuses preceding money/planning validators without changing the returned source, opaque hashes, scope or admission. Old parsers reject v2; a changed history invalidates an original rather than overwriting it. Source, surface, user, Family, Person, Trip, sign-in and host lifetime are fenced across awaited success/failure. The SDK adapter exposes one fixed read route, with no writer, retry, raw-table or predecessor fallback.

Passed: 46 actual local Auth/TOTP/PostgREST, SQL integrity/rollback and SDK checks; 505 selected backend regressions including 61 new reader/transport cases; five migration-replay tests; 27 source-component tests; both TypeScript checks, targeted formatting, zero-warning SDK-test lint and carryover verification. The 45 context cases also ran against actual API bytes within service qualification; overlapping and superseded runs are not added. Complete advisor findings, including duplicates, match the schema 297 multiset. Revoked server sessions and suspended membership refuse reads. The old writer still refuses without a partial destination. Earlier test lint/type failures are not counted as passes. No compiled whole-App, UI/native or new browser acceptance is claimed.

Final owned services were retired, temporary session configuration removed and pre-existing Docker resources retained. Private checkpoint: `/Users/Misael/.codex/worktrees/family-site-worker-b-20261118/FamilyTravelSite-trek-5.1.4/fx-export-preservation-ax843i65/removal-copy-context298-fkjskel_/qualified-final`. Earlier checkpoint material remains preserved. No external backup drive was written. Local schema 298 has 46 pending financial migrations relative to recorded hosted 252, not newly inspected. All 1410 earlier private exclusion entries remain exact; four private migration/reverse/inventory/qualifier paths bring the inventory to 1414. Reader/SDK, golden synthetic fixture and unit/live test sources remain retained website component source. Carryover remains 120 imports, 21 audited revisions, 99 original baselines, 21 patches and 110 additions. Full current source/distribution review remains pending. IndexedDB 18, archive 23 and queue 2 stay unchanged. Nothing was published, deployed or changed in hosted Supabase.

Next: Implement a new v2 copy original and atomic normalized removal-lineage capture using context v2. Retain source removal/review originals, outcomes, effects, resolutions and People links without replaying source decisions or exposing foreign Auth/session bodies. Qualify the corresponding managed export and command recovery before opening the existing copy barriers; old commands must not silently acquire or omit new lineage. Then integrate the durable removal/review journal into the authenticated repository workspace and UI, finish remaining Costs decisions and exact whole-App desktop/phone acceptance with real services, competing tabs, cold recovery and capacity boundaries under the unchanged 8 MiB cap. Refresh full current source/distribution review before paired rollout. Local schema 298 has 46 pending financial migrations relative to last recorded hosted 252, not newly inspected. Archive23, IndexedDB 18 and queue 2 remain unchanged. Normal/native admission remains disabled; historical costs294-v1 App checks do not qualify this checkpoint. TREK v5.2.2 remains deferred.
