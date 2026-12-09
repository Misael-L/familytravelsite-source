# B04c2b–B04c2c3c2b — receipt originals, recovery and portability

The receipt server primitives, selected submit workspace, ordinary planner/startup
recovery and complete current v2 publication are locally qualified. Schema263 server
portability and its SDK/host integration are also locally qualified. B04c2c3c1
removes unsafe legacy receipt compensation and holds unconfirmed mounted forms.
B04c2c3c2a adds the closed schema264 atomic expense/receipt command and strict SDK
data readers. B04c2c3c2b now has authenticated transport, a v16 local journal,
registered-file submission, complete-current publication and ordinary startup
recovery. Its pre-upload admission and atomic local receipt selection are now
qualified. Explicit retained-upload registration and partial recovery are now
locally qualified as well. One financial original is now bound to each receipt
selection after current Files/lifecycle qualification. Bound submission/outcome
recovery, complete current publication and derived selection closure are now locally
qualified, including cold financial-original startup recovery. Local unbound-draft
startup inspection and explicit withdrawal are now qualified with protected original
bytes and a separate local decision. Explicit cold-start upload continuation and
one-original preparation are now locally qualified, with a separate later submission
action and read-only startup/export support. The selected new-expense form now connects
the guarded desktop/phone entry points to that workflow. Versioned format4 managed
exports and their strict SDK reader are now locally qualified. Continue with actual-service/
browser qualification and the exact combined artifact. B04c2c3c2 and B04c2c3c remain incomplete.
Native financial dispatch remains closed; the ordinary Costs editor and full
product acceptance still require B04e.
Full B04c2, recorded FX, payments, the ordinary Costs editor and the paired
production release remain unfinished. TREK v5.2.2 remains deferred.

## One financial journal

Receipt-only attach/detach originals and their separate reviewer originals use
the existing immutable financial intent/resolution journal and its per-user
operation-ID lock. There is no second expense representation. The new dialects
are `family.expense-receipt-command.v1` and
`family.expense-receipt-review.v1`; existing money originals retain their v1
validators and receipts. Narrow trigger dispatch selects the declared dialect.

The new server entry points derive the already qualified financial save,
outcome, reviewer, review-outcome and proposal algorithms, with receipt-specific
validators, observations, persistence and acknowledgements. Exact originals are
never rebuilt from current state. A successor session may inspect or cancel its
own old original; it cannot dispatch that original under a new session.

An observation binds the Trip and expense generations, exact financial hash,
complete current receipt hash, file lifecycle hash, other pending financial
originals and the exact prior link/timestamp. Attach/detach may change only the
target association. The journal binding reconstructs the before-link set and
checks that financial amounts, recorded rates, participants, bookings and all
other financial facts remain unchanged. No-op requests have explicit unchanged
acknowledgements. The complete v2 read remains the published-state read.

Both current Costs authority and current Files metadata authority are required.
The fixture explicitly delegates a catalog-supported Files scope for its cost
proposer; production defaults are not broadened. Approval uses the current
reviewer's Direct authority and checks the author's current active identity
without impersonating the author's old session. Rejection and author withdrawal
remain distinct resolutions; cancelling a reviewer original does not withdraw
the author's business proposal.

## Retained pending files

`receipt_proposal_file_holds_v1` is a normalized live retention junction from an
unresolved original to its same-Trip expense and registered file. It is created
with the accepted proposal and removed only by an explicit resolution. The file
and expense FKs restrict deletion. File Trash/path/size changes and Storage
cleanup revalidation also honor pending holds, including before a published
receipt link exists. Star and description changes keep their existing meaning.

Every new hold refuses an already trashed, queued or deletion-barrier file,
including no-op detach proposals. Failure rolls back both the journal insert
and the hold. An approved attachment replaces its pending hold with the
published association; rejection or withdrawal releases only the pending hold.
Historical originals retain scalar identities after those endpoints eventually
become eligible for their own explicit lifecycle operations.

The deferred graph constraint verifies that unresolved receipt proposals and
live holds correspond exactly. Its fixed, no-argument private trigger runs as
the table owner because COMMIT occurs after an RPC definer returns to the REST
role. It is not an application mutation API. The SQL suite explicitly switches
to `authenticated` before forcing deferred checks.

## SDK and compatibility

The SDK captures frozen source-bound originals, validates exact contexts and
acknowledgements, and fences source/account/session/Trip changes for successful
and failed replies. Dispatch requires a qualified context; normal server flags
remain false. Serializing an original and inspecting it through a fresh client
does not reconstruct a context, repeat the save or delete an upload. Reviewer
originals retain the exact proposal hash and reviewer identity separately.

Legacy financial review endpoints refuse receipt proposals. A legacy queue
refuses visible receipt work instead of mislabeling it; the new receipt queue
uses its declared protocol. Legacy financial exports refuse a Family containing
new receipt-original history until the versioned archive integration is ready.
Existing no-receipt financial behavior and the 260/261 contracts are regression
checked. Existing functions retain their owner and ACL.

## Authenticated transport and client journal — B04c2c1

`receiptRpc.ts` maps the seven exact receipt wrappers without legacy tables or
fallbacks. It freezes request arguments before authentication and checks the
current source, browser client and sign-in before and after both successful and
failed replies. The original sign-in is required for dispatch. A successor
session may inspect/cancel its own original; SQL remains the authority for
current Auth/MFA and both Costs and Files permissions. No token is persisted.

The source/account-owned Dexie preservation journal advances to v15 when receipt
commands or reviews are recorded. Its two new domains retain exact original rows,
row hashes and independently typed proofs. Legacy journal representations stay
unchanged when receipts are absent. The exact frozen v14 parser preserves v15 as
opaque pending work and refuses to rewrite it. Operation identities remain unique
across all domains; receipt cancellation proofs are not accepted as historical
expense cancellation records.

`ReceiptRecoverySession` can only inspect or explicitly cancel an existing retained
row. It uses the established cross-tab queue lock, source/account/session/Trip
fences and atomic before/after journal comparison. A cancellation marker is
preserved before its request; unknown or lost replies keep the original intact.
Terminal proofs cannot regress, and a pending withdrawal retains its known
proposal acknowledgement until the server resolves it. Reviewer cancellation
never decides or withdraws the author's proposal. Generic queue flushing cannot
replay receipt paths. The receipt queue has no unproved acknowledgement-delete
method, and recovery has no save, preview publication or upload-cleanup effect.

A confirmed outcome returns `read_current_required: true`. It certifies original
acceptance rather than current expense state or permission. At B04c2c1 the ordinary editor
and startup discovery were not wired to this diagnostic-only module. Admission additionally
requires the existing local expense qualification plus the explicit local receipt
recovery setting; no hosted grants or normal controls were opened.

Local validation covers 417 client tests and 142 SDK/transport tests, including the
previous actual synthetic SQL wire. The new 24 recovery cases use Dexie with
modeled IndexedDB, Auth responses and Web Locks; database reopen and new-session
recovery are not a real browser restart or real GoTrue/PostgREST/Storage test.
Both TypeScript checks, 49 source-boundary checks and targeted lint also pass.

## Selected workspace and complete current publication — B04c2c2

`authenticatedReceiptWorkspace.ts` adds the observed author/reviewer surface to
its existing selected expense owner. Source, account, current Auth session,
private database session and selected published Trip must remain current.
Contexts and proposal details are captured independently; a prepared operation
cannot be replaced with different bytes. The owning planner port holds its
publication boundary before retaining and sending an original. Native server
admission is still required before retaining a new submit; it remains false.

`ReceiptCommandSession` is the complete retained runtime. It preserves the exact
v15 receipt originals, serializes competing tabs through the existing Web Lock,
and makes submit, explicit original retry, inspection and cancellation distinct.
An unknown response never silently repeats a save or review. A successor sign-in
may inspect or cancel its original but cannot dispatch it. A pending author
withdrawal remains a held planner problem; cancelling a reviewer attempt leaves
the author's proposal available for a separate explicit decision.

`plannerReceiptRecovery.ts` wires exact same-Trip originals and pending receipt
journal entries into ordinary planner startup discovery. Generic queue flushing
still cannot replay those protocols. Discovery holds readiness and requires an
explicit check/retry/cancel action. The original row and proof remain retained
until a complete current publication succeeds; unrelated local work or changed
source/account/session/Trip contexts refuse publication.

The receipt-qualified cohort reads `get_family_expense_snapshot_v2`, the complete
v8 planner and the current Files workspace. Every projected receipt must resolve
to a live same-Trip file and the internal guarded file-open URL. The complete
publisher checks financial generations, receipt associations and their native
metadata together. It does not substitute an acknowledgement for current state,
fall back to v1, retain a second financial representation or delete an upload.
Existing money author/reviewer recovery uses the same v2 current publisher when
the receipt profile is active, without changing historical original dialects.
Saved offline receipt cohorts and ordinary Costs UI acceptance remain later work.

The owned local schema262 rehearsal uses real GoTrue/TOTP, PostgREST and private
Storage with synthetic actors, Trips and PDF bytes. Its actual composed planner
modules run in Chromium desktop and phone profiles with real IndexedDB and Web
Locks, cold reload, competing tabs, lost replies, approval/rejection/withdrawal,
review cancellation and source/account/session/Trip drift. All 76 browser checks
pass with no uncaught errors. Normal App UI is not mounted in this harness.
Native submit admission stays closed: the fixture explicitly retains the exact
original before a raw real RPC commit to model a lost reply; it never changes an
admission response, routine body or production permission. The modeled local
runtime tests separately qualify dispatch with supplied admitted contexts.

Both synthetic users are globally signed out with zero sessions; all temporary
named grants, routine definitions and owners match the fixture baseline. Owned
Node/Chromium processes, containers and network are removed. Earlier failed
fixture attempts remain unpromoted and their owned resources were also removed.
The final source manifest remained unchanged throughout the successful rehearsal.
Evidence is in `evidence/trek-521/b04c2c2-receipt-planner-recovery.json`.

## Qualified backend portability — B04c2c3a

The receipt completion work is now split into ordered server contracts
(B04c2c3a), SDK/host readers and file controls (B04c2c3b), and durable compound
upload/save plus actual-service/browser qualification (B04c2c3c). These are parts
of the existing B04c2c3 scope. They do not admit ordinary Costs editing.

Schema263 removes only the receipt guard from the existing budget-template copy
helper. The confirmation already excludes Files/photos and resets splits and
payments. A receipt-bearing source may therefore copy its exact planning prices
into new unallocated budgets, with immutable copy provenance. Source receipts,
registered files, Storage bytes, journal originals and live proposal holds stay
on their source Trip; no file ID is reused across Trips. The existing copy
operation receipt still recovers the same destination after a lost reply.

New managed jobs declare `schema_version: 3` and
`financial_format: family.financial-export.v2`. Their stable builder preserves
exact monetary strings and adds current `trip_expense_receipts` plus the
requester's own `receipt_proposal_file_holds_v1`. The existing requester-owned
journal export now includes receipt author and reviewer dialects. Another
author's original is still private; a review retains its redacted parent target
and hash. These are JSON data exports with the existing `file_inventory` metadata,
not downloads of receipt bytes or signed Storage URLs. Retained format1 output
and format2 no-receipt serialization keep their prior contracts. Format2 continues
to refuse receipt evidence instead of silently dropping it.

The closed `get_family_trip_file_retention_v1` read wraps the unchanged lifecycle
v1 context and hash. It adds only `published_receipt` and
`pending_receipt_proposal` booleans. Either hold disables Trash and purge;
restore still requires the current lifecycle admission. It reveals no proposal
ID, other author, expense amount or private original. The existing Trip recovery
lease protects the observation, and the normalized receipt/proposal FKs and
cleanup guards continue to enforce actual retention. Historical lifecycle
commands and their observation hashes are not reinterpreted.

The new helper and retention read receive no application grants. Existing
routine owners/ACLs remain unchanged. The install receipt pins exact predecessor
and installed routine definitions. Accepted copies and format3 jobs mark the
generation used; an unused rollback also checks retained jobs, grants, dependencies,
table authority and the exact migration head before restoring schema262.

At the end of B04c2c3a the SDK intentionally refused format3. B04c2c3b adds its
strict reader, selected file-retention preflight and local recovery-file
portability, as described below. Do not apply schema263 to the hosted project
before the paired client and full receipt flow are accepted. Compound upload/save
and actual-service/browser acceptance remain B04c2c3c.

The owned offline full-data rehearsal passes 50 new SQL checks and 143 existing
financial/receipt command regressions. It preserves all original columns and
row multiplicity across 321 projections and 306,109 rows, plus roles, sequences,
configuration and backup verification. Injected migration failure is atomic;
unused rollback restores exact schema262 routines and authority. Used, granted,
dependent, later-generation and retained-format3-job rollbacks refuse. All test
records and modeled sessions roll back, the temporary RAM database is removed,
and all 49 source-boundary tests pass. This is server-only evidence, not actual
GoTrue/Storage HTTP or browser qualification of schema263. See
`evidence/trek-521/b04c2c3a-receipt-portability.json`.

## SDK and host portability — B04c2c3b

The canonical managed-export reader accepts schema3 / financial v2 and preserves
the complete frozen snapshot. Current receipt associations must join a live
same-Trip expense and inventory file. Live holds must match the requester's own
unresolved receipt proposals exactly. Author acknowledgements bind to their
original command; reviewer history validates its typed result and redacted parent
reference without reconstructing another author's private original. Historical
outcomes remain distinct from the current graph and confer no current authority.
Malformed, duplicate, foreign or inconsistent evidence refuses the whole read.
The exact synthetic schema263 SQL wire is committed unchanged as a test fixture.
Version1 remains readable, version2 keeps its exact-money reader and refuses
receipt extensions. Version2 reports absent receipt evidence as null. No reader
returns Storage bytes, signs URLs, replays an operation or deletes a file.

The file selection owner checks the minimal financial retention envelope only
for selected files, before preparing an action and again before retaining it
after confirmation. The original v1 lifecycle context must still match exactly;
no newer hash or permission is grafted into an old command. Published or pending
receipt holds produce a specific refusal before queue retention. Source, account,
session and Trip fences apply to both successful and failed reads. No per-grid
file fan-out is added. The SDK request filter accepts only the exact local
receipt qualification and exact Trip/file UUID arguments for the new read.
Existing normal Files admission and SQL authority remain unchanged.

`family.receipt-recovery.v1` is an explicitly separate recovery-file format. Both
author and reviewer domains preserve exact v15 originals, hashes, proofs and
pending cancellation markers. Export and restore require the verified
source/account-owned private database, matching Family/person/Trip and current
owner fences. A successor session may preserve an old original without rewriting
its sign-in. Restore compares the complete queue and metadata atomically, refuses
live-work/cross-domain collisions and conflicting proof, and writes only the
combined journal metadata. It inserts no executable queue row and performs no
upload, replay or cleanup. Quota failure preserves the recovery file for an exact
retry. The shared lossless codec preserves the existing expense recovery v1
bytes and validation; the old format is not repurposed for receipt entries.

Validation passes 1,008 client tests across 32 files and 162 SDK tests across six
files, both TypeScript checks, targeted lint without warnings, 49 source-boundary
tests and canonical carryover verification. Recovery tests use the actual
source/account-owned Dexie bank with modeled IndexedDB/Auth/transport. An isolated
Chromium/esbuild run compiles and loads the actual planner modules with non-local
requests blocked; its browser and server close successfully. This is a module
load check, not normal App UI or real-service receipt qualification. The prior
193 schema263 SQL checks remain predecessor server evidence, not new client SQL
checks. No migration, grant, native financial admission or hosted change is added.
See `evidence/trek-521/b04c2c3b-receipt-portability-client.json`.

## Unconfirmed form results — B04c2c3c1

The shared desktop/phone expense form previously sent uploaded files to Trash
and permanent deletion whenever the upload loop or expense save threw. A lost
response can follow a successful registration or expense commit. That exception
therefore cannot authorize compensating deletion. The helper no longer exposes
that cleanup path. Every selected upload must return a confirmed file identity
before the expense save is sent; missing identities cannot silently produce a
partial receipt list. Known IDs and the original cause remain diagnostic data.

Both form shells now hold an unconfirmed result with a persistent explanation
and disabled Save, including after picked files are removed. A synchronous
intent latch prevents duplicate clicks before React rerenders, and a confirmed
result cannot be resent if its close callback fails. The phone also withholds its
in-form Delete while saving or held. Existing receipt files and any independent
retained upload originals are preserved. There is no automatic resend, upload
compensation or new current-permission claim.

This is a bounded prerequisite, not durable compound recovery. The mounted-form
latch does not survive unmount or a browser restart. Unknown uploaded IDs may be
unavailable, and known IDs alone cannot prove ownership or cleanup eligibility.
The full durable workflow must reconcile authoritative originals before any
explicit lifecycle action. Existing receipt commands require a published expense;
they cannot represent receipt-bearing new-expense proposals by themselves. Prefer
a versioned composition in the existing financial journal that records the
proposal and its file holds together and publishes money/associations atomically
on acceptance. Preserve the normalized expense model and prior dialects; do not
create a second expense journal or disguise sequential saves as an atomic result.

All 452 Costs regression tests across 36 files pass, including both actual form
components under jsdom with modeled commit/response-loss outcomes. Client
TypeScript and canonical carryover checks pass. Targeted lint has zero errors
and no additional rule warnings against the exact predecessor (64 existing
warnings remain in the touched legacy files). Eight local English/Spanish locale
modules were compiled with the installed esbuild for these checks, with exact
source/output hashes recorded. The standard pinned tsdown tools are absent and
offline restoration encountered missing package metadata. A normal full release
build is still required in B04c2c3c2. No real-service/App browser or hosted
qualification is claimed. See
`evidence/trek-521/b04c2c3c1-receipt-compound-safety.json`.

## Atomic new-expense and receipt foundation — B04c2c3c2a

`family.expense-bundle-command.v1` is an explicit new dialect of the existing
immutable financial journal. It creates one normalized expense and its complete
registered receipt associations in a single PostgreSQL transaction. It accepts
only new expenses, exact existing money fields and one to 128 distinct,
canonically ordered same-Trip file observations. The original includes each
file's lifecycle hash. Current Costs and Files authority are both required;
registered files must be active and free of cleanup attempts/barriers. Neither
a stale observation nor a late association failure can leave partial money,
associations or an accepted original. Storage uploads remain independent.

A pending new-expense proposal cannot reference a published expense row that
does not yet exist. `expense_bundle_file_holds_v1` therefore joins its immutable
proposal directly to registered same-Trip files through composite foreign keys,
with a reverse file index. Its prospective expense identity stays in the journal.
The earlier single-receipt hold retains its existing published-expense FK and
protocol contract. There is no duplicate expense table or fabricated draft row.
Approval publishes money and links together, then exchanges pending holds for
published associations. Rejection/withdrawal release only that proposal's holds;
they never delete an uploaded file. Cancelling a review attempt leaves the
author's proposal and holds independent. Deferred graph checks still enforce
retention after returning to the authenticated role.

The existing file guard, cleanup reference check and minimal retention envelope
also honor bundle holds. Earlier proposal queues and financial export builders
refuse bundle history they cannot represent. A paired versioned export reader
must be qualified before this dialect is admitted. The separate author/reviewer
save, outcome, list and detail wrappers reuse the established identity/locking
algorithms. Exact predecessor fingerprints and unused rollback preserve prior
routine definitions, owners, ACLs and data. No new application grant or native
financial admission is opened.

`expenseBundle.ts` validates frozen contexts, source-bound originals, current
receipt state, exact acknowledgements and separate redacted reviewer proof.
It preserves decimal strings and never substitutes the reviewer's scope for a
retained author identity. These are data readers: no transport, queue, upload,
dispatch or replay method is installed. Earlier v1 readers refuse the new dialect.
The committed synthetic fixture matches the final SQL wire byte for byte.

Validation passes 74 new and 193 existing SQL checks, 207 SDK checks including
51 new bundle cases, and both TypeScript checks. The full rehearsal preserves
all original columns and row multiplicity across 321 projections/306,109 rows,
plus sequences, roles, settings and backup verification. Injected failures roll
back; an unused rollback restores exact schema263. Used, granted, dependent,
later-generation and retained-original rollback attempts refuse. The owned RAM
database is removed. Auth and Storage catalog rows are modeled; actual services
and App browser acceptance remain unqualified for schema264.

The exact pinned build toolchain was restored offline in an isolated directory.
The standard MapLibre-only website build passes for frozen predecessor website
source `3979028e9` using synthetic loopback configuration. This repairs the
earlier build-tool prerequisite; it is an unpromoted build, not the final combined
product artifact. The only metadata change after SQL qualification is a separately
verified SDK-reader carryover registration; database source bytes are unchanged.
See `evidence/trek-521/b04c2c3c2a-expense-bundle-foundation.json`.

## Authenticated bundle transport and durable recovery — B04c2c3c2b checkpoint

`expenseBundleClient.ts` captures immutable author and independently scoped
reviewer originals. Context queries require exact same-Trip prospective expense,
currency, booking and canonical registered-file identities. Submission additionally
binds every original observation and file hash, current authority and explicit
server admission. A successor sign-in can inspect/cancel its own original but
cannot submit it. Successful and failed replies are fenced against changed
source, account, person, Family, Trip, sign-in, surface and owner lifetime.
The SDK has no default raw-table transport, upload, queue or automatic retry.

`expenseBundleRpc.ts` maps the seven exact schema264 wrappers, validates and copies
arguments before awaiting Auth, and binds both sides of each request to the
captured browser client/source/sign-in. SQL remains authoritative for actual
authentication, MFA and current Costs/Files permissions. No grants are added.

The source/account-owned preservation journal adds distinct author/reviewer
domains in version16. Older dialects retain their original emitted shapes when
no bundle domain is present. A frozen exact v15 reader treats v16 as opaque
pending work and refuses to rewrite it. Operation IDs remain unique across all
domains; bundle cancellation proof cannot masquerade as an earlier expense or
receipt cancellation. The queue retains the exact request and deliberately
exposes no unproved acknowledgement-delete operation.

`ExpenseBundleRecoverySession` inspects or explicitly cancels already-retained
work. It owns the established cross-tab lock, source/account/database/Trip fences
and atomic journal comparisons. Cancellation is preserved before requesting it;
lost/unknown replies retain the original, and terminal proofs cannot regress.
Recovery returns `read_current_required: true`; it does not publish a Trip,
resubmit a command, upload bytes or remove a file. The new original paths are
explicitly excluded from generic queue replay. A regression test caught the
missing exclusions and passed after both paths were added.

`family.expense-bundle-recovery.v1` exports checked originals/proof and explicitly
restores journal entries into the same verified source/account/Trip without
creating executable queue rows. Source changes, checksum/row-hash/format changes,
conflicting decisions, duplicate operations and failed atomic writes refuse
restoration without removing prior work. This local recovery file is separate
from the still-unfinished versioned managed backend export.

Local validation passes 2,455 client tests across 70 files and 335 SDK tests
across 11 files, including 108 new tests. Both TypeScript checks and carryover
verification pass; targeted client lint has zero errors and no warnings in new
files. The initial 4 GiB Node typecheck exhausted its heap; the bounded 8 GiB
check passed without changing product settings. IndexedDB reopen, successor
sign-in and competing-tab behavior are modeled local checks, not real browser
or GoTrue/PostgREST/Storage qualification. Schema264 and its actual SQL fixture
are unchanged; SQL was not rerun for this host-only checkpoint. This checkpoint
does not complete B04c2c3c2b or open ordinary financial admission. See
`evidence/trek-521/b04c2c3c2b-bundle-host-recovery.json`.

## Registered-file submission and planner publication — B04c2c3c2b checkpoint

`ExpenseBundleCommandSession` connects the qualified SDK and local journal to
author and reviewer submission. It validates observed authority/native admission
before retaining, retains the immutable original before its first request, and
checks the authoritative original outcome before a possible send. A second
Submit inspects retained work. Only an explicit same-sign-in Retry may submit an
unknown original after validating its exact current observations again; neither
inspection nor successor-session recovery dispatches a save or review.

An accepted result requires a complete v2 expense/receipt read and the existing
complete Files/Trip publication callback. At the accepted expense generation,
the entire receipt set must match the original; missing/extra links, an absent
expense at the accepted Trip revision, stale expense revisions and v1 financial
fallbacks refuse publication. A later legitimate current generation is read as
current state rather than rewriting historical acceptance. Proposals remain
absent from the published expense list until approved. The original is archived
only after the complete guarded publication; failed reads, failed publication
and lost responses leave recoverable original work intact.

`createAuthenticatedExpenseBundleWorkspace` shares the selected expense owner,
brands actual observed contexts/proposals and exposes a distinct bundle facade.
It requires the receipt-aware read cohort. The planner port captures prepared
originals and runs submission inside its existing paused/ready boundary.
`createPlannerExpenseBundleRecovery` discovers author/reviewer originals on
ordinary startup and offers explicit Check/Retry/Cancel with the original
sign-in rules. An armed cancellation remains cancellation after reopening; a
successor gets inspection rather than original dispatch. Both bootstrap and
cohort integration remain behind the explicit loopback qualification setting;
the server's native admission and hosted grants remain closed.

Before financial retention/send/publication, the runtime refuses unresolved
retained uploads and other pending same-Trip journal work. The complete-read
lease also includes the upload store: it rejects pending registrations and
compares confirmed upload metadata while holding the short commit transaction.
The race test inserts an upload after the last readiness check and verifies
that publication is blocked, staged data discarded and both originals retained.
No upload send, automatic compensation or new cleanup path is introduced.

The checkpoint runs the actual client state-machine and journal code against
modeled IndexedDB/Web Locks, Auth, RPC and publication fixtures around the
unchanged schema264 SQL oracle. It does
not qualify actual GoTrue/PostgREST/Storage, the full App browser flow or the
combined release artifact. Pre-upload admission and durable ownership of the
whole selected upload workflow, versioned managed exports and product acceptance
remain within B04c2c3c2b. Evidence and exact validation are recorded in
`evidence/trek-521/b04c2c3c2b-bundle-submission.json`.

Validation passes 3,239 client checks across 101 files, including 35 new bundle
submission/startup/publication cases, and full client TypeScript. Targeted lint
has zero errors and no warnings in the new files; three warnings remain in
touched shared functions. SQL and shared SDK source are unchanged. The final
race-test spy was corrected to retain Dexie's PromiseExtended return type; its
35-case suite, lint and full TypeScript were rerun against the corrected test.

## Pre-upload admission checkpoint — B04c2c3c2b, schema265

The separate `get_family_expense_bundle_upload_preflight_v1` read now checks the
prospective expense identity, currency and optional booking against the current
authenticated Trip. It uses the existing Costs and Files capability model;
Costs publication, Files metadata and direct upload authority are each required.
There is no second permission store or new business table. The read neither
uploads a file nor creates an expense, retained command, file row or file hold.
Its versioned response deliberately has no registered-file observations or
permission token. A successful read is an observation, not permission to skip
authorization at registration or financial submission.

Both new routines remain closed to application roles and every upload/command/
native-control admission flag remains false. The dedicated SDK reader/RPC and
the selected planner bundle facade require these explicit flags independently
of older money-context admission. Source, account, person, Family, Trip, session
and workspace changes invalidate a pending response. Malformed queries fail
before Auth/RPC; no automatic retry, fallback, local retention or upload follows
a refusal or lost response. The modeled open-flag test does not admit the closed
SQL oracle.

The owned offline rehearsal verifies 33 new SQL cases plus 267 predecessor
financial/receipt cases, failure atomicity, exact closed rollback and refusal of
granted, altered, dependent or later-schema rollback. It preserves all 321
original projections (306,109 rows with full-column duplicate multiplicity),
roles, sequences, configuration and backup. Temporary synthetic records roll
back and the owned RAM database is removed. This qualifies the local permission
read, not real GoTrue/PostgREST/Storage or the complete upload flow. Exact source
and validation are recorded in
`evidence/trek-521/b04c2c3c2b-bundle-upload-preflight.json`.

## Durable local receipt selection — B04c2c3c2b, local database17

`familyExpenseUploads` stores the original selected expense once, with exact
money strings, prospective expense identity, original source/account/session,
targets and ordered references to upload originals. Bytes remain in
`familyFileUploads`. One short IndexedDB transaction retains the selection and
every upload row together; a later-row/quota failure aborts the entire set.
The selection is a local draft, never an executable financial command or a
second server expense table. No PostgreSQL migration is added.

The authenticated bundle workspace exposes explicit retain and inspection
methods behind the existing local qualification. It requires the schema265
preflight before normalization and again before durable admission. Both current
authority and every explicit upload/command/native flag must be true. Actual
SQL flags remain false. Malformed, unrelated or revoked proof cannot retain
bytes. Input snapshots precede awaits, and the post-commit read verifies the
selection descriptor and each byte hash before returning success.

Source ownership, write/read-only session fencing, upload bounds and one pending
same-Trip selection are enforced. Competing tabs cannot interleave selections
or replace a prospective identity. A pending queue/journal or standalone upload
blocks admission. Unknown formats, changed descriptors, damaged/missing bytes
and duplicate registered file identities refuse recovery without removing the
surviving data. Logout, cache eviction and database upgrade preserve originals.
A successor session may inspect the original selection; this grants no upload
or financial dispatch authority.

The existing preservation export includes selections and byte originals, with
`family.original-work.v7` for the inline envelope. Larger exports use the
unchanged v6 binary preservation container. Unknown selection generations are
exported opaquely; neither representation restores or replays a command.
Pending selections block independent money/receipt changes and settled
publication even after every file is registered/confirmed. The complete-read
lease includes the selection table so this remains true at publication.

Tests use the real client store and IndexedDB transaction code with modeled
IndexedDB, preflight, sessions and Web Locks. Upgrade checks preserve historical
rows through local database17. This is not actual GoTrue/PostgREST/Storage or
App browser qualification. That persistence checkpoint adds no upload or
registration request, financial original preparation, automatic cleanup or
whole-selection startup action. The following checkpoint supplies explicit
registration; financial handoff and ordinary startup remain in this unit. See
`evidence/trek-521/b04c2c3c2b-upload-selection.json` for exact validation.

## Explicit receipt registration — B04c2c3c2b

`ExpenseUploadRegistrationSession` is available through the authenticated bundle
workspace's `retainedUploads.register`. Each explicit action rereads the original
selection and its byte hashes under the existing exclusive cross-tab queue lock.
Current Costs, Files metadata and direct upload authority, exact targets/minor
unit and all explicit bundle admission flags are required before registration
and again for each unresolved file. Actual SQL admission stays closed.

The existing SDK finalizer-first algorithm recovers the same write-once path.
Only the finalizer's actual `object_missing`/404 response permits sending bytes,
with `upsert:false`. An optional asynchronous host fence now checks before and
after each network request, including errors. Fence failures have a separate
error type and cannot be mistaken for that missing-object response. The host
pins source, browser client, sign-in and retained parent/file descriptors between
requests. The existing two-argument SDK behavior and original formats remain;
the prior runtime/test provenance bindings are retained in carryover history.

Each positive registration is written and read back before another file starts.
A lost upload/finalizer reply or failed local outcome write leaves the original
recoverable. An explicit retry asks the finalizer again, skips durably registered
files and preserves accepted progress. Duplicate calls coalesce; competing tabs
serialize and reread progress. A fresh successor sign-in may explicitly recover
the retained bytes after fresh admission. The original selection/session stays
unchanged, and no financial original is prepared or replayed under that sign-in.

The result is historical registration progress with
`current_files_required:true`. Files are not marked confirmed, no Trip/current
financial state is published, and the pending selection remains held. Current
registered file metadata/lifecycle must still be read before preparing one
immutable financial original. Remote file lifecycle changes remain relevant;
a local upload result is not current read/write permission or an attachment.
There is no automatic retry, overwrite, compensation delete or cleanup.

Qualification covers 28 new registration/recovery cases, two authenticated
workspace cases, and ten new per-request SDK fence cases. The actual SDK runs
against closed transport fixtures; Auth/preflight/IndexedDB/Web Locks are
modeled for the host. Neither actual GoTrue/PostgREST/Storage nor App browser
restart/two-tab acceptance is claimed. PostgreSQL and Edge source is unchanged;
the SQL qualification's carryover metadata input is explicitly reconciled with
the separately tested SDK revision. See
`evidence/trek-521/b04c2c3c2b-upload-registration.json`.

## One financial original per receipt selection — B04c2c3c2b

`retainedUploads.prepare(selection_id)` now prepares and durably retains the
selection's one financial original. The existing selection UUID is its operation
UUID in the existing bundle queue/journal. No additional database table, journal
generation or duplicate command representation is needed. The immutable selected
expense, exact money, currency/minor unit, booking target, publication mode,
registered file IDs, actor and source must bind to that original.

An unbound selection requires every registration to be durably resolved. A fresh
upload preflight, the complete current Files active/Trash/lifecycle workspace and
the current bundle context must agree on source, actor, session, Trip and revision.
Each selected file must still be active and registered, with matching path, name,
MIME, byte length and uploader. Receipt observations bind to the lifecycle-state
hash, distinct from the metadata hash. Dispatch/native flags and the selected
publication authority must explicitly be open. Normal SQL/native admission remains
closed.

Under the existing exclusive cross-tab queue lock, one short IndexedDB transaction
rechecks the exact retained parent, file descriptors, financial journal, other
Trip work and imports before adding the original. Parent and byte originals are
preserved. Duplicate calls coalesce, competing sessions reread the retained result,
and a failed local return recovers that same original. Cold/successor preparation
returns an existing original unchanged without asking for new file/context
observations. An unbound selection may be explicitly prepared under a freshly
verified successor sign-in; its local selection's original session remains unchanged.
Once the financial original exists its scope/observations cannot be reconstructed
for that successor. An exact archived original is likewise returned unchanged.

This API performs preparation only and returns `automatic_dispatch:false` and
`current_publication_required:true`. It does not send or inspect a financial
outcome, confirm file rows, publish a Trip, or resolve the parent. Existing pending
selection and financial publication barriers remain closed. This qualification is
not the ordinary startup workflow or whole expense save acceptance. The next work
must integrate the exact bound original with explicit submit/outcome recovery,
narrow publication permission and terminal parent resolution; no general pending
selection bypass is authorized by this checkpoint.

Startup must discover an existing financial original before offering further
registration or preparation. Discovery must not call preparation on an unbound
selection: that explicit action creates the financial original. Registration
still refuses pending financial work. A retained original's `submit` inspects its
outcome first; it does not gain permission for a first dispatch merely because
this preparation API returned it. Preserve the explicit same-session retry and
successor inspection/cancellation rules when connecting that next boundary.

The new 48 host tests and two authenticated transport tests cover current-file
refusal, closed admission, exact request binding, partial registration refusal,
retention/return failures, parent/descriptor and source/session drift, competing
sessions, cold successor recovery and original byte preservation. Auth, RPC,
IndexedDB and Web Locks are controlled fixtures; actual GoTrue/PostgREST/Storage
and real browser restart/multiple-tab qualification remain pending. Evidence:
`evidence/trek-521/b04c2c3c2b-upload-handoff.json`.

## Bound submission, current publication and derived closure — B04c2c3c2b

The authenticated workspace now exposes explicit `retainedUploads.submit`,
`inspect` and `cancel`. These locate an existing, exactly bound financial original;
they never prepare an unbound selection during recovery. Submit first inspects
its authoritative outcome, then may dispatch the same immutable original under
its original sign-in and current admission. A successor can inspect/cancel but
cannot dispatch that original under a new session. Duplicate actions coalesce,
conflicting simultaneous decisions refuse, and the existing cross-tab queue lock
serializes financial execution. Generic queue flushing remains unable to replay
these commands.

The expense runtime reads the parent's exact retained byte originals and binds
them to the financial request. Its exception permits only that exact selection;
other pending selections, uploads, commands and imports remain blocking. Descriptor
and source/account/session/Trip fences are checked through execution and current
publication. Canonical owner comparisons no longer depend on JavaScript object
property order. Pure row/selection validators are shared across preservation,
preparation, submission and closure without changing the stored v1 formats.

A non-unknown outcome still requires the complete current v2 financial graph and
active/Trash/lifecycle Files workspace. The inherited read lease pins the exact
selection and upload descriptors. `PlannerCohortReads` supplies Files proof from
the same staged complete Trip bundle; missing proof refuses publication. Scope,
current financial/Files revisions, original metadata and current receipt references
must agree. Current attachments and unresolved proposed receipts require active,
registered bytes. When a confirmed older expense was removed/detached, or the
original was cancelled, complete current data can account for independently
trashed/absent files. This neither fabricates an attachment nor authorizes byte
deletion. Local originals remain preserved.

After complete publication, the existing financial archival transaction rechecks
selection/file descriptors and atomically records the checked outcome, confirms
selected file rows and removes its executable queue row. Full Blob hashes are
checked outside that short transaction. A failed second file write or journal
write rolls back the entire local closure; an accepted remote result remains
recoverable by inspection without another expense save. Parent and byte originals
are not deleted or rewritten. A failed read/publication also keeps the financial
original pending rather than manufacturing success.

There is no extra finished flag, parallel business outcome, new table, Dexie
version or financial journal generation. Pending state is derived from the exact
existing bundle journal, original/row hashes, source owner and native Trip identity,
and the registered file bindings/confirmation states. Unknown/corrupt records
remain blocking. Completed history can coexist with a later selection. Metadata
hashing within a local lease uses one bounded IndexedDB keepalive, avoiding nested
waits. Original-work v7 export and logout/cache protection retain both completed
selection history and byte originals; no automatic restoration or cleanup follows.

Existing ordinary financial-original startup recovery now handles a bound
selection, including cold successor inspection of an accepted request. This does
not discover/register/prepare an unbound selection automatically. The normal
Costs editor, full upload composition and actual-service/browser acceptance remain
unqualified. The focused new tests use real source-owned IndexedDB mechanics,
SDK parsers/RPC transports and controlled Auth/RPC/Web Locks fixtures. They cover
submission/proposals, unknown/lost replies, current Files refusal, atomic closure
failures, source/session drift, successor/cold recovery, independent file lifecycle,
subsequent selections, corrupt/native-Trip-mismatched journals and protected export.
No real GoTrue/PostgREST/Storage or browser restart/multi-tab acceptance is claimed.
See `evidence/trek-521/b04c2c3c2b-upload-submission.json`.

## Remaining product work

The new server command and registered-file submission are connected to retained
financial originals. The complete selected form and its source/account-owned
byte originals are now retained together locally. Explicit registration and
partial/cold recovery are connected to the authenticated workspace. B04c2c3c2b
now binds one financial original to that selection after all registration/current-file
observations resolve. Its bound send/outcome recovery, complete publication and
derived closure are locally connected while preserving journals and bytes. It must
finish actual-service/browser acceptance and the exact combined artifact. Versioned
managed backend exports are now locally qualified as described below. Unbound startup,
local withdrawal and the selected new-expense form are connected locally. Local withdrawal
is available before a financial original exists. Use the qualified preflight before
uploading, then recheck current authority at registration and submission. Reconcile
every unknown registration result before preparing the immutable bundle. Qualify
the complete cold/new-session and competing-tab upload/save flow, independent
reviewer cancellation and managed export portability against actual services and
App browsers. The local submission/publication checks are not that acceptance.
The existing bundle context still requires registered files; it must not replace
the distinct pre-upload read. Earlier money-context admission alone must not open
this new upload workflow.
Do not present independent Storage and database commits as one atomic save.
Source file IDs cannot be attached to another Trip unchanged.

For the earlier money and receipt-only dialects, the selected submit workspace,
ordinary startup discovery, complete current publication, financial retention
preflight and receipt-aware managed-export reader are locally integrated. Those
checks do not qualify the full expense-bundle upload workflow. Its registered-file
submission/publication is now integrated locally; durable upload composition and
managed backend export remain unfinished. Keep native admission closed until
the actual-service compound flow is accepted.

An absent current link, a timeout, or a rejected proposal is not authorization
to delete a file. Reconcile the original's authoritative outcome first, preserve
other published/pending references and prove the upload belongs to that workflow.
Existing trip documents must not be purged merely because an attachment request
was cancelled. The SDK deliberately exposes no file cleanup side effect.

## Server qualification boundary — B04c2b

The earlier server evidence binds the owned offline RAM rehearsal, actual synthetic SQL
wire and exact source. All modeled Auth, Storage and business records roll back.
It verifies 203 SQL checks, 97 SDK tests, original full-column preservation,
strict permissions, accepted/rejected/withdrawn/cancelled outcomes, typed journal
binding, deferred integrity under the REST role, failure atomicity and exact
unused rollback. Used, granted, dependent and later-generation rollbacks refuse.
It is not a real GoTrue/PostgREST/Storage HTTP or browser qualification for the
new commands, a managed-platform restore, or a production release.

Production remains recorded as schema252 / Cloudflare `ba5c7ff6`. Financial
migrations253–265 remain local and uninstalled. No hosted migration, Auth/Storage
setting, source publication, QA account or website deployment changed in these
local preparation units. B04c2c1, B04c2c2 and B04c2c3b add no migration or grant; B04c2c2
uses temporary named local fixture grants that are all restored before cleanup.

## Local draft startup and withdrawal (Dexie18)

B04c2c3c2b now discovers an unsubmitted receipt selection at cold startup without
an authenticated request or a selected native Trip. It validates the current
source/account, original selection hash, every receipt descriptor and complete
byte hash. An existing financial original in any queue/journal domain takes
precedence; local withdrawal cannot cancel or replace that financial request.

The dedicated recovery panel offers local checking and explicit, confirmed draft
cancellation, including offline use. It does not register bytes, prepare financial
originals, dispatch commands, confirm uploaded files or publish historical results
on opening. Read-only recovery can inspect and export; it cannot withdraw. After a
successful withdrawal the panel requests a fresh guarded canonical read.

Dexie18 adds `familyExpenseUploadWithdrawals` (keyed by the immutable selection
UUID, indexed by Trip), with a declared local-decision format, exact source owner,
selection hash and decision time. This is a draft decision, not a second financial
outcome. The exclusive own-device lock uses the same lock name as online writers;
network queue admission still refuses offline execution. The short atomic write
rechecks the parent/descriptors, financial traces, other pending work, imports,
current ownership and write access. Retries reuse the same decision. Failed writes
preserve the pending selection. Unknown, corrupt, orphaned and foreign decisions
remain protected and block admission.

Parent selections and receipt rows are never deleted, rewritten or marked confirmed
by withdrawal. A lost upload reply can conceal an already stored object; cancellation
therefore never attempts remote cleanup. Files already uploaded remain on the server.
Validated withdrawn receipt IDs can cease blocking canonical reads and new selections,
while their original bytes still count toward the existing 64-file/256-MiB and
32-parent retention bounds. Independent Files retry never takes over a whole expense
selection; late registration/confirmation and financial preparation after withdrawal
are refused. New selections still use current admission and fresh identities.

Logout, cache cleanup and source isolation protect the new decision table alongside
parents, bytes and journals. Inline original-work export uses v8 when local withdrawal
rows are present, preserving unknown values and orphan records. Older inline formats
remain unchanged when no withdrawal exists. The existing v6 binary container round-trips
the complete decision, parent and large original byte graph without replay or truncation.

Local checks cover the actual React recovery controls, cold successor inspection,
read-only/offline handling, financial-original precedence, shared-lock races, failed
writes, immutable retry, suppressed upload/preparation, source retirement, unknown
versions, cache/logout preservation, schema upgrades and inline/binary exports.
These checks use synthetic service data; actual GoTrue/PostgREST/Storage and desktop/
phone browser restart acceptance remain pending. No hosted schema, grants, native
financial admission, Cloudflare deployment, QA account or remote source was changed.

Explicit startup continuation, preparation and the selected new-expense form are
now described below. Versioned managed exports are also locally qualified; actual-service/
browser acceptance and the exact combined artifact remain unfinished.
B04e still owns ordinary Costs admission and the paired release; TREK v5.2.2 remains deferred.

## Explicit cold-start upload continuation and preparation

B04c2c3c2b now exposes explicit continuation in the existing startup recovery panel.
Opening or inspecting the panel still performs no registration, financial preparation
or financial dispatch. “Continue receipt uploads” resumes the original retained paths;
“Prepare expense save” is available once all registrations resolve. After preparation
the panel switches to financial recovery, where a separate explicit action may submit
or cancel the immutable request. A new sign-in can continue an unbound draft with
current authority; an already bound financial original retains its original session.

Before any network owner is captured, continuation reads the complete original bytes
and resolves any existing financial original. Another tab's preparation or a lost local
preparation return redirects to that original without new observations or a second
request. Withdrawn/changed drafts, read-only leases and offline network actions refuse
before Auth. Matching simultaneous actions coalesce; different overlapping actions
refuse. The existing cross-tab writer locks and transactional checks still arbitrate
registration and preparation against other pending work.

An explicit cold-start network action captures the current source, SDK client, account,
Family, person, published-layer identity and Auth session without requiring a selected
native Trip. Each request remains fenced to that owner/sign-in. Stored session data is
only a local lifecycle check; current SQL/preflight and private finalization enforce
server authority. Fresh upload admission is required for registration. Financial
preparation additionally requires complete current Files/lifecycle and expense
observations, binds the existing selection UUID to one financial original and never
calls the financial save endpoint. No original byte rows or desired financial values
are rebuilt from a newer form.

Finalizer-first retry, write-once paths, partial progress and byte preservation use the
existing registration engine. Lost upload or finalizer replies are recovered by an
explicit subsequent action; opening a panel does not replay anything. Source, session,
client, visibility, offline and unmount changes stop subsequent requests/checkpoints.
The actual React flow from cold startup through upload, preparation and later financial
submission is covered using synthetic service fixtures and the complete-current
publication callback. Local tests also cover revoked admission, new sign-ins, lost
preparation returns, another tab's financial original and original preservation.

The ordinary recovery factory previously captured write sessions during construction.
It now chooses an owned read-only path when entered under a read-only lease/build,
allowing local draft inspection and complete original-work export without Auth or
constructing a writer. Network continuation and local withdrawal remain disabled;
ending that read-only lease retires the old context. This path exports parents and
byte originals through the established preservation format, rather than a queue-only
fallback. Dexie remains18; inline/binary formats, SQL, Edge code, the shared SDK,
permissions and dependencies are unchanged.

The selected exact new-expense form and its mounted lifetime are now connected as
described below. Managed backend exports are now locally qualified. Next qualify actual GoTrue/PostgREST/Storage,
real desktop/phone restart and multiple-tab flows and the exact combined artifact.
The ordinary Costs editor/admission and paired release still require B04e. No hosted
settings, migrations, QA account, Cloudflare deployment or remote source was changed.


## Selected new-expense form and mounted lifetime

The guarded local desktop `ExpenseModal` and phone `MCostSheet` creation entries now
open the shared exact form. The existing local expense/bundle qualification and
loopback-source restriction remain necessary; this adds no normal Costs admission.
Existing-expense editing remains with B04e. The bootstrap reads the new UUID/currency
context and observed currency exponent without uploading or sending a command on
mount. It refuses a nonempty expense state rather than overwriting an existing row.

The form carries decimal strings without numeric arithmetic or rounding, including
refunds, payers, equal/custom/item splits, recorded rate, reservation, note, date and
proposal intent. The boundary's complete current Trip and owned workspace must still
be present when Save begins. A no-receipt save uses the plain financial create
original; registered receipts use the compound original. New receipt bytes use one
retained selection, then explicit registration, one-original preparation and submission.
Both publication routes use the existing full-current publication callbacks.

One mounted form owns one immutable save attempt. Repeated matching calls share its
Promise; changed values or File objects cannot replace it. A failure or unknown result
holds the form for ordinary original recovery rather than enabling another save.
Publication pausing during that save does not dispose its owned session. Unmount,
private-session end, controller/source/person changes and a different Trip retire old
callers and suppress late completion callbacks. Even a stale captured open callback
is refused before contacting the old port. Closed forms never delete uploaded bytes,
retained selections or journals. A confirmed save and a failing refresh callback are
shown as distinct outcomes.

Qualification limitations remain explicit: the bootstrap currently offers its
observed Trip/import currency, and broader currency selection belongs to B04e. Place
companions and OCR receipt-line imports are refused explicitly rather than discarded.
One save cannot mix already registered receipt IDs with new byte selections; both
remain displayed until the user resolves the selection. The selected form can submit
new expenses only. Normal editing, full Costs UX and product admission are unfinished.

The local tests exercise actual React forms, both real native entry components,
exact strings, balancing, proposals, receipt selection, pending/error/late completion
and immutable save orchestration. The actual typed planner port/financial SDK checks
cover no-receipt publication and lost acceptance recovery; upload orchestration tests
use controlled workspace services alongside the previously qualified retained-upload
SDK tests. These are not real GoTrue/PostgREST/Storage or desktop/phone browser
acceptance of the combined candidate. No migration, SDK/dependency, database format,
permission, remote source, hosted setting or Cloudflare deployment changed.


## Format4 managed exports — schema266

Migration `20261206181727_family_bundle_exports.sql` pairs managed schema4 /
`family.financial-export.v3` with the canonical immutable SDK reader. Existing
formats1/2/3 remain readable with their own declared contracts. The old exact
serializers retain their explicit refusal when compound history cannot be represented;
the old inexact format1 builder retains its exact predecessor output. No older wire
format is reinterpreted as the new dialect.

The private, stable invoker serializer preserves the complete existing exact financial
and receipt projection, requester-owned compound author/reviewer originals, independent
outcomes and normalized `expense_bundle_file_holds_v1`. Pending holds join their
immutable prospective expense identity and same-Trip registered files; the export does
not invent a published expense row. It includes every file in the requester's own
unresolved proposal and none of another author's private proposal holds.

Format4's redacted parent reference adds the original operation ID to the existing
Trip/expense identity and command hash. This binds each review acknowledgement to the
historical operation while retaining no other author's private original. The reader
checks exact acknowledgements, current hold sets, resolutions, requester ownership,
recorded money strings, row counts, graph links and version markers. Missing, duplicate,
foreign, malformed or inconsistent evidence refuses the entire read. A historical
commit remains independent of later renamed files or detached current links. Parsed
history remains frozen data and grants no current permission, replay or restore action.

New requests declare format4 and retain the existing worker fencing, requester checks,
private Storage/download behavior and existing routine authority. A private RLS
installation receipt records predecessor definitions and first use. Unused rollback
restores the exact schema265 catalog and refuses first use, retained format4 jobs,
changed grants, dependencies or a later migration. There is no new application grant,
normal financial admission, public financial table or local database-format change.
The new export path carries file inventory metadata, not private Storage paths,
signed URLs or media bytes.

The offline RAM rehearsal passes 38 new export checks plus 250 existing financial,
receipt, bundle and pre-upload checks. It preserves all 321 original full-column
projections and 306,109 rows, duplicate multiplicity, roles, sequences, configuration
and backup verification. Injected failure is atomic and unused rollback is exact.
All synthetic data, identities, Storage rows and jobs roll back; the owned container
is removed. The canonical SDK's 549 tests pass, including 48 export-reader cases
against both the committed SQL fixture and this rehearsal's new output. The 238 focused
client form/recovery checks, both TypeScript checks and 49 source-boundary checks pass.
The private source export is reviewed separately against exact committed bytes.

Schema266 remains local and uninstalled in hosted Supabase. Fourteen financial
migrations253–266 now await paired release qualification. Dexie remains18, Edge code
and dependencies are unchanged, normal Costs admission remains B04e, and TREK v5.2.2
remains deferred. Next qualify the complete candidate against actual local
GoTrue/PostgREST/Storage, real desktop/phone cold/new-session/multiple-tab flows, then
build and verify the exact combined artifact. This offline rehearsal is not actual
managed-platform restore or browser/service acceptance. No hosted service, QA account,
Cloudflare deployment or remote source was changed.


## Actual local service/browser checkpoint — schema266

The isolated schema266 / GoTrue / PostgREST / private Storage fixture now exercises
the registered-file compound branch through the actual complete v8 planner, receipt
v2 projection, IndexedDB, Web Locks and compiled Edge Functions. Both desktop and
phone-viewport Chromium profiles render the actual selected new-expense form. Its
plain and new-receipt variants consult real server admission, preserve exact input
and refuse before retaining a queue row, upload selection, media byte or financial
send. The fixture does not alter admission flags or SQL routine bodies.

Controlled seeds retain typed immutable originals before raw authenticated RPC
commits. They simulate a lost accepted save reply without treating that raw seed as
normal-form acceptance. Cold reload, failed current publication, competing tabs,
unknown/cancelled operations, author withdrawal, independent reviewer approval and
rejection, changed source/Trip/private session, actual Auth successor and another
account exercise the ordinary recovery owner. Successful recovery publishes current
complete state with both receipts, archives once and never resends the expense.
An oversized exact amount is tested separately: the existing numeric display
refuses publication without rounding the original, while managed format4 export
preserves its exact minor-unit string.

Actual private Storage writes and repeated compiled finalization return the same
registered identities. The real export worker creates the format4 Storage object;
the requester obtains a short-lived download and the actual browser reader verifies
its exact bytes/hash, requester-owned history, redacted review parents, pending file
holds and large money. Anonymous, AAL1, foreign-Family and other export-manager
signers refuse; another manager cannot list this job and direct private export
Storage reads refuse even for its requester. Distinct private proposal notes are
absent; approved shared expense notes remain legitimate published data.

All synthetic sessions are globally signed out to zero, named fixture grants are
restored to the exact baseline routine catalog, source hashes are unchanged, and
owned local services/Chromium are retired. No original Family/Auth/media rows are
imported. The receipt records 35 service assertions, 86 browser
checks, 238 focused client tests, both TypeScript checks, 49 source checks and the
unchanged 66 carryover additions. Targeted fixture lint has zero errors and 28
warnings (14 inherited, 14 in the new isolated helper); these are not runtime files.

This checkpoint is local closed-admission/registered-original qualification. It is
not a successful normal-form/new-byte-upload flow, the whole App, a physical phone,
WebKit, a browser-process restart, hosted service acceptance or an exact combined
product artifact. Page reload/new pages and real new sign-ins are covered. Unit
B04c2c3c2b stays in progress; Dexie18, schema266 and 14 uninstalled financial
migrations remain. Next finish recovery-file portability and the exact combined
artifact, then qualify successful new-upload selection through a reviewed local
admission profile before claiming the full flow. Normal editing, payments, Costs
admission and paired rollout retain their planned prerequisites; v5.2.2 is deferred.
No hosted service, QA account, Cloudflare deployment or remote source changed.


## Portability and combined compile — schema266

The real-service browser suite now passes 110 assertions (24 new portability
assertions) plus 35 service checks on desktop and phone-emulated Chromium. Downloaded
compound recovery files restore both author and reviewer journals in a fresh browser
context and a real successor MFA sign-in. Original operation/session identities,
exact money and independent proofs remain unchanged. Duplicate restoration is
idempotent; corrupt files and another actual account refuse atomically. Restoration
creates no executable queue row and makes no financial or Storage write. Cold page
reopening retains the same journal. This is journal-only restoration, not replay.

The actual startup recovery component downloads a full v6 preservation container
with its retained oversized exact-money operation, both journals and a synthetic
17 MiB imported PDF. A separate data-only operator reader verifies manifest SHA,
segment sizes/hashes, original command bytes and both journal domains. All local
queue rows, journals and imported bytes remain unchanged after download. The large
PDF is a retained local source fixture; this does not qualify new-upload admission.

Exact-artifact startup exposed a bootstrap composition defect: independently
qualified receipt flags were passed without their complete planner/financial/Files
prerequisites, throwing before sign-in. The bootstrap now intersects those profiles
before installing each financial feature. Missing prerequisites leave it inactive;
no source/site predicate, backend admission flag or SQL grant is expanded. Seven
partial/complete composition regressions preserve ordinary auth routing.

The corrected frozen source compiles through standard build:web using the pinned
offline toolchain in an isolated copy with workspace links pointing to that copy.
All 21,303 extracted Git source blobs are verified. The 413 generated JavaScript
files parse; the generated entry/version hash, required finance/recovery modules
and MapLibre-only declaration are present. A Cloudflare dry run reads 4,200 assets
and exits without upload. Fourteen exact-asset anonymous desktop/phone startup
checks load real sign-in, verify descriptors and protected-route redirection with
no uncaught errors. Local backend requests in this anonymous smoke test are refused;
this is separate from the actual authenticated service suite. Test service workers
are blocked. The initial candidate that exposed startup failure remains unpromoted.

The 188 focused tests, client/SDK TypeScript, 49 source tests, carryover verification
and exact source review qualify this checkpoint. Production bootstrap lint has zero
errors/warnings; the isolated helper retains 15 fixture warnings. Synthetic sessions
are globally signed out to zero, temporary named grants restored, and owned services
and browsers retired. No original Family/Auth/media rows are imported.

The artifact uses synthetic loopback configuration and remains non-executable.
Existing local complete-planner/Files and finance source profiles still need one
reviewed combined profile before authenticated whole-App and successful new-upload
acceptance. The bootstrap correction makes partial profiles inactive safely; it
does not declare that missing acceptance complete. Unit B04c2c3c2b remains in
progress, with schema266/Dexie18 and 14 financial migrations uninstalled. Normal
editing, payments and paired release retain B04d/B04e prerequisites; v5.2.2 remains
deferred. No hosted service, QA account, remote source or Cloudflare deployment changed.


## Unified local App and receipt rollout — schema267

The loopback expense-receipts-v1 profile composes complete planner, booking, Files
and finance services, with all existing source and qualification markers required.
It rejects hosted origins, an unrelated writer profile and partial configurations.
The profile also installs the existing verified native source-owner policy;
real bootstrap acceptance is still required before selecting or initializing its
source/account/Family/Person-owned IndexedDB. Identity changes retire the binding.
A separate budget_create availability key opens only the new entry for current
published Direct/Propose Costs authority. General editing, settlement and scanning
retain their existing gates on desktop and phone. The server still checks current
Auth/MFA and Costs/Files authority before retention or upload.

Migration267 reuses the existing feature catalog, rollout and Family preview
controls for costs.receipt_bundles. Installation explicitly disables the rollout;
an absent row also fails closed. A synthetic local Family preview override admits
bundle preflight/save/review through unchanged transaction engines and ACLs.
Turning it off keeps result inspection and cancellation available. A private
installation receipt protects exact unused rollback; used, changed or later states
refuse. No ordinary money admission or public application EXECUTE grant is added.

The full isolated DB rehearsal passes 297 checks, including 47 new rollout cases.
All 306,109 original rows/321 projections retain their original columns and
duplicate multiplicity, with roles, sequences and configurations preserved.
Failure injection is atomic; unused rollback returns exactly to266. The old bundle
transaction suite changes one availability expectation after explicit preview
setup; no old command engine or response is replaced.

The exact frozen source builds with the standard offline build:web path and
passes the Cloudflare dry run and generated-JS syntax checks. Desktop and
phone-emulated Chromium open the real App and native Costs UI using a real local
GoTrue AAL2 session. This injects an authenticated session, not a login-UX test.
New receipt PDFs are retained as separate selection/upload originals before
Storage, registered by the compiled finalizer, and saved with exact 12.34/0.30
amounts and one receipt each. Accepted reply loss survives a cold page reload;
explicit result inspection publishes the same expense without another save.
Disabling the preview preserves existing reads and refuses a new attempt before
retention, upload or expense writes. Anonymous private-media reads are refused.

Fourteen anonymous exact-artifact desktop/phone startup checks additionally
verify real sign-in, manifest-bound entries, viewport fit and protected-route
redirection with backend requests refused and no uncaught/external requests.

All synthetic sessions are globally signed out, temporary named fixture grants
restored and nonce-owned services/browsers retired. The 407 client tests, both
TypeScript checks, 74 source tests, carryover validation and exact private source
review bind this checkpoint. Targeted lint reports zero errors; recorded warnings remain in
touched existing components/tests. Failed intermediate runner attempts remain
unpromoted; the runner now forwards ordinary local reads and inspects the correct
pre-registration selection store. No backend response or function was fabricated.

B04c2c3c2b remains in progress: next qualify interrupted registration, competing-tab
whole-App ownership and result inspection after rollout disable. Schema267/Dexie18
and 15 financial migrations are local only. Payments, existing-expense editing,
ordinary Costs admission and paired rollout retain B04d/B04e prerequisites. Physical
phone, WebKit, service-worker and hosted acceptance are not qualified here. No
hosted service, QA account, source publication or Cloudflare deployment changed.

Source-scan follow-up: the rejected-backend test now uses backend.invalid instead
of a synthetic provider-shaped URL. This changes test data only; the compiled
product runtime remains exactly the qualified implementation revision.


## Interrupted receipt flow and competing tabs — local schema267 acceptance

The exact compiled App now qualifies transport loss before Storage transmission
and after successful registration, on desktop and phone-emulated Chromium. Cold
pages recover the immutable selection, original exact amount/path and independently
SHA-checked PDF bytes without automatic upload or financial dispatch. Explicit
registration recovers the already registered file ID without a second Storage write.
Preparation and financial submission remain separate user actions. Each of the ten
synthetic expenses across the baseline and interrupted cases has one receipt and
the exact source amount; anonymous private-media reads remain refused.

The real interruption run exposed a missing normal-startup read barrier. The
qualified compound receipt profile now includes retained uploads/selections in
both planner read guards. Retained, partially registered and registered unsubmitted
selections surface the draft recovery panel before canonical publication. Three
regressions exercise the real planner read/recovery composition and verify no
network loader, publication, deletion or changed original. Profiles without the
compound receipt option retain their existing read behavior.

Competing tabs share actual IndexedDB and browser Web Locks. A held successful
finalizer response proves the second registration waits on the same exclusive
queue lock before any competing request. Following an accepted save with a lost
reply, the owned local operator disables the real rollout. Concurrent inspection settles the shared original
without a second financial dispatch; competing retained views may retire safely. The operator uses a
fixed four-event private pipe protocol against its nonce-owned synthetic fixture;
no API response, permission engine, command body or browser database is replaced.
Historical selections and original file bytes remain preserved after completion.

The fresh 217 focused tests, client TypeScript, targeted lint (zero errors), 49
source-boundary tests, standard build, generated-JS syntax and Cloudflare dry run
qualify this change. Earlier 297 SQL checks and managed copy/export/portability
receipts remain lineage evidence; no schema change was required in this batch.
Synthetic sessions are globally signed out, named fixture grants restored and
owned services/browsers retired. Failed intermediate candidates are unpromoted.

B04c2c3c2b and its receipt-only aggregate parents through B04c2 are now locally
complete. B04c remains in progress: B04c3 FX provenance and booking/receipt
reference qualification comes before B04d payments. Ordinary Costs editing and
production admission remain B04e work. Local schema267/Dexie18 and 15 uninstalled
financial migrations remain; this is not hosted acceptance, a physical phone,
WebKit, service-worker or browser-process restart qualification. Nothing was
deployed or published, and no hosted QA account or service setting changed.

Fourteen additional exact-artifact anonymous desktop/phone checks verify sign-in,
viewport fit and protected-route redirection with backend calls refused and no
uncaught or external requests.
