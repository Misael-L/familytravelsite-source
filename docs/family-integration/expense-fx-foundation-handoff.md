# B04c — currency, receipts and FX integration complete locally (schema277 staged)

B04c1, B04c2 and B04c3 are complete within their local qualification scope.
The remaining three Files read/preflight grants are declared in guarded
migration277, with unused and post-use rollback/reapply verified. One compiled
MapLibre App artifact now passes the assembled create/receipt/reviewer/copy/
export and fresh-sign-in recovery matrix on schema277, with no temporary API
grants or business function patches. This completes the B04c foundation; it does
not complete full Costs functionality or production acceptance. B04d payments
and settlement is next, followed by B04e ordinary controls/full acceptance and
rollout. Normal/native financial admission stays closed; TREK v5.2.2 is deferred.

Earlier foundation sections below retain their original receipts and scope. The
latest integration checkpoint and next work are recorded at the end.

## Model and meaning

`public.trip_expense_fx_facts` is a one-to-one dependent of the canonical expense.
Its composite expense/Trip foreign key rejects cross-Trip identities, and it
reuses the existing parent unique key. The expense retains its authoritative
original currency, frozen precision and recorded scalar for compatibility.
The dependent fact must match those source values. A parent insert or source
change synchronizes an explicit unknown fact; a standalone fact deletion cannot
leave a surviving expense without one. Old observed deletion recognizes this
specific synchronized child and keeps its fail-closed check for other unknown
references. Qualified facts require a future versioned command before deletion.

A qualified fact records the target currency, its frozen minor-unit exponent,
exact rate and provenance. Direction is always **target currency units per one
source currency unit**. The server owns its recording time and independent
revision. Target and precision must be qualified at application time; the
recorder must be an active Person of the same Family. Later changes to Trip
currency or catalog metadata do not rewrite a recorded target or precision.

The provenance variants are:

- `legacy_unknown`: all existing observations and new legacy-command writes.
  Historical target, provider, effective time and recording Person stay unknown.
  Rate one, today's Trip currency, row creation time and migration time do not
  prove historical identity or provenance. The observed rate, including NULL or
  invalid legacy values, remains preserved and unavailable for conversion.
- `identity`: explicit equal source/target currencies and precisions, rate one.
- `manual`: explicit different source/target pair and an optional user-supplied
  effective time. A missing effective time remains unknown.
- `provider`: an exact matching immutable observation in private
  `family_auth.expense_fx_provider_quotes_v1`. It includes provider identity,
  optional source reference, provider quote time, server observation time and a
  source-payload digest. A client-supplied provider name is not evidence.

The provider ledger is separate because a fetched observation and a decision to
apply that observation are different facts. This foundation grants no provider
intake or worker. Future intake must validate the provider response and bind its
actual bytes to the digest; a descriptor parser does not establish that trust.

All new tables have RLS and no PUBLIC, anon, authenticated or service-role DML.
All seven new helpers are private invokers with an empty search path and no app
execution grants. The one changed existing helper keeps its owner and ACL.
There are no new public RPCs, auth claims, application privileges or rollout
switches. TRUNCATE cannot erase the FX facts or immutable quote observations.
Integrity checks run within the authorized operation, without deferred reads
that require giving an app role direct access to the new tables.

## Exact conversion and wire contract

The SQL helper and `family-backend/src/lib/costs/expenseFxFact.ts` use exact
numeric/integer arithmetic. Rates are explicit positive plain decimals with at
most eight nonzero fractional places and the established upper bound. Source
amounts and resulting target amounts must fit signed bigint. Conversion rounds
once at the target minor unit, with ties away from zero for both positive
amounts and refunds. SQL div/mod and SDK BigInt avoid floating point and any
intermediate division rounding. Returned money always includes its historical
target currency and precision; the helper does not accept today's Trip currency.

`family.expense-fx-fact.v1` is a strict, immutable descriptor, with exact string
rates and revisions. It does not amend an old expense command or response.
Synthetic PostgreSQL output covers unknown, manual, identity and provider
variants in `family-backend/tests/expenseFxSqlFixture.json`. The SDK refuses
conversion of an unknown fact, missing target, invalid rate or overflow.

## Preservation and rollback

Migration `20261206211325_family_expense_fx_facts.sql` requires exact schema267.
It backfills unknown children without rewriting any expense, participant,
receipt, booking, settlement or historical command. The observed deletion
helper's exact prior definition, owner and ACL are saved privately. Existing
command/response formats remain unchanged; all other routines remain exact.

`rollback_family_expense_fx_facts.sql` is only an unused268 rollback. It checks
the ledger, installation seal, complete seeded-fact digest, first-use marker,
quote absence, routine definitions/owners/ACLs and synchronization trigger
identity/state. Changed grants, disabled triggers, a later migration or a
new dependent object refuse rollback atomically. Any post-install FX write or provider
observation marks use; clearing that marker cannot hide changed facts or quotes.
An accepted or operated integration requires a separate recovery decision.

Qualification runs only in a new nonce-owned, network-isolated, RAM-only
PostgreSQL restore of the already approved backup. Modeled identities and every
synthetic operation roll back. It checks the original complete columns,
duplicate multiplicities, roles, sequences, configuration and backup bytes
before migration, after migration and after exact unused rollback. This is not
a managed-platform restore or hosted acceptance. SQL catalog checks qualify
new RLS/privilege closures, invoker helpers and foreign-key indexes; the local
fixture has no published port for the linked-project CLI advisor to use.

## Remaining B04c3 work

The next command/read version must atomically bind the normalized expense,
FX fact and receipt selection to one immutable original. Observations must
include the independent FX revision and exact provider evidence. Proposal
review, uncertain commits, retries and successor sessions must preserve the
same target, rate direction and provenance. Changing source currency or rate
must explicitly replace its qualified fact; it cannot pass through a legacy
writer that clears the evidence.

Complete snapshot and retained client formats need FX fields before the normal
form, startup/recovery paths and summary calculations can use them. Copy and
managed exports must preserve known facts and provider evidence with explicit
identity remapping, and preserve unknown observations as unknown. Existing
copy/export versions do not yet promise this new evidence. No qualified FX
application writer is admitted in this foundation; deploying or opening Costs
before those paths are qualified would be premature.

Finally qualify same-Trip booking links and reference changes against concurrent
booking lifecycle and receipt attach/detach, including ABA changes and proposal
acceptance. Then run actual-service and desktop/phone acceptance against the
integrated artifact. The current browser/cache version remains18; no current
App flow is newly qualified by these schema/SDK tests. The proposed local
migration target is268, sixteen financial migrations beyond recorded hosted252.
Cloudflare, hosted Supabase, QA accounts and public source are unchanged.

## Local verification receipt

The completed owned offline rehearsal passed 342 SQL checks: 92 FX integrity and
conversion checks, 87 financial commands, 56 receipt commands, 33 upload preflight
and 74 compound bundle checks. It verified 321 original full-column projections
and 306109 original rows before migration, after 268 and after exact unused
rollback. Injected migration failure was atomic; changed grants, disabled
triggers, used facts, later migrations and dependent objects refused rollback.
The owned RAM fixture was removed and the approved backup stayed unchanged.

Seven SDK regression files passed 289 tests, including 44 FX contract/conversion
cases and actual synthetic PostgreSQL descriptors. Both SDK and client
TypeScript checks passed. Targeted lint had zero errors and one test-only any
warning; 74 source-boundary tests passed. These results qualify a local foundation,
not a compiled App release, hosted FX ingestion, physical phone, WebKit or
complete B04c3 acceptance. No dependency or package version changed.

## Local schema269 — coherent read and observed input

The next checkpoint adds `family.expense-snapshot.v3`: each complete money entry
includes its one matching frozen FX fact. The snapshot keeps the qualified v2
reader's Auth/MFA, Trip lock, complete-row/material/byte limits and final actor
check. It rejects missing or mismatched FX rows. It preserves unknown legacy
provenance and keeps historical target/precision separate from current Trip
currency. Original v1/v2 readers and every other predecessor routine keep their
exact definitions, owners and ACLs.

A new immediate FX trigger joins the existing financial collection clock and
root Trip row lock. An FX-only edit changes the collection generation while
leaving the money header untouched. Changing a fact and returning it to its
old values still advances its independent FX revision and collection revision.
The real SQL lock test observes a mutation blocked by the same root row lock
used by the reader; both transactions roll back. Its holder takes that row lock
directly, rather than pretending to be a concurrent authenticated App read.

`family.expense-fx-selection.v1` distinguishes preservation from replacement.
Preservation requires an existing fact and unchanged source currency, precision
and exact rate. It can retain historical USD after the Trip changes to GBP.
Replacement requires an explicit source/target, exact rate and identity, manual
or provider provenance. The selected source must match the proposed expense;
the replacement target must match the current qualified Trip target. A new
expense cannot select preservation or invent unknown historical provenance.
A provider selection names an immutable quote ID; the server checks its exact
pair, frozen precisions and rate, then returns the full quote observation.
Canonical quote rate output retains eight fractional places without rounding
away any nonzero source value. Source payload evidence remains unchanged.

The closed `family.expense-fx-context.v1` input read includes the complete
existing FX state, desired expense, selection, old money observation, current
receipt links, canonical selected file observations and hashes for the FX state,
receipt state and FX targets. Candidate file access is authorized before reading
its lifecycle. The read checks current actor/targets again before returning.
Unsupported dates are refused before formatting, including BC history that an
ISO mask could otherwise incorrectly label as an AD date.

The SDK strictly validates these generations, exact numeric strings, complete
cohort counts, selected quote evidence and association identities. Both readers
fence source, actor, Trip, session, lifecycle and surface through pending I/O.
A serializable, immutable `family.expense-fx-draft.v1` retains preparation input;
comparison against a current context rejects any changed observation. This is
an input contract, not a durable IndexedDB host, dispatchable command, proposal
review protocol or successor-session outcome implementation. The format exposes
no save method, and its command/native admission flags stay false.

All six new helpers are private invokers. There are no new public RPCs,
application grants, provider ingestion workers or changes to old writers.
The private installation record and exact unused269 rollback bind function
owners/ACLs and the enabled cohort trigger. Use, changed grants, a disabled
trigger, later migrations or dependent objects refuse unused rollback.

The final offline rehearsal passed 308 SQL checks: 58 new FX read/input cases,
87 financial commands, 56 receipt commands, 33 upload preflight and 74 bundle
cases. It preserved 321 full-column projections and 306109 original rows before
migration, after schema269 and after exact unused rollback. Injection failure
was atomic, the approved backup stayed unchanged, and the owned RAM fixture
was removed. Catalog checks found no new definers or missing FX foreign-key
indexes. This is local SQL qualification, not hosted platform acceptance.

Nine SDK files passed 358 tests. The 69 new cases also ran against the final
rehearsal's actual synthetic SQL output. Both TypeScript checks and 74 source
boundary tests passed. Targeted lint had zero errors, six test-fixture warnings
and no runtime warnings. Earlier intermediate outputs stay unpromoted.

B04c3 remains in progress. Next is an observed command/review/outcome generation
that atomically publishes expense, FX and receipt facts, followed by durable
client/App integration, copy/export preservation and booking/receipt race
qualification. Existing originals must keep their historical interpretation.
Local schema269 and browser/cache version18 are a preparation target, with
seventeen financial migrations beyond recorded hosted252. Cloudflare, hosted
Supabase, QA and public source are unchanged; no outside-chat action is needed.

## Local schema270 — private atomic FX command and recovery

`family.expense-fx-command.v1` binds the full observed schema269 context to an
operation, expense, author scope, create/replace action and direct/propose
choice. It retains the exact money, historical FX and receipt before-state,
selected file observations and current target/quote evidence. It uses the
existing immutable expense operation journal and resolution tables. The new
private functions are invokers with execution revoked from public, anon,
authenticated and service_role. No public RPC or ordinary application admission
was added. Deletion intentionally requires a later explicit generation.

Direct application and approval commit money, FX and the complete receipt
selection together. Unchanged links keep their original attached time. An
explicit replacement stamps the current linked author/reviewer, never an
impersonated author session. Preservation leaves the complete old fact intact,
including a historical EUR-to-USD rate when today's Trip target becomes EUR.
Identity requires an explicit unit-rate pair; signed refunds use the same exact
minor-unit aggregate. Provider confirmation names the selected immutable quote.
For replacement of an existing qualified fact, an uncommitted compatibility
transition allows the normalized money writer to synchronize its source; the
final journal binding certifies the resulting pair, rate, provenance and actor.
No trigger or permission is disabled, and the transaction exposes no intermediate
state. The complete earlier fact remains in the immutable original.

The acknowledgement distinguishes money, FX and receipt changes. An FX-only
confirmation advances the financial collection without pretending that the
expense header changed. Exact retry returns the stored acknowledgement; outcome
inspection from a current successor session keeps the original author scope.
A cancelled unknown command cannot later publish. Cancelling a review closes
only that attempt; the author proposal and selected-file holds remain until
withdrawal or a fresh explicit resolution. A superseded review cannot invent a
commit acknowledgement. Approval requires a current authorized reviewer and an
active author/membership/Person, while allowing the author's old session to have
expired. Rejection and withdrawal release holds without publishing money.

Pending proposals reuse the existing retained-file holds and cleanup semantics.
New proposal readers redact both stored author scopes, expose a current reader
scope and check Costs/Files authority. Old proposal serializers, financial
exports and budget copying explicitly refuse new FX evidence they cannot
preserve. Older v1/v2 snapshots refuse qualified facts; v3 remains the complete
reader. Old request formats, old operation records and routine owners/ACLs keep
their existing meaning. Copy/export implementation is still required; refusal
is a compatibility safeguard, not completed product functionality.

The final managed-role rehearsal used a fresh owned offline RAM restore. It
passed 356 SQL checks: 106 FX command/recovery/closed-role checks, 87 financial,
56 receipt, 33 upload preflight and 74 bundle checks. All 321 original projections
and 306109 rows were preserved before apply, after schema270 and after exact
unused rollback to269. Failure injection was atomic. Altered grants, use, later
migrations and new dependent objects refused rollback. Existing routine
owners/ACLs were preserved; new helpers introduce no definers, and FX foreign
keys retain leading indexes. The cohort test observes the actual FX mutation
waiting on the root Trip lock; its holder is a direct lock, not an actual
concurrent App snapshot. All synthetic changes rolled back, originals and the
backup remained unchanged, and the RAM fixture was removed.

Ten selected SDK files passed 417 tests; all 59 new command/review/outcome cases
also passed against fresh actual SQL output. The pure SDK prepares immutable
source-bound originals and validates exact composite acknowledgements. It does
not provide a transport or durable dispatch host. Both TypeScript checks and 74
source-boundary tests passed. Targeted lint found no errors or runtime warnings;
ten warnings are test-fixture `any` annotations. These checks do not qualify
hosted Auth/Storage HTTP, the website flow or a compiled App artifact.

B04c3 remains in progress. Continue with versioned FX deletion and preserving
copy/export, then authorized API and durable client/App integration plus
booking/receipt reference-race acceptance. B04d payments and B04e admission
follow; TREK v5.2.2 remains deferred. Local schema270/cache18 has eighteen
financial migrations beyond recorded hosted252. No deployment, hosted setting,
QA account or public source was changed by this checkpoint.

## Local schema271 — explicit deletion with retained originals

`family.expense-fx-delete.v1` is a separate deletion original. It retains the
complete observed money aggregate, frozen FX descriptor and canonical existing
receipt links, along with their observations and author scope. Preparation
requires a live scoped expense and current Costs authority plus Files authority
when links exist. Historical target/provider facts are retained as observed;
deleting an expense does not select a new rate or reinterpret its precision.
Earlier request formats keep their existing qualified-FX deletion refusals.

The new private `family_auth.expense_fx_delete_effects_v1` relation records the
actual executing actor/operation, historical expense/Trip, transaction identity,
original-command hash and hashes of the observed graph and FX fact. It refers
to the existing immutable operation journal through a deferred composite foreign
key. It does not duplicate the full original. An immediate insertion guard
checks the live before-state. Deferred graph constraints require the final
committed direct operation or accepted review and the matching absent live
expense, FX row and receipt associations. Each complete command/review validates
its own graph before returning. Raw parent or qualified-child deletion remains
refused without this exact transaction-bound witness; a standalone child deletion
still cannot leave a surviving expense without its fact. Orphan witnesses and
forged committed acknowledgements cannot replace real execution.

Application checks the retained money/FX/receipt observations before writing,
keeps the existing future-reference refusal, detaches only those live receipt
associations and deletes the expense with its qualified FX child. Receipt files,
shared associations on other expenses and immutable provider quotes remain.
No file Storage delete or cleanup job is issued. Pending deletion proposals
retain the live graph; they need no second file-hold store. Rejection, cancelling
one review attempt and author withdrawal leave the live expense intact. Approval
uses the current reviewer and still requires an active linked, unbanned author,
without impersonating the author's old session.

The deletion acknowledgement certifies the empty money/FX/receipt graph and
separate component flags. Exact lost-response retry and successor-session
inspection return the immutable stored result. The financial collection clock
advances on deletion; the general Trip revision may remain unchanged under its
existing content guard. It is not a substitute for the financial generation.
A new private pending queue and detail expose a current reader scope and redact
both stored author scopes. Older serializers/copy paths refuse new deletion
history rather than omitting it, even after qualified live rows are removed.

Twenty-two new helpers are private invokers, with application execution revoked;
metadata/effect tables have RLS and no application table grants. No public RPC,
provider ingestion, transport, durable host or App admission is added. The SDK
supplies pure source-bound immutable originals and strict context, tombstone,
review and outcome codecs. Real reviewer UI integration still needs binding to
the redacted proposal representation; these private codec tests use the full
synthetic original and do not claim a completed browser review flow.

The final fresh offline managed-role rehearsal passed 460 SQL checks: 104 new
deletion/closed-role cases, 106 prior FX commands, 87 financial, 56 receipt,
33 upload preflight and 74 bundle cases. It preserved 321 original projections
and 306109 rows before apply, after schema271 and after exact unused rollback
to270. A failure injected after physical deletion restored money, FX, links and
the operation namespace. Raw/unperformed/orphan deletions, stale FX/receipt ABA,
unknown future references, banned authors and missing Files authority were
refused. Used/changed/later/dependent/disabled-trigger rollback safeguards passed.
All new foreign keys have leading indexes; new helpers add no definers. The
owned RAM fixture was removed and the approved backup remained unchanged.

Eleven selected SDK files passed 475 tests; all 58 deletion cases also ran
against fresh actual synthetic SQL output. Both TypeScript checks and all 74
source-boundary tests passed. Targeted lint had zero errors or runtime warnings;
seven warnings are test-fixture `any` annotations. These results do not qualify
hosted Auth/Storage HTTP, desktop/phone website acceptance or a compiled App.

B04c3 remains in progress. Next is preserving copy/export for FX/provider facts,
operation history, deletion effects and retention holds, then authorized API and
durable client/App integration plus booking/receipt reference-race acceptance.
B04d payments and B04e ordinary Costs admission follow. TREK v5.2.2 stays deferred.
Local schema271/cache18 has nineteen financial migrations beyond recorded
hosted252. No hosted database, Cloudflare deployment, QA account or public source
was changed by this checkpoint.

## Local schema272 — versioned budget copying and frozen FX provenance

The new private `family_auth.copy_trip_with_fx_v1` route preserves the existing
whole-Trip copy algorithm, permission/session fences, current household choice,
booking remapping and fresh unallocated budget behavior. Its saved result adds
`copy_format: family.trip-fx-copy.v1` and an explicit financial policy: fresh
unallocated estimates, source FX retained only as historical origin, receipts
excluded and financial command history not copied. Existing copy originals keep
their previous meaning; crossing either direction between copy versions with
one operation ID is refused. Exact retry uses the saved result and never creates
a second destination or reconstructs historical facts from newer source data.

`family_auth.expense_fx_copy_origins_v1` is a one-to-one dependent of the existing
immutable money copy origin, keyed by its actor/operation/source expense. The
parent retains the source money hash/revision and destination money template.
The extension retains the complete source FX descriptor and the new template FX
descriptor with their PostgreSQL JSONB hashes. It does not add a second writable
expense or copy provider/file bytes. Insertion checks the actual source and
new estimate, original copy receipt, current linked author and exact hashes;
updates, deletes and truncation are refused. The source Trip lock serializes the
copy with existing FX/cohort writes. Existing routine owners and ACLs remain.

The original frozen conversion can say EUR-to-USD even when today's Trip uses
GBP. Copying retains that evidence without claiming a new GBP quote. The new
estimate's live FX descriptor stays explicitly `legacy_unknown`, with no target,
provider attribution or recording Person. Its inherited scalar remains a
compatibility value requiring a future explicit FX choice before conversion.
Planning prices use the existing current-catalog precision rule only when the
major amount is representable exactly; original precision stays frozen in the
source FX evidence. Lossy precision changes refuse atomically. Payment/split
assignments, receipt links, source commands, deletion effects and file objects
are not cloned. Later source expense deletion cannot erase the saved copy fact.

`get_trip_fx_copy_outcome_v1` returns only the current linked copy author's
complete stored provenance through a current private session and source Trip
access. A successor session can inspect it without relying on an old session.
It exposes a current scope, saved receipt, complete ordered origins and closed
admission. The bound is 8MiB and 10000 origins; it refuses instead of truncating.
The pure SDK freezes and validates this historical data, exact large money,
source/template identities, precision differences, honest unknown destination
FX and the receipt policy. It provides no transport or replay method.

The old v1/v2 expense snapshots cannot express unconfirmed copied conversions;
Trips with this copy provenance require the independent FX-aware v3 reader.
New exact financial export formats are still required: prior exact serializers
refuse requester-owned FX copy provenance instead of silently omitting it.
Legacy inexact format1 keeps its explicitly inexact predecessor semantics.
No new full financial export format, export worker or application route has been
qualified here. Copy integration into the actual website/App remains pending.

The final managed-role rehearsal passed 510 SQL checks: 50 copy/compatibility/
closed-role cases, 106 prior FX commands, 104 prior FX deletion, 87 financial,
56 receipt, 33 upload preflight and 74 bundle cases. It preserved 321 original
projections and 306109 rows before apply, after schema272 and after exact unused
rollback to271. Failure after provenance insertion restored the whole new Trip,
copy receipt and both money/FX origins. Large exact amounts, current/frozen
precision differences, zero-origin copies, legacy unknown facts, cross-version
retry refusal, successor recovery and later source deletion were exercised.
Used/changed/later/dependent/disabled-trigger rollback safeguards passed.
No new definers or unindexed foreign keys were found; private tables have RLS
and no application grants. The temporary RAM fixture was removed; originals,
role records, configurations, sequences and the approved backup were preserved.
The earlier candidate without reader refusal remains unpromoted.

Twelve selected SDK files passed 508 tests. All 33 copy codec cases also passed
against final fresh actual synthetic SQL output. Both TypeScript checks and 74
source-boundary tests passed; targeted lint had zero errors/runtime warnings
and four test-fixture `any` warnings. This is local SQL/SDK qualification, not
hosted Auth/Storage HTTP, desktop/phone acceptance or a compiled App release.

B04c3 remains in progress. Next is the complete managed FX export and reader,
including current/provider facts, requester-owned command/deletion evidence,
copy provenance and retention holds. Authorized API and durable client/App
integration and booking/receipt reference-race acceptance follow, then B04d
payments and B04e ordinary Costs admission. TREK v5.2.2 remains deferred. Local
schema272/cache18 has twenty financial migrations beyond recorded hosted252.
No hosted service, Cloudflare deployment, QA account or public source changed.

## Managed FX export — local schema273

Migration `20261206235018_family_fx_managed_export.sql` adds private managed
schema5 / `family.financial-export.v4`. It extends the complete predecessor
projection with five evidence tables: current FX facts, the closure of referenced
provider quotes, requester-owned deletion witnesses, immutable FX copy origins
and the requester's resolved author outcomes. Rates, amounts, revisions and xid8
transaction identities retain exact string representations. Row counts cover
every table. An empty versioned copy keeps its explicit zero-origin receipt.

Current state, historical acknowledgements and immutable copy snapshots are
independent. Deleting a source does not erase its historical quote evidence.
Only referenced quotes are included; cancelled commands before dispatch do not
establish trusted quote authority. An approved author's original journal remains
`proposed`, so its resolved result is exported separately. The author receives
that result without the reviewer's private command, user or session. Reviewers
retain their own original and result, with only the established redacted
reference to the other author's proposal. No missing context is reconstructed.

The SDK's `fxExport.ts` checks complete current facts, exact provider closure,
copy and deletion bindings, author outcomes and complete pending file holds.
It validates historical results independently of later live data and refuses
missing, cross-scope, duplicate or inconsistent evidence. It is an immutable
data reader; an export does not grant replay, write or recovery authority.
The existing strict FX copy receipt parser is shared without changing its
format or transport. Retained schema1 stays explicitly inexact; schemas2–4 keep
their prior exact contracts and FX reconciliation refusals.

The private request preserves the existing Auth/MFA, linked-Person, Family
manager, single-active-job and audit checks. The existing fenced worker build,
completion retry and requester download checks support schema5. The application
request remains schema4 until the next API qualification. All three new helpers
are private invokers with empty search paths and no app execution grants.
The changed builder retains its owner and ACL. No provider intake, new public
request, rollout switch or application privilege is introduced.

`rollback_family_fx_managed_export.sql` is an exact **unused273** rollback. It
checks the migration ledger, routine definitions/owners/ACLs and installation
authority, restores the predecessor builder, and refuses use, changed grants,
later migrations or new dependencies. A retained schema5 job independently
prevents rollback even if its first-use marker is cleared. Used jobs require
forward recovery rather than removal of retained portability records.

Qualification uses a fresh owned offline RAM restore. The 595 SQL checks cover
47 new export checks and retained money, receipt, preflight, bundle, FX command,
deletion, copy and format4 export regressions. The 54 reader cases also run
against actual synthetic SQL output, including independent author/reviewer
views. The wider selection passes 541 SDK tests across 13 files, both TypeScript
checks and 74 source tests. Runtime lint has zero warnings/errors; the synthetic
tampering-test helper retains one explicit-any warning. Original full-column
projections and duplicate multiplicity, roles, sequences, configuration and
backup bytes remain preserved. The final rehearsal receipt records exact unused
and injected-failure rollback plus cleanup. These are modeled SQL identities and
worker metadata; real GoTrue, Edge/Storage HTTP and integrated browser acceptance
are not newly qualified here.

Next is authorized API transport and durable client/App integration for coherent
v3 reads, FX save/delete/review/outcome, versioned copy and managed export. Then
qualify booking/receipt reference races and actual-service desktop/phone flows.
B04c3 and B04c remain in progress; B04d payments and B04e ordinary Costs admission
still follow. The proposed local target is 273, twenty-one financial migrations
beyond recorded hosted schema252; cache version18 stays unchanged. Public source,
Cloudflare, hosted Supabase and QA accounts are unchanged by this checkpoint.
TREK v5.2.2 remains deferred.

## FX API and SDK author/delete boundary — local schema274

Migration `20261207002901_family_fx_api_boundary.sql` adds eighteen checked
public RPC wrappers and six private invoker helpers. It does not replace any
predecessor routine, alter a financial original or grant direct table access.
The existing business engines still enforce current Auth/session/MFA, linked
Person, Family/Trip access, Costs/Files permissions, original observations,
proposal decisions, transaction effects and exact retries. Public wrappers need
the definer owner to reach the closed private business layer; each has an empty
search path and explicit authenticated-only execution. PUBLIC, anon and
service-role execution are revoked. The private helpers and installation table
have no app grants, and the installation table has RLS with a restrictive deny.

The new `costs.fx` feature uses the established catalog/rollout/Family-preview
model. Its seed is explicitly disabled, missing rows are closed, and an ordinary
Family manager cannot configure this feature or act as a platform rollout
operator. A qualifying Family preview permits new author/delete/review, copy
and managed-export requests; native write controls remain false. The mutation
boundary takes shared catalog/rollout/existing-override row locks before its
business transaction so global disable waits for already admitted work. No
network or upload request is held inside those database locks.

Private FX contexts and originals retain their literal closed admission flags.
The separate `family.expense-fx-api-access.v1` response contains `payload` and
current API `admission`; it does not rewrite the context or pretend an old
original was created with newer availability. Context and proposal readers use
this envelope. The coherent snapshot endpoint returns the established v3
snapshot. Outcome/cancellation and copy-outcome endpoints stay available after
rollout disable, while still enforcing current business authorization.
The new export request explicitly creates schema5 jobs; the old request and
retained versions1–4 keep their existing contracts.

The SDK's `expenseFxRpc.ts` validates the exact allowlist and argument fields
before Auth/network I/O. It captures the server, client object, host lifetime and
current user/session, checks them before dispatch and after success/failure, and
refuses save/review dispatch from a successor sign-in. An authorized successor
can inspect or cancel its exact original. There is no raw-table, actor-override
or legacy RPC fallback.

`expenseFxClient.ts` adds separately typed author and deletion clients. They
validate independent access responses, exact queries, the source-bound immutable
original and its complete captured context. A later context cannot replace an
original. Saved money/FX/receipt results remain exact. Lost responses leave the
original unchanged; unknown outcomes never dispatch an automatic retry. A native
client can inspect an original while its write controls remain closed. The host
must durably retain the original before invoking save: these SDK ports do not
create a queue or claim App journal/startup/publication qualification.

Reviewer RPC transport is covered, but a reviewer SDK/App adapter still needs a
redacted-business validator. The proposal detail intentionally omits the other
author's original Auth/session scopes. Do not fabricate those scopes from the
reviewer in order to satisfy the older complete-parent acknowledgement parser.
Keep the reviewer's current scope, immutable parent reference/business data,
result validation and eventual coherent-current reload separate.

The unused274 rollback checks exact ledger, installation/routine authority,
closed seeded rollout, unchanged history digest and enabled catalog-immutability
trigger. History is stored as a digest, not a second copy of private journals.
Accepted FX commands/resolutions, copy receipts or schema5 jobs prevent rollback
even if the first-use marker is cleared. Changed grants, an operated rollout,
a disabled trigger, a later migration or a new dependency refuse rollback;
unused rollback restores the exact predecessor schema/catalog. Used releases
require forward recovery so their recovery endpoints remain available.

The owned offline qualification covers 727 SQL checks: 132 API/role/preview and
recovery cases plus retained money, receipt, preflight, bundle, FX command,
deletion, copy and export regressions. All eighteen wrappers execute with the
actual authenticated database role and modeled claims. Seventy-three SDK cases
also run against the fresh synthetic SQL wire. The wider selection passes 614
SDK tests across 15 files, both TypeScript checks, 74 source tests, carryover
verification and targeted lint with zero errors/runtime warnings. The synthetic
tampering-test helper retains one explicit-any warning. The original 321
full-column projections, 306109 rows, duplicate multiplicity, roles, sequences,
configurations and backup bytes remain preserved. Qualification includes exact
unused/failure rollback, retained-history safeguards, row-lock serialization
and retirement of the owned RAM fixture. The availability-lock probe uses the
same actual rollout row/shared lock; it does not claim a full API command was
its holder. These are modeled claims, not live GoTrue/Storage HTTP or integrated
browser/App artifact acceptance.

B04c3 remains in progress. Next is the durable App journal and startup/cancel
recovery, reviewer business/result codec, coherent v3 publication and selected
Costs/copy/export UI integration. Booking/receipt reference races and actual
service desktop/phone acceptance follow, then B04d payments and B04e admission.
The proposed local target is 274, twenty-two financial migrations beyond recorded
hosted schema 252; cache version 18 stays unchanged. Nothing in this checkpoint deploys
the migration, changes hosted/Cloudflare/QA settings or publishes public source.
TREK v5.2.2 remains deferred.


## Redacted reviewer SDK and archivev17 checkpoint — 2026-12-05

Source basis: `b275e36ee5972a3a58b64d7dcba43435e3493587`. Local schema274,
cache18 and all 22 pending financial migrations are unchanged. This batch adds
no migration, rollout grant or hosted configuration.

The reviewer receives the immutable **business** original with both author Auth
scopes removed. Shared scope-free validators now check the same complete
money, target, FX provenance, before-state and receipt evidence as the author's
scoped codec. The reviewer original retains only its own actual source/scope,
the redacted proposal and its independent review command. It never constructs
or copies the author's private user/session identity. A historical decision is
validated against the captured business original; later live expense changes
or deletion do not rewrite its evidence. List/detail/review/outcome ports fence
source, identity, session, lifetime and surface across each asynchronous call.
Successor/native inspection and cancellation never authorize replay.

`expenseFxOriginal.ts` and `expenseFxArchive.ts` preserve four distinct dialects:
FX author save, author deletion, save review and deletion review. Archivev17
uses the existing source-scoped queue and preservation key; queue schema2 and
cache18 remain unchanged. It preserves original rows and lossless row hashes,
proposal receipts, cancellation intent and immutable terminal evidence. Unknown
results cannot delete work; cancellation is persisted before a network request;
known results and queued-row removal are archived in one guarded transaction.
The source owner and unchanged queue/journal snapshot are checked before the
write completes. Unrelated domains remain exact. Frozen v16 clients treat v17
as opaque, block replay and refuse to overwrite it. Generic background replay
also explicitly holds all four FX protocols, including recovered rows.

Qualification: **49 SQL checks**, **853 SDK tests** across 27 files, **737 client
tests** across 29 files, **74 source tests**, both TypeScript checks, carryover
and runtime lint (zero warnings/errors). A fresh offline PostgreSQL restore ran
the public functions as the actual authenticated database role with synthetic
claims. Its exact JSON passed **57 reviewer SDK** and **53 journal/compatibility**
cases; these are selections within the SDK/client totals, not additional totals.
Approval, rejection, withdrawal, review cancellation/supersession, successor
recovery with rollout disabled, redaction, and historical results after deletion
are covered. IndexedDB tests cover cold reopen, source/lifetime changes, failed
writes, changed snapshots, tampered bodies/proofs/hashes, terminal immutability
and preserved unrelated work. All synthetic SQL rolled back; the unchanged
routine catalog/ACLs/schema and original 321 projections / 306,109 rows were
verified. Only the nonce-owned RAM fixture was removed.

The private receipt is in the directory selected by
`/private/tmp/family-expense-fx-review274-stage`. Synthetic reference data is
`family-backend/tests/expenseFxReviewSqlFixture.json`. The delivery evidence is
`evidence/trek-521/b04c3-fx-review-journal274.json`.

**Next:** wire dedicated authenticated FX startup inspection/cancellation and
explicit same-sign-in submission to this journal; complete-current v3 publication
must precede selected UI completion. Then integrate Costs/copy/export UI and
qualify booking/receipt reference races and actual service/desktop/phone flows.
The journal library is a foundation, not completed App or UI acceptance. Native
controls, normal Costs admission and release execution remain closed. B04d
payments and B04e admission follow. TREK v5.2.2 is still deferred. Nothing was
published, deployed or changed in hosted Supabase/Cloudflare in this checkpoint.


## Authenticated FX runtime and v3 barrier checkpoint — 2026-12-05

Source basis: `e012ed7dc41eb7ae107dca95f63d05922e7c7b23`. No new migration,
cache store, archive format or hosted grant is introduced. Local schema274,
cache18, archivev17, queue schema2 and the 22 pending financial migrations remain.

`ExpenseFxCommandSession` binds all four original dialects to source, actual
Auth session, Person/Family/Trip, published layer, selected view, repository
lifetime and the real browser/native surface. New submissions retain their
exact original before the first outcome/save/review request. Startup inspection
and explicit cancellation may use a successor sign-in; a save/review resend
requires an explicit retry in the original sign-in. Repeated submission of an
already retained unknown attempt only inspects it. A cancellation marker is
written before the cancellation RPC and survives a lost reply. Competing Trip
work, pending imports/uploads, changed observations, unsupported journal data
or a changed lifetime refuse dispatch without normalizing the original.
Native inspection remains available, but native submission stays closed.

`createAuthenticatedExpenseFxWorkspace` uses the current authenticated browser
RPC boundary, not a legacy table or alternate actor. Observations are held by
the workspace, prepared originals remain immutable, and fresh observations
cannot silently rebase an old request. `createPlannerExpenseFxRecovery` is
connected to the existing startup recovery surface behind a separate local-only
FX qualification flag. It discovers queued/pending originals and a single
archived author proposal, so withdrawal remains possible after restart. A
successor receives check/cancel controls rather than a replay action. Read-only
startup does not create authenticated writers. Multiple ambiguous candidates
remain preserved for explicit selection/export; no arbitrary original is chosen.

A known result is insufficient to retire its live original. The runtime reads
only `family.expense-snapshot.v3`, validates the current scope, Trip and
collection clocks, exact graph at the acknowledged collection revision, and
independent expense/FX revisions. A later legitimate edit/deletion remains a
current state, not a reason to replay historical acceptance. The checked FX
original/proof obtains a specific read-guard exemption; other pending work stays
blocked. The host must stage and publish the complete current Trip under that
guard before the original and immutable outcome are archived atomically. Failed
staging, changed queue rows and interrupted publication retain recovery evidence.
There is no v1/v2 snapshot fallback.

Validation: **851 client tests** across 32 files, including **57 FX runtime**
cases and regression coverage for shared read guards and existing financial
flows; **51 SQL checks**; **57 reviewer SDK cases** against fresh actual SQL;
**74 source tests**; SDK/client TypeScript, carryover and runtime lint (zero
warnings/errors). The fresh database's exact response JSON also passed **110
client cases** (57 runtime plus 53 journal/compatibility); these are selections,
not additional tests to add to the 851. The direct FX create/delete path included
an actual synthetic receipt association. The public RPC wrappers ran as the
authenticated database role with modeled claims, not real GoTrue/HTTP sessions.
Every synthetic row rolled back; schema/routine definitions, owners/ACLs and the
original 321 projections / 306,109 rows were unchanged. The owned RAM fixture
was removed. An earlier capture was an unpromoted fixture while source changed;
only the final frozen rehearsal qualifies this checkpoint.

The final private receipt is selected by
`/private/tmp/family-expense-fx-session274-stage`. Delivery evidence:
`evidence/trek-521/b04c3-fx-session274.json`.

**Next:** wire the actual complete-Trip v3 publisher and selected Costs forms,
then the FX receipt-upload selection handoff, copy and managed export UI.
Publication callbacks were exercised with controlled staging in local tests;
this does not qualify the real UI publisher or a compiled App artifact. The
existing bundle upload handoff is not an FX handoff; pending selections remain
blocked until that explicit integration is completed. Booking/receipt reference
races and real-service desktop/phone acceptance follow. B04c3 remains in
progress; B04d payments and B04e ordinary admission still follow. TREK v5.2.2 is
deferred. No source was published and no Supabase/Cloudflare/QA settings changed.


## Complete Trip publication and Costs display checkpoint (schema274 unchanged)

The real complete-Trip cohort now accepts a strictly parsed v3 financial read,
including current receipt/file metadata and the immutable historical FX fact on
each expense. The v3 read shares the established source, current sign-in,
Family/Person, selected Trip, published-layer, revision, abort and lifetime
fences. An older wire format cannot substitute for v3. Temporary v1/v2 monetary
projections only reuse existing exact validation; they are neither fallback RPCs
nor separately retained financial sources.

The selected expense workspace exposes dedicated observed FX save, deletion and
review controls. Every submission obtains the real selected-Trip publication
lease. Both the observed current state and the rebuilt full bundle must agree
on scope, Trip/currency, collection/expense/FX revisions, money, receipt links,
current Files metadata and native projected facts before the store changes and
the original retires. Failure to stage Files, a changed server or an incoherent
cohort leaves the original retained and holds the Trip. Reopening after a failed
publication discovers the original through the actual startup recovery path;
checking its committed outcome publishes the complete current Trip without
sending a second save.

Desktop and phone Costs rows preserve the recorded target, precision, rate
**direction** and provenance. Family rates multiply target units per source;
the TREK scalar helper divides a rate whose target is implicitly the current
Trip currency. Routing explicit Family facts through that legacy helper would
invert rates and reinterpret historical targets after a Trip currency change.
The shared Costs model now uses exact minor-unit conversion and rounding in the
recorded target before any live display conversion. CSV Trip amounts preserve
that historical leg even when the display currency equals the source. Unknown
legacy targets remain explicitly unknown and use a current estimate; a stored
scalar alone is not evidence of the old target. Original-currency display stays
as entered. Tagged rows do not invoke the legacy missing-rate healing writer.
Both row layouts show an Exchange rate basis explanation.

Validation: **1,864 client tests across 79 files**, including 18 actual cohort,
selected publisher, reopened recovery and reader-fence cases; 14 projection and
publication refusals using the previous accepted PostgreSQL response (with a
synthetic receipt); and desktop/phone component coverage of the recorded amount
and provenance. Client/SDK TypeScript, runtime lint (zero warnings/errors),
carryover and the 74 source tests pass. The production web bundle compiles.
This is controlled-transport/component verification, not real GoTrue/HTTP,
rendered-browser or exact-artifact App acceptance. The SQL fixture is copied
byte-for-byte from the preceding accepted schema274 rehearsal; **no new SQL
rehearsal or hosted inspection was run**, and its 51 predecessor SQL checks are
not counted as new tests. No backend implementation or schema changed.

The private checkpoint is selected by
`/private/tmp/family-expense-fx-publisher274-stage`; delivery evidence is
`evidence/trek-521/b04c3-fx-publisher274.json`.

**Next, within B04c3:** integrate existing v1/v2 financial-original recovery with
the complete v3 cohort before admitting a mixed workload, then selected FX forms
and the FX receipt-upload selection handoff. A qualified older original must not
be replayed or retired from a reduced read. Copy and managed-export UI, booking
and receipt reference races, and real-service desktop/phone acceptance follow.
The normal application profile has not enabled FX admission; native writers and
ordinary Costs entry/edit admission remain closed. B04c3 stays in progress;
B04d payments and B04e ordinary admission still follow. TREK v5.2.2 is deferred.
No source was published and no Supabase, Cloudflare or QA settings changed.


## Older financial originals in the v3 cohort (schema274 unchanged)

Old expense saves/deletes and reviews, receipt links and reviews, and compound
expense/receipt originals and reviews now select the complete v3 financial read
when the owning cohort is FX-enabled. A shared read/publication capability keeps
the old command dialect, original body, operation ID, author session, observations
and receipt set unchanged. This is not a command migration or a new retry.
Non-FX cohorts retain their existing v1/v2 behavior.

In FX mode an older response, malformed FX facts or closed qualification cannot
fall back to an older RPC or reduced publisher. Existing money/receipt outcome
checks can consume temporary validated views, but the complete v3 graph goes to
the explicit FX publisher. It must pass the full money/receipt/FX projection
checks before archival. This mode is carried through the selected workspace,
its receipt/bundle/reviewer children, and startup recovery. A lost selected save
or review response recovers by inspection without sending a second mutation.
A successor sign-in can inspect retained work without acquiring permission to
replay the predecessor's write.

An older bound receipt-upload original also retains its existing registration
and ownership checks. After full v3 publication validation, a temporary receipt
view supplies only its established Files binding proof. Missing current file
proof or a changed projected FX fact leaves the command and registered media
intact. The FX command's own upload-selection handoff remains separate future
work; this checkpoint qualifies recovery of an already bound older original.

The pending withdrawal rule now lives in the expense runtime itself, applying
across all read formats. If cancellation is armed but the outcome remains
`proposed`, it durably preserves that outcome in the pending cancellation
journal and holds publication. It cannot return a completed refresh, resend the
save, or lose the original while waiting for withdrawal. Moving the original
from the live queue into that pending journal is not terminal completion.

Validation: **1,900 client tests across 80 files**, including 36 new cases:
10 read/parser qualification cases and 26 older-original, selected-caller,
startup, publication-refusal and bound-media cases. The actual Trip publisher
and store retain all modeled current FX facts for older saves/reviews, including
lost responses. Receipt and compound-workspace cases cover both author and
reviewer originals, successor inspection and failed full staging. Both TypeScript
checks, runtime lint (zero errors/warnings), carryover, the 74 source tests and
the production web compilation pass. Service transport is controlled; the
existing accepted PostgreSQL response is reused in parser tests. No new SQL
rehearsal, hosted inspection, migration, backend implementation change or
real-service/browser/App acceptance is claimed.

The private checkpoint is selected by
`/private/tmp/family-expense-fx-legacy274-stage`; delivery evidence is
`evidence/trek-521/b04c3-fx-legacy274.json`.

**Next:** selected observed FX forms, then the FX receipt-upload selection
handoff, copy and managed-export UI. Booking/receipt reference races and
real-service desktop/phone acceptance still precede B04d payments and B04e
ordinary Costs admission. B04c3 remains in progress; native writers and normal
FX/Costs admission stay closed. TREK v5.2.2 remains deferred. Source publication,
Supabase, Cloudflare and QA are unchanged.


## Selected FX expense form (schema274 unchanged)

The selected local desktop and phone New Expense entries now use the FX command
workspace for a new expense or proposal. The opening reads the canonical Trip
header and explicitly qualified currency catalog. It refuses an unset Trip
currency instead of using the native projection's USD display fallback; unknown
minor-unit precision is never supplied by the browser. The target stays fixed
for that mounted draft. A later Trip-currency change requires reopening rather
than reinterpreting its rate.

The form provides a source currency, exact entered amount, target-per-source
manual rate, optional explicitly UTC effective time, and exact converted-total
preview. Same-currency expenses use identity rate 1. Shared SDK BigInt arithmetic
handles both draft and historical conversion with the existing single signed
half-away-from-zero rounding. Draft calculation supplies no timestamp, actor,
provider provenance or historical FX fact; historical conversion still requires
a qualified stored fact. Provider quote ingestion is not enabled by this UI.

Save and proposal attempts capture one immutable desired body, selection,
operation identity and saved-receipt set. The actual selected workspace obtains
fresh observations and retains the original before its mutation. Full v3 Trip
publication must succeed before the form reports completion. A lost response
holds the entered values; duplicate clicks and a changed draft cannot create a
second original or resend the mutation. Recovery inspects the retained original.
Existing saved receipts can be linked; new receipt bytes remain visible and
block submission until explicitly removed or saved separately in Files. The new
FX upload-selection handoff is still the next integration unit.

The form and workspace lifetime guards now install during layout commit, before
the visible form can receive its first input. A new regression reproduces the
previous early submission refusal and verifies the guarded first attempt.
The extracted private lifetime guard protects both form versions. The entry also
retires pending catalog/header reads on private-session end, preventing a late
read from mounting a new form after that event. The non-FX form retains its prior
command path. Existing-expense editing and ordinary application entry admission
remain B04e; this selected local route does not enable native writers.

Validation for this checkpoint is recorded in the associated local proof and
`evidence/trek-521/b04c3-fx-form274.json`. It includes the manual/identity form,
allocation, source precision, canonical unset currency, late-read retirement,
saved receipts, immutable lost-result behavior, actual desktop/phone entry
components, and the selected FX workspace with complete store publication under
controlled transport. No new SQL, RPC or migration is introduced. The shared SDK
arithmetic extraction and its carryover hash are included in the source review.
This does not claim real Auth/HTTP, rendered-browser or exact App acceptance.

Validation: **1,978 client tests across 84 files**, including 78 new cases;
**452 SDK tests across 10 files**, including five new draft-arithmetic cases;
both TypeScript checks; runtime lint with zero errors or warnings; carryover;
74 source tests; and MapLibre-only production web compilation. The opening
regression is reproduced before the guard fix and passes afterward. Service
transport remains controlled and rendered-browser acceptance is still pending.

The private checkpoint is selected by
`/private/tmp/family-expense-fx-form274-stage`.

**Next:** the FX receipt-upload selection handoff, then copy and managed-export
UI, booking/receipt reference races, and real-service desktop/phone acceptance.
B04c3 remains in progress. B04d payments and B04e ordinary Costs admission follow;
native writers and normal FX admission stay closed. TREK v5.2.2 remains deferred.
No source is published and Supabase, Cloudflare and QA remain unchanged.


## FX receipt draft preservation (schema274 unchanged)

New retained receipt selections can now use
`family.expense-upload-selection.v2`. The parent contains the exact FX selection,
including the target currency/precision, rate and provenance. The desired expense
body, source precision, publication choice, author scope, and independently
hashed upload identities remain bound to that parent. This is a non-executable
local draft, not a financial original or a historical FX fact.

Retention requires both the existing current upload preflight and an explicitly
admitted current FX context. It compares their complete base money observations,
the exact desired body and FX selection, scope, expense identity, current target
and precision, and relevant direct/proposal authority. An existing expense or
unselected receipt set is refused. Both reads are repeated after file conversion
and hashing. Input snapshots precede the first await; the local FX qualification,
owner and write guard are checked again inside the short atomic transaction.
The parent and all byte rows commit together or all roll back.

The v1 draft shape and producer remain unchanged. The legacy bundle binder now
explicitly refuses v2 even when every common field would match a valid legacy
bundle. Existing registration and handoff paths stop before their request
preflight for v2; no callback currently exposes this new retention path through
the authenticated FX workspace or the selected form. A dedicated FX registration
and command-binding path must follow before that form enables new receipt bytes.
Provider quote intake is not enabled by this preservation support.

A v2 draft remains pending even if its individual uploads are marked confirmed;
legacy financial evidence cannot retire it. Existing planner/File admission
continues to block on that pending draft. Own-device inspection and withdrawal
use the same original hash and retained bytes, preserve the old sign-in scope,
and never delete media or create a financial command. A financial original takes
precedence over local withdrawal. Generic Original Work export preserves the v2
row and each byte unchanged, including the existing segmented binary container.
No automatic restore, registration, replay or remote cleanup is introduced.

No table, index, key, SQL function, RPC, migration or SDK implementation changes
are needed for this preservation step. The IndexedDB table shape stays v18 and
the financial command journal stays v17. The new row discriminant is strict;
older readers treat it as unsupported protected work, while the existing opaque
export container preserves unknown rows. Known v1 originals are not rewritten.

Validation is recorded in `evidence/trek-521/b04c3-fx-upload-draft274.json` and the
private checkpoint selected by `/private/tmp/family-expense-fx-upload-draft274-stage`.
The 32 new cases cover exact manual/identity/time retention, current-context
refusal, late qualification closure, partial-retention rollback, racing tabs,
source switches, a cold successor sign-in, read-only inspection, local withdrawal,
confirmed-but-pending files, legacy-route refusal, and an independently decoded
17 MiB binary export. Remote transport is controlled; no real-service, browser
or App acceptance is claimed.

**Next:** dedicated FX receipt registration and immutable FX command handoff,
then full v3/Files publication and closure, recovery and selected-form wiring.
Copy and managed-export UI, booking/receipt reference races, and real-service
desktop/phone acceptance still precede B04d payments and B04e ordinary admission.
B04c3 stays in progress. Native writers and normal FX admission stay closed;
TREK v5.2.2 remains deferred. Supabase, Cloudflare, QA and source publication are
unchanged.


## FX receipt registration (schema274 unchanged)

The dedicated FX registration session now consumes only v2 retained selections.
The legacy v1 wrapper and the FX wrapper share one registration engine; the v1
route retains its prior admission and still refuses v2. The FX route recognizes
preserved legacy parents without reinterpreting them, requires web qualification,
and rejects native execution. Upload permission checks no longer require the
legacy native-control flag for an FX web draft. The FX API's own native-control
flag remains explicitly false.

Fresh upload admission and the exact retained FX selection are checked around
every finalizer lookup, byte upload and finalization request, including failed
replies. Those checks bind current source/client, sign-in, Family/person/Trip,
permissions, target, precision, desired body and observations. Local byte and
parent descriptors are compared under the existing exclusive queue lock; the
immutable Blob is fully checked before sending, and the complete selection is
read and checked again before reporting registration. Financial originals,
withdrawals, source/actor drift or unrelated pending work stop the attempt.

Registration uses the existing write-once upload path, asks the finalizer first,
and only sends bytes after its explicit object-missing reply. A failed host/FX
request fence cannot masquerade as that reply. Lost upload/finalization replies
and local receipt-write failures recover by looking up the same original path.
Completed child registrations survive a cold successor sign-in and are skipped
on an explicit resume. Competing tabs serialize; no overwrite, delete, financial
preparation, file confirmation or Trip publication is performed.

The actual authenticated FX workspace now exposes guarded retained-upload read,
retention and registration methods using the existing authenticated upload
preflight, FX context and resumable file adapters. They pin the captured Auth
identity and current source; retention requires an explicit FX selection and
rejects native writes. This is not yet exposed through the selected form or
ordinary application entry. The v2 parent remains pending after registration,
and the result still requires a current Files read and dedicated financial
binding before completion.

Validation is recorded in `evidence/trek-521/b04c3-fx-registration274.json` and the
private checkpoint selected by `/private/tmp/family-expense-fx-registration274-stage`.
There are 41 new cases covering direct/proposal registration with native controls
closed, lost replies, cold successor recovery, local durability failure, each
permission gate, target changes at each request boundary, source/client/identity
changes, offline/read-only refusal, duplicate actions, competing tabs, preserved
legacy drafts, duplicate returned IDs, corrupt bytes, withdrawals and financial
work appearing during lookup. The actual authenticated adapter is exercised with
controlled Storage/finalizer and SQL-derived read envelopes. No real Auth/HTTP,
Storage-service, browser or exact App acceptance is claimed.

Validation: **2,051 client tests across 86 files**, including 41 new cases;
both TypeScript checks, zero-error/warning runtime lint, carryover, 74 source
tests and the MapLibre-only production compilation pass.

No Supabase table, SQL function, RPC, migration or SDK implementation changes are
introduced. Schema274, IndexedDB18, archivev17 and mutation schema2 stay unchanged.
The upload originals, FX selections and earlier financial originals are retained
in their existing dialects and bytes.

**Next:** immutable FX financial handoff, full v3/Files publication and closure,
recovery, and selected-form receipt wiring. Copy and managed-export UI,
booking/receipt reference races and real-service desktop/phone acceptance still
precede B04d payments and B04e ordinary admission. B04c3 remains in progress;
normal/native admission stays closed and TREK v5.2.2 remains deferred. Supabase,
Cloudflare, QA and source publication are unchanged.


## FX receipt financial handoff preparation (schema274 unchanged)

The dedicated FX handoff now binds a registered v2 receipt selection to one
canonical FX create original. It verifies fresh upload permission, current Files
metadata/lifecycle evidence and the exact FX observation before retaining the
financial request. Source/client, sign-in, Family/person/Trip, target, precision,
manual or identity rate and provenance, desired body, receipt IDs and lifecycle
hashes must agree. A preparer cannot substitute another actor, request, rate,
publication or observation. Mutable observation aliases are compared again
around the retention hook and preparer.

The FX and legacy wrappers share the existing exclusive-lock and durable-retention
state machine. The legacy wrapper still accepts only v1 parents and preserves its
prior admission. The FX wrapper accepts only v2 as its selected parent, recognizes
preserved v1 work without rewriting it, and rejects native execution. An archive
entry belonging to another command domain cannot be replaced under the same ID.
No queue schema, archive format or IndexedDB table change is introduced.

Preparation reads and hashes the retained upload bytes, requires every child to
be registered, and retains the financial original atomically after checking the
exact parent, child descriptors, queue and archive. Duplicate actions and racing
tabs return one original. A lost local preparation reply, reopened database or
successor sign-in recovers its unchanged body and original author session; it
never rebuilds an already retained request from a new context. A failed local
retention transaction preserves all registered receipts and leaves no partial
financial request. Once the financial original exists, local draft withdrawal
refuses to discard the retained work.

The actual authenticated FX workspace exposes guarded
`retainedUploads.prepare(id)` using the authenticated Files and FX reads and the
existing SDK observation identity. This prepares and retains only. It does not
send a financial command, confirm a file, publish a Trip, clean up media or wire
the selected form. A direct retry remains blocked by the pending receipt parent
until its full v3/Files publication and completion path is qualified. The v2
parent and registered child originals deliberately remain pending and preserved.

Validation is recorded in `evidence/trek-521/b04c3-fx-handoff274.json` and the
private checkpoint selected by `/private/tmp/family-expense-fx-handoff274-stage`.
The 52 new cases include direct/proposal preparation, duplicate/racing actions,
cold successor recovery, interrupted local retention, permission and evidence
mismatches, substituted originals, source/client/session/database drift,
read-only/offline refusal, withdrawal/corruption protection and the actual
authenticated adapter. The 141 focused tests include the legacy handoff and FX
registration suites. Transport and server responses are controlled; no real
Auth/Storage service, browser or exact App acceptance is claimed.

No SQL function, RPC, migration or SDK implementation changes are introduced.
Schema274, IndexedDB18, archivev17 and mutation schema2 remain unchanged.

**Next:** connect this exact retained FX original to financial dispatch, full
v3/Files publication and atomic completion, then recovery continuation and
selected-form receipt wiring. Copy and managed-export UI, booking/receipt
reference races and real-service desktop/phone acceptance still precede B04d
payments and B04e ordinary admission. B04c3 remains in progress; normal/native
admission stays closed and TREK v5.2.2 remains deferred. Supabase, Cloudflare, QA
and source publication are unchanged.


## FX receipt dispatch and completion (schema274 unchanged)

The FX command runtime now recognizes the exact registered v2 receipt selection
bound to its canonical create original. It exempts only that selection from the
pending-upload barrier; unrelated financial originals, imports, receipt parents,
registered uploads and changed descriptors still block. The legacy reader remains
v1-only. New receipt-backed FX requests continue to require current FX admission
and a freshly observed context matching the retained request exactly. They are
not rebuilt when permissions, rates, targets or sign-in change.

The authenticated FX workspace exposes explicit retained-upload `submit`,
`inspect` and `cancel` actions. Each reads and binds the existing financial
original from the live queue or checked journal; absence or corruption refuses
the action instead of preparing a replacement. Submission first inspects the
operation's outcome and only retries an unknown same-session request. Duplicate
actions coalesce, conflicting actions refuse, and separate workspace instances
serialize through the existing exclusive lock. A lost save reply is recovered
through outcome inspection without another financial send. A successor sign-in
can inspect or cancel its predecessor but cannot submit that unknown request.

Completion passes the exact original and current result through the planner's
existing full v3 publication guard. It additionally requires matching current
Files lifecycle/descriptor evidence for the selected receipts. The existing
publisher checks the complete money/receipts/FX cohort before using the temporary
receipt-only view for file association checks. Missing, stale, purging or changed
Files evidence cannot publish or complete the selection. Failed publication
keeps the financial original and registered bytes available for a later explicit
inspection.

After successful publication, a single local transaction writes the checked FX
financial journal, confirms the selected file registrations and removes only the
live financial queue row. It retains the parent, byte originals, descriptors,
registration outcomes and exact financial request/proof. Transaction failure
rolls back confirmation and archival together. Closure now rereads and hashes
the currently stored bytes as well as the previously captured Blob before this
short transaction; the same strengthened check also protects legacy v1 closure.
A v2 parent becomes settled only with its own checked non-pending FX journal,
correct row digest, exact parent/request/receipt binding and all child uploads
confirmed. A legacy result, individual registration or terminal proof alone
cannot settle it. A proposal with an armed cancellation remains pending until
the terminal outcome is observed and published.

Validation is recorded in `evidence/trek-521/b04c3-fx-completion274.json` and the
private checkpoint selected by `/private/tmp/family-expense-fx-completion274-stage`.
The 39 new cases exercise the actual authenticated adapter, IndexedDB retention,
direct/proposal dispatch, terminal outcomes, cancellation, lost replies, cold
successors, duplicate/racing actions, denied/changed contexts, unrelated work,
publication/transaction failures, stale Files evidence, late metadata/byte drift
and corrupted journals. The 290 focused checks include the existing FX command,
legacy receipt workspace and retained FX handoff suites. Server financial/Files
responses and publication callbacks are controlled. This does not qualify a live
SQL/Auth/Storage flow, rendered browser, complete App artifact or ordinary UI
admission.

No SQL function, RPC, migration or SDK implementation changes are introduced.
Schema274, IndexedDB18, archivev17 and mutation schema2 remain unchanged.

**Next:** recovery continuation and selected-form receipt wiring, followed by
copy and managed-export UI, booking/receipt reference races and real-service
integration and desktop/phone acceptance. B04d payments and B04e ordinary
admission still follow. B04c3 remains in progress; normal/native admission stays
closed and TREK v5.2.2 remains deferred. Supabase, Cloudflare, QA and source
publication are unchanged.


## FX receipt form and cold recovery UI (schema274 unchanged)

The qualified FX expense form now accepts new receipt files. It freezes one
complete input, including file references, allocation, source/target precision,
rate and provenance, before asynchronous work. Under the owned planner command
lease it checks retention readiness, preserves the v2 parent and bytes, registers
the receipts, prepares the bound financial original and explicitly submits that
original. Lifetime checks separate each stage. Duplicate clicks reuse the same
attempt; an uncertain or failed stage stays held rather than reopening the form,
rebuilding a request or repeating earlier stages. Existing receipt-ID saves keep
their prior FX path. Mixed existing receipts/new files, empty files and oversized
selection counts refuse before admission.

Draft recovery chooses the financial dialect from the retained parent. A v2
selection uses the FX registration/handoff engines and FX archive, while v1 keeps
the legacy route. The FX host adapter accepts the existing fenced recovery owner
so explicit upload/preparation works before the native Trip has been published.
A supplied owner must match the Trip; source, disposal, qualification and native
surface checks still apply. The planner's FX feature setting also gates these
actions. No SQL permission or ordinary production admission is inferred from a
local recovery record.

Cold inspection remains local and shows the saved conversion direction/rate and
receipt progress. Upload continuation and financial preparation are separate
explicit buttons; neither submits an expense. A successor can resume partial
registration and, while no financial original exists, prepare one current-session
original with the retained selection's exact rate and bytes. Once another tab or
an interrupted preparation has retained the financial request, stale draft
buttons discover it without Auth, a new observation or replacement preparation,
and the panel redirects to existing FX financial recovery. Local checking and
withdrawal preserve bytes; read-only/offline modes retain their prior boundaries.
Closing the panel during an upload stops subsequent requests.

Validation is recorded in `evidence/trek-521/b04c3-fx-ui274.json` and the private
checkpoint selected by `/private/tmp/family-expense-fx-ui274-stage`. There are 33
new cases: 11 selected-session cases, two mounted form file-picker cases, 18
FX cold-recovery cases and two rendered direct/proposal saves through the actual
planner workspace, authenticated adapter, local upload protocol and financial
completion path. The existing 39 command/completion cases and 142 legacy receipt
workspace cases remain in the regression selection. Rendered forms/panels use
React DOM in the test environment; financial/Files replies and final planner
publication callbacks are controlled. This is not live SQL/Auth/Storage,
real-browser desktop/phone or exact App artifact acceptance.

No table, SQL function, RPC, migration or SDK implementation changes are
introduced. Schema274, IndexedDB18, archivev17 and mutation schema2 are unchanged.

**Next:** copy and managed-export UI, booking/receipt reference races and
integrated real-service and desktop/phone acceptance. B04d payments and B04e
ordinary admission still follow. B04c3 remains in progress; production/native
admission stays closed and TREK v5.2.2 remains deferred. Supabase, Cloudflare,
QA and source publication are unchanged.


## Managed FX export UI (schema274 unchanged)

The existing Family administration export panel can request the schema5 FX
export through `request_family_fx_export_v1` under the existing local FX
qualification. It uses the fenced authenticated SDK adapter and requires the
exact queued-job receipt, matching Family and schema version. Invalid, denied,
older or changed responses never fall back to the predecessor request. Native,
offline, source, private-session and view-lifetime boundaries remain in force.
An already active job disables new requests. After a lost acknowledgement the
panel refreshes the managed job list so the queued job is visible without an
automatic repeat send.

Completed jobs remain downloadable independently of the new-request flag.
For schema5, the latest completed job's digest and byte count must match the
signed download grant before any file fetch. The existing credentials-omitting
file download checks the original Blob's length and SHA-256 before delivering
those same bytes. It does not parse/reserialize JSON or apply the small SDK
graph-reader bound to a managed artifact. Permission, Family, session, view or
job-descriptor changes during the request/read/hash prevent delivery. Older
export jobs keep their existing download path.

The 39 new controlled-transport cases cover the versioned request, closed and
changed contexts, denied/older replies, manifest and byte integrity, expired
view lifetimes, permissions lost during file reads, and rendered Family admin
request/download flows. The existing seven admin export cases also remain in
the 92-file, 2,221-test financial regression selection. The SQL-produced schema5
fixture is checked independently by the SDK reader; browser delivery preserves
its original bytes. This does not qualify a live worker/Auth/Storage export,
real-browser desktop/phone acceptance or an exact App artifact.

No table, SQL function, RPC, migration or SDK implementation changes are
introduced. Schema274, IndexedDB18, archivev17 and mutation schema2 are unchanged.
Validation and the source receipt are recorded in
`evidence/trek-521/b04c3-fx-export-ui274.json` and the private checkpoint selected
by `/private/tmp/family-fx-export-ui274-stage`.

**Next:** the copy UI needs a durable original/outcome recovery record before
using the FX-aware copy route. The predecessor's transient operation ID is
insufficient for closing/reopening a dialog or recovering after a lost reply;
an absent/forbidden outcome must not authorize a repeat send. Complete that
copy path, booking/receipt reference races and integrated real-service and
desktop/phone acceptance before B04c3 closes. B04d payments and B04e ordinary
admission follow. Production/native admission stays closed; TREK v5.2.2 remains
deferred. Supabase, Cloudflare, QA and source publication are unchanged.


## Durable FX copy journal (local archivev18; SQL schema274 unchanged)

A new copy original retains the operation ID, exact title, source origin and
complete source Trip/Family/person/user/sign-in scope. Queue retention and its
prepared journal entry commit in one IndexedDB transaction. A lossless row digest
binds the original metadata as well as its command. Existing source Trip edits,
import originals, pending preservation entries and reused operation IDs prevent
new retention. The journal grants no copy permission and performs no HTTP call.

An explicit dispatcher must commit the attempted marker before sending. Only one
competing transition can mark a prepared original. After that marker, the original
is held for outcome inspection, including when a crash happened before HTTP could
start. It cannot be rearmed or withdrawn as an unsent request. Prepared originals
can be withdrawn locally; their exact request and withdrawal proof remain saved.
This is not a server cancellation endpoint.

Completion requires the complete versioned SQL outcome, including all historical
FX origins and its fresh/unallocated, receipts-excluded copy policies. Operation,
source Trip, account, Family, person and the caller's current inspection scope
must match. A successor sign-in can preserve the checked outcome without
rewriting the original sign-in. Missing, denied, legacy, partial or mismatched
responses cannot complete or clear a copy. Later inspection cannot change a
terminal receipt or historical provenance. This storage primitive expects its
caller to qualify the authenticated transport separately.

Outcome retention and removal of the exact live row share one transaction; any
failure leaves both untouched. Snapshots and comparisons preserve metadata types,
present undefined fields and signed zero. Stale contexts, changed rows/proofs,
missing live rows, foreign owners, read-only mutation attempts and unsupported
future journals refuse without cleanup. Generic queue flushing neither sends nor
reclaims copy originals, including orphaned or stuck-syncing rows. Original-work
export retains the original and complete outcome even after the live row is gone.

The shared preservation key now supports archivev18 with a `trip_fx_copies`
domain. Every older format remains byte-for-byte unchanged when no copy domain
exists. Once v18 is used it remains v18, even when its copy list is emptied.
Frozen v17 clients hold it opaque and refuse mutation; they do not downconvert it.
No IndexedDB store or database-version migration is needed: the native database
stays at18 and the mutation queue stays at format2. No SQL, RPC, SDK implementation
or Supabase migration is changed.

The 71 new cases cover the journal, atomic rollback, competing attempt markers,
complete SQL-produced outcomes, successor scope handling, exact metadata,
malformed/foreign records, orphaned replay holds, older-client compatibility and
original-work export. The 98-file regression selection contains 2,346 passing
tests. These are local storage/protocol checks, not authenticated HTTP, rendered
copy UI, real-browser or exact App artifact acceptance. Evidence is recorded in
`evidence/trek-521/b04c3-fx-copy-journal274.json` and the private checkpoint selected
by `/private/tmp/family-copy-journal-ui274-stage`.

The current copy outcome RPC returns the same refusal for an absent receipt and
lost access, and provides no cancellation result. An attempted request that never
reached the server therefore has no authoritative terminal recovery result yet.
Before UI admission, qualify an exact-original retry or authoritative
outcome/cancellation contract. A refusal alone must never release a held request
or authorize a replacement operation. This is a backend/protocol prerequisite,
not evidence that the local journal completes the user-facing copy flow.

**Next:** qualify that attempted-copy resolution contract, then connect a fenced
authenticated dispatcher and explicit desktop/phone copy/outcome recovery.
Qualify current Files/reference checks and lost-acknowledgement recovery before
switching the copy route. Existing production copy behavior is unchanged. B04c3 remains in
progress; B04d payments and B04e ordinary admission follow. Production/native
writers stay closed, and TREK v5.2.2 remains deferred. Supabase, Cloudflare, QA
and source publication are unchanged.


## Explicit exact-operation copy retry contract (schema274 unchanged)

The existing SQL copier already serializes by actor/operation and commits the
new Trip, proposal, provenance and immutable receipt in the same transaction.
Its stored receipt binds Family, person, source Trip, exact title and dialect.
A separate explicit retry can therefore reuse the same saved operation: a
committed request returns its receipt, while a request that never arrived or
rolled back creates at most one copy. An absent/denied outcome never triggers
that retry, releases the original or authorizes a replacement operation.

This resolves the API-contract prerequisite recorded above without a new table,
migration, cancellation state or new write privilege. Cancellation after an
attempt is not offered. Closing recovery keeps unresolved original work. The
source Trip/title are the saved intent; the first successful server transaction
determines the copied source snapshot. Once committed, retries keep that frozen
copy and provenance even after the source changes.

The shared SDK now has explicit submit/retry/inspect methods and a versioned RPC
port. Initial submit requires the original sign-in. An explicitly requested retry
may use a successor sign-in of the same author, Family, person and source Trip,
with fresh private-session/proposer/feature authority enforced by SQL. That
copy-specific rule does not permit resubmitting an unknown expense or booking
command. The saved original sign-in, operation ID, source and title are never
rewritten. A copy retry does not rearm the local attempted marker.

The client checks source origin, current scope, surface, view lifetime and
separate dispatch admission before/after every asynchronous stage, including
failed calls. Native dispatch is refused. It compares the returned receipt with
a complete checked outcome before exposing success, and never uses a legacy
copy route, a replacement operation or a fallback triggered by an error.
Inspection remains available after dispatch is disabled. The canonical original
parser and outcome binding are shared with the existing local journal.

Qualification exercised the actual authenticated SQL role with synthetic claims
in a nonce-owned offline RAM restore. The 23 SQL checks include concurrent
callers waiting on the exact copy lock, successor retry, rolled-back transactions,
immutable outcomes, mismatched requests, foreign Family denial, expired private
sessions, and disable/read behavior. All 321 captured original projections retain
their complete columns and duplicate multiplicities; additional synthetic rows
existed only until the disposable container was removed. Backup, routine catalog,
roles, configurations and protected preexisting containers remain unchanged.
This is modeled SQL Auth, not live GoTrue or HTTP fault acceptance.

The 38 new SDK cases pass both the committed SQL fixture and the fresh rehearsal
records. The selected regressions contain 2,346 client cases and 490 SDK cases;
71 existing local copy-journal/compatibility cases remain covered. Both TypeScript
checks, targeted lint, source checks and the MapLibre build pass. Evidence is in
`evidence/trek-521/b04c3-fx-copy-retry274.json`; the private checkpoint is selected
by `/private/tmp/family-copy-retry-ui274-stage`.

The existing private-source exclusions are preserved. One new exact exclusion
covers the private offline SQL qualification source; complete website/SDK/build
source remains retained. Local archivev18, IndexedDB18, mutation schema2 and the
22 pending financial migrations are unchanged.

**Next:** connect the authenticated dispatcher to the retained copy journal.
Capture the current verified Auth identity for the RPC fence; successor retry
must bind that current identity while preserving the old original scope. Apply
current source Trip/Files/reference checks and the correct initial-submit versus
explicit-retry rules before wiring desktop/phone copy and outcome recovery.
Ordinary/native admission remains closed. B04c3 service/browser/reference-race
acceptance, B04d payments and B04e ordinary admission follow. TREK v5.2.2 remains
deferred. Supabase, Cloudflare, QA and source publication are unchanged.


## Latest checkpoint — scope-bound copy transport (staged schema275)

The new v2 copy and outcome wrappers validate the complete expected current
published scope against the SQL-verified private session and current source
Trip access. The copy response must match its immutable actor/operation receipt,
including Family, Person and source Trip. This closes a gap where the captured
client identity was absent from the RPC payload. A successor retry supplies its
current scope separately; the original operation, title and saved sign-in stay
unchanged. The SDK refuses the unbound predecessor copy endpoints. Existing
SQL business engines, idempotency and predecessor definitions/ACLs are preserved.

The disposable offline restore passed 52 SQL checks, including stale/mismatched
caller scope, successor retry, reply/receipt mismatch, actual concurrent callers,
feature-disable inspection, atomic migration failure, exact unused rollback and
refusals after use, authority change, later receipt or dependent view. The 321
captured original projections preserve all columns and duplicate multiplicities.
Temporary synthetic rows and the owned container were removed; retained backup,
roles/configurations and protected preexisting containers remain unchanged.
These SQL callers use modeled Auth claims, not live GoTrue/Storage HTTP.

The regressions pass 2,346 client and 497 SDK cases, including 82 focused copy/RPC
cases and 38 copy cases against fresh actual SQL records. Both TypeScript checks,
targeted lint, 74 source-tool tests and the MapLibre build pass. Four new exact
private exclusions cover the staged backend migration, rollback, qualification
and manifest; every prior exclusion is preserved, and complete website/SDK/build
source remains retained. There are now 23 pending financial migrations; this
checkpoint applies none. Local archivev18/IndexedDB18 and queue schema2 stay put.

Evidence: `evidence/trek-521/b04c3-fx-copy-scope275.json`. The private stage pointer
is `/private/tmp/family-copy-scope275-local-stage`. **Next:** connect the
scope-bound authenticated dispatcher to the retained copy journal and current
Trip/Files/reference gates, then qualify UI and integrated service/browser races.
Supabase, Cloudflare, QA and source publication are unchanged by this checkpoint.


## Latest checkpoint — authenticated retained-copy dispatcher

The website runtime opens against an explicit source Trip without requiring the
planner's selected-Trip store. It binds the current source/account/Family/Person,
repository layer/view lifetime, private IndexedDB owner and captured Auth session
to the existing scope-bound v2 RPC adapter. SQL remains the authorization authority.
Only explicit local qualification is available; ordinary/native writers stay closed.

Preparation retains one immutable original. Initial submission durably marks the
attempt before sending; an explicit successor retry keeps that same operation and
old original scope while supplying the current RPC scope. A missing/denied outcome
never triggers resend or replacement. Same-workspace duplicate clicks share one
action; independent workspaces serialize with the existing mandatory queue lock
and journal CAS. Only an unattempted original can be withdrawn locally, including
while offline; no server cancellation or authoritative absence is inferred.

New sends/retries check current source access and retained Trip queue, original,
import, packing/creation and Files/receipt-selection state. Inspection and atomic
completion remain available despite unrelated pending work, preserving all other
rows and originals. Incomplete outcomes, stale scope/view/source, missing locks or
local write failure leave the original recoverable. A successful result is retained
atomically with removal of its own live row; no destination is optimistically
published and no generic queue replay path is introduced.

The new 58 cases exercise the actual repository, retained journal and RPC adapter
with controlled service responses and synthetic Web Locks. They also pass against
records from the prior qualified schema275 SQL rehearsal: all 180 predecessor
source bindings are unchanged. This reuses its 52 SQL checks; it does not rerun that
restore or qualify real GoTrue/Storage HTTP. All 2,404 selected client cases, 497 SDK
cases, both TypeScript checks, targeted lint, 74 source tests and the MapLibre build
pass. No rendered browser/App artifact acceptance is claimed here.

Evidence: `evidence/trek-521/b04c3-fx-copy-dispatch275.json`. The private stage is
selected by `/private/tmp/family-copy-dispatch275-local-stage`. Every one of the
1,326 existing private-source exclusions remains unchanged; the complete new client
runtime/tests are retained. No migration is added or applied: target275 has the
same 23 pending financial migrations, archivev18/IndexedDB18 and queue schema2.

**Next:** wire the desktop/phone dialog and cold original recovery, bind disposal
to the selected source dialog, and read the destination/current list before success.
Then qualify actual service/browser and same-Trip booking/receipt reference races.
Supabase, Cloudflare, QA and source publication are unchanged by this checkpoint.


## Latest checkpoint — copy dialog and cold recovery UI

The active dashboard selects the retained-copy dialog only under the existing
isolated FX qualification gate. The old confirmation handler cannot fall back
to its predecessor writer in that cohort. Opening reads the local journal without
Auth or an automatic send. Prepared, attempted, committed and locally withdrawn
originals stay distinct. Check, explicit same-operation retry, offline withdrawal
and preparing another copy are separate actions. An uncertain attempt is never
replaced; closing a view preserves its original for cold recovery.

A committed receipt alone does not publish success: the owned workspace checks
the current destination, retires the pre-copy list task and requires one matching
destination in a fresh list. Permission/scope or list failures keep the committed
proof and offer refresh, without another copy send. Dialog disposal and private
session changes prevent late publication; expired views clear original details.
Phone recovery puts the saved request and actions first, with copy details folded.
The existing modal supplies focus/scroll behavior, and its dialog is named.

Family dashboard/edit presentation types now allow the absent legacy creator ID;
no user_id is fabricated. Two existing dashboard catches retain their original
cause using the supported client target. Shared English recovery labels are built
from source, and a stale copy-label test is aligned with its source wording.

Validation passes 2,651 client cases across 105 files, 497 SDK cases, both TypeScript
checks, seven-file targeted lint, the shared build, 74 source-tool tests and the
MapLibre build. The new UI has 16 cases; 16 actual-renderer desktop/phone scenarios
exercise real IndexedDB/Web Locks and controlled local HTTP with synthetic cached
Auth. They cover copy, lost/absent replies, explicit retry, list-confirmation failure,
closing mid-request, keyboard close, offline withdrawal and expiry. They do not
qualify real GoTrue/Storage, a production artifact or the actual hosted App.
All 180 bound sources of the prior 52-check SQL qualification remain unchanged;
that restore is not rerun here. No migration or hosted setting changes.

Evidence: `evidence/trek-521/b04c3-fx-copy-dialog275.json`; private stage pointer:
`/private/tmp/family-copy-dialog275-local-stage`. All 1,326 private-source exclusions
are unchanged; new website runtime, translations, tests and browser fixtures are
retained. Target275 still has 23 pending financial migrations; local archivev18,
IndexedDB18 and queue schema2 are unchanged. **Next:** actual service/site and
same-Trip booking/receipt reference-race acceptance before finishing B04c3.


## Latest checkpoint — real-service copy and reference races

A fresh nonce-owned RAM fixture restores only schema and four static metadata
relations from the retained archive, then replays the exact schema275 prefix.
All people, password/TOTP accounts, Trips, bookings and Storage bytes are newly
synthetic. Calls use actual signed GoTrue tokens and independent PostgREST
transactions; no business call injects SQL claims or patches a function body.

The protocol qualifies concurrent same-operation retries, lost-reply outcome
recovery, successor-session inspection/retry, exact large money, scope/MFA/Family
refusals, actual session revocation, disabled-feature recovery and source/
destination/list RLS reads. Copies remap booking links into the destination,
leave money unallocated and exclude receipts while preserving historical FX
provenance. Copied costs do not point back to the source booking.

Ordered HTTP transactions cover copy versus expense booking/receipt replacement,
booking Trash versus cost publication, and receipt Trash versus cost publication
in both orders. Publishing a cost invalidates an older Trash observation; an
already-trashed target invalidates the stale cost request. Exact source receipt
bytes remain readable and unchanged. Booking Trash cases restore through the
actual v2 API before testing unrelated work, respecting the intentional legacy
Trash-aware planner fence.

The exact migration prefix keeps two raw Files lifecycle wrappers ungranted.
Only those two wrappers receive temporary fixture-only authenticated EXECUTE
for the race cases; bodies and live authorization remain intact. Both grants
are removed and the entire function/owner/ACL catalog matches its opening
state. Storage migration metadata is unchanged. All task-owned containers and
RAM copies are removed; every preexisting container is preserved.

These are real backend protocol and table/RLS checks, not integrated UI or an
exact release artifact. The retained dialog still needs actual-site desktop/
phone acceptance with real Auth and SDK readers before B04c3 is complete.
No migration, hosted configuration, source publication or deployment changed.


## Latest checkpoint — compiled App desktop/phone copy acceptance

The isolated whole-App profile previously rejected the FX qualification flag,
so it could not install the real source-owned database boundary for this flow.
A separate `expense-fx-v1` profile now requires all five exact qualification
values, the existing literal loopback backend, a loopback website and no hosted
writer profile or unrelated qualification flags. The older receipts profile
retains its previous contract. This configuration does not grant SQL access or
production/native financial admission.

The responsive phone dashboard still rendered its predecessor copy dialog,
whose shared handler correctly refuses that path in the retained-copy cohort.
It now renders the retained dialog and publishes only the shared checked list
callback, matching the desktop wiring. Cold recovery, explicit retry and current
destination/list confirmation therefore use the actual phone presentation too.

A fresh schema/static-only service fixture seeds new password/TOTP users and an
exact FX expense. A frozen Git source export and independent copied toolchain
build the complete standard MapLibre App. Every input Git blob, generated JS
syntax, build entry and final asset manifest is verified; Cloudflare dry-run
passes with no upload. The browser serves those exact bytes, opens `/login`
and signs in through the actual UI, then uses the active desktop/phone dashboard.
No mocked SDK, fabricated token, replacement business response or temporary
application grant is used. Delayed/discarded responses are actual REST responses.

All eight scenarios pass 56 assertions: normal copy; discarded committed reply
and reload recovery; unsent original, refused outcome and explicit same-original
retry; and real GoTrue sign-out during destination confirmation. Each UI
operation has one immutable server receipt, both interfaces use actual SDK
header/list readers, no revoked confirmation publishes success, and there are
no uncaught browser errors. All third-party requests are blocked; the existing
public currency widget's credential-free rate reads are recorded separately.

The broader regression selection also exposed stale guard test fixtures that
assumed databasev14/futurev15. They now exercise a genuinely newer raw IDB
version and retain the current archive/databasev18 expectation. All 225 checks
pass across eight files; client TypeScript, 74 source checks and carryover pass.
Targeted lint has zero errors and the same 13 inherited mobile warnings as its
pre-change baseline. Stable desktop/phone recovery layouts were visually checked.

The copy protocol/backend and App acceptance are complete locally. B04c3 is
still in progress: the older FX form, receipt handoff and managed-export service
acceptance flags remain false. The isolated exact migration prefix also keeps
legacy hero snapshotv2 and raw Files workspace readers sealed; these caught
background read refusals are recorded and must be reconciled with the intended
qualification footprint before claiming full planner/financial-App acceptance.
No hosted deployment, migration, source publication or setting changed. All
owned service containers, browser processes and synthetic credential inputs are
removed; the immutable build and private evidence remain retained locally.


## Latest checkpoint — compiled FX forms, receipts and managed export

The whole-App planner bootstrap omitted the `expenseFx` option even when all
existing local FX qualification gates passed. It now passes that option only
when the complete-planner, expense, Files, receipt, bundle and FX prerequisites
all hold. The regression test checks each missing prerequisite and the complete
combination. Production financial admission is unchanged.

Visual review exposed a separate legacy settlement calculation: the exact
expense cards show EUR12.34 plus EUR0.30 at 1.25 USD per EUR as USD15.81,
while the predecessor balance/final-budget reader divided by 1.25 and printed
USD10.11. Its unfinished-expense settlement semantics are also unqualified.
The shared Costs hook now refuses that reader and quick-payment actions whenever
versioned Family FX facts are present. Existing and late predecessor responses
cannot publish balances, final budgets or an everyone-is-square assertion.
Actual expense totals and recorded amounts remain visible. This is an explicit
unavailable settlement state pending B04d's coherent reader, not qualification
of payments or a floating-point reciprocal patch. Both layouts consistently
say Settlement data unavailable instead of Unknown error. Tests cover cold entry,
loaded/late responses, and refused quick-payment and undo actions.

The source-frozen standard MapLibre build uses new synthetic password/TOTP
users against the schema/static-only local schema275 fixture. Both desktop
(1440 by 1000) and phone (390 by 844) sign in through the real App. Each creates
an exact EUR expense with a manual EUR-to-USD rate of 1.25, reloads it, and then
creates a second expense with a private PDF receipt. The original amount, rate
and captured selection are present in IDB before the actual Storage upload.
The harness discards the real successful financial response. After reload,
explicit inspection recovers that original without another financial send;
the fresh v3 snapshot retains both FX facts and the receipt association. The
current trip can then be copied, demonstrating that settled receipt work no
longer blocks the retained-copy barrier.

Each interface requests a schema5 managed export through the actual Export
panel, dispatches the real local Edge worker, and downloads the private Storage
bytes through the existing hash/length-verifying delivery path. The artifact
has financial format `family.financial-export.v4`, exact amounts and the versioned
`expense_fx_facts_v1` records, with only the requesting actor's command history.
All 28 browser assertions pass, including refusal to present predecessor FX balances. No uncaught App errors or unexpected external
requests occur; credential-free public rate and map-tile reads are blocked and counted.
The service catalog, function bodies, owners and ACLs match their baseline after
the fixture-only grants are revoked. All owned services and browser processes
are stopped; synthetic private input files are removed.

Qualification limits are explicit. The fixture adds EXECUTE only on the named
Files workspace, bundle-upload preflight and file-retention routines, and only
in its fresh disposable database. This is not evidence that the current hosted
schema admits those readers; reconcile these grants in the paired rollout.
The Edge worker uses its owned Docker gateway URL for signed Storage downloads;
the harness maps only that exact new synthetic Family's signed GET path to the
loopback gateway and preserves the returned bytes. No business response or
function body is replaced. Browser normal traffic uses its native transport;
only the intended lost financial response is intercepted. This is a compiled
local App check, not a physical-phone, service-worker or production release
qualification. This selected financial acceptance does not qualify broader Admin statistics
or governance flows, which remain in their separate delivery units.

The first verifier attempts exposed selector/export-key/mobile-navigation and
forwarded-read harness errors; their outputs remain private and unpromoted.
The successful candidate includes the corrected checks. The 424-test selection
across 13 client files, 79 additional Costs layout checks, TypeScript, targeted lint (zero errors; one inherited function-length warning), 74 source
checks, immutable build/JS parsing, Cloudflare local dry-run and carryover pass.
Previous 51 HTTP service checks retain all 321 source bindings unchanged; they
are inherited evidence and were not rerun as new browser assertions.

B04c3 remains in progress. Next are proposal/reviewer and same-actor successor
service acceptance, unsent receipt-draft continuation, and the named-API
rollout decision. Ordinary editing is deliberately scheduled in B04e, after
B04d payment semantics. No hosted deployment, migration, source publication or
setting changed in this checkpoint.


## Latest checkpoint — real FX reviews, successor sessions and cancellation boundary

The next service qualification exposed a real prerequisite: cancelling an
unattempted FX deletion review returned 42501, permission denied for private
`expense_fx_delete_effects_v1`. Seven other scenarios passed. The deferred
`expense_fx_delete_graph_intent` trigger ran at the PostgREST transaction commit,
after the existing security-definer RPC had returned to `authenticated`. Earlier
single-transaction SQL fixtures completed or rolled back their deferred checks
under the trusted operator role, so they did not qualify this HTTP boundary.

The forward migration `20261207095033_family_fx_cancellation_constraint_boundary`
changes only `get_family_expense_fx_delete_outcome_v1` and its review-outcome
counterpart. After an explicit cancellation, each existing RPC drains the named
graph constraint while its existing owner still controls the call, then restores
its initially-deferred mode. No grant, policy, trigger definition, function owner,
relation, original business request or response type changes. The private table
remains sealed to anon/authenticated/service-role callers. This follows the
already-qualified deletion engine's constraint-draining pattern.

The migration validates both predecessor bodies/owners/ACLs against the sealed
API installation fingerprints, then verifies the exact body splice and unchanged
authority. Its reverse reconstructs the original definitions and verifies their
original hashes. Rollback is limited to the exact unused financial chain and
removes only its own ledger receipt. Used history requires forward recovery.
Injected failure, unused rollback/reapply and refusal after real use all pass.
No previous migration is edited. Database types and RPC argument shapes stay
unchanged; the local target advances from275 to276 (24 pending financial
migrations), with IDB/archive18 and queue schema2 unchanged.

All 127 checks pass against a fresh schema/static-only fixture with actual
GoTrue password/TOTP sessions, PostgREST transactions and private Storage.
All people, credentials, Trips and receipt bytes are new synthetic data. No
business call injects SQL claims or receives temporary EXECUTE grants, and no
function is patched outside the declared migration. The two RPC bodies are the
only function-catalog differences; every other body, owner and ACL is preserved.

The eight cases cover expense/deletion approval, rejection, author withdrawal
and review cancellation. Concurrent requests for one reviewer operation produce
one intent and immutable result; a changed business hash is refused. Proposal
business descriptors omit the author's Auth scope. Foreign-Family and AAL1
readers are refused, and an observed proposal cannot be approved after the
reviewer's current permission is removed. Historical approval receipts survive
later deletion without reconstructing an author's credentials.

Every case creates a real successor password/TOTP session, revokes only its
predecessor, and recovers the original result with FX rollout disabled. Revoked
sessions cannot inspect it. Separate unsent author/deletion/review cases remain
unknown on inspection and refuse predecessor resubmission; explicit cancellation
preserves the expense, receipt bytes and independent author proposal. Cancelling
the review does not withdraw the author's proposal, which the author can still
withdraw separately.

The captured HTTP responses feed the existing typed parsers, SDK clients,
retained-session and journal suites: 57 SDK and110 client cases pass across four
files. This replay uses captured actual payloads with the suites' explicit mocked
transport; it is not a connected reviewer-screen check. A first replay failure
corrected the capture ordering: historical-detail validation uses its original
still-live reviewer session before the separate successor/revocation case. No
response scopes or business fields are fabricated or normalized to pass.

Local security advisors match their schema275 findings exactly: one inherited
warning for the fixture's modeled pg_cron extension in public. No hosted advisor
or configuration is changed. All 74 source checks and carryover pass. All 1330
previous private-source exclusions, all275 predecessor migration bytes, the SDK
and website runtime stay unchanged. New private migration, rollback and service
driver source are excluded by exact path/hash. All nonce-owned service containers
are removed and every preexisting container is preserved.

The planned review port exists, but no connected expense-review screen calls it.
That UI integration is the next delivery step, along with unsent receipt-draft
and same-actor cold App recovery, the three named Files/read-preflight grants and
final compiled schema276 acceptance. The previous actual-App acceptance remains
valid evidence for its recorded schema275 candidate. No website/source was
published, and no hosted database, Auth, Storage or Cloudflare setting changed.

Design references: [PostgreSQL constraint timing](https://www.postgresql.org/docs/17/sql-set-constraints.html)
and [Supabase function authority](https://supabase.com/docs/guides/database/functions).


## Latest checkpoint — connected FX expense review on desktop and phone

Both Costs layouts now open one shared, locally gated review dialog. It reads
expense and deletion proposals through their separate typed planner ports and
keeps the observed access object for preparation. The dialog shows the original
amount/currency, recorded conversion and basis, existing saved amount, expense
note, receipt count, booking presence, and payer/share/item allocation. Traveler
names come from the current Trip's private roster; former travelers receive
stable fallback labels across all allocation rows. Decimal strings are never
converted through JavaScript Number, and author Auth identifiers or business
fingerprints are not rendered. This scope does not add receipt-content preview
or replace ordinary expense editors.

A reviewer chooses approval or rejection and an optional UTF-8 bounded note.
Exactly one prepared original belongs to that dialog. Repeated identical calls
share its pending promise; a changed choice cannot replace it. The underlying
qualified command host retains the original before dispatch and verifies a
complete current publication before showing success. An uncertain result stays
held for explicit Trip recovery; closing does not cancel or rebuild it. Owner,
source, private-session and view lifetimes suppress late results. Its own
publication pause preserves the active dialog and its stable private names.

A fresh schema/static-only fixture applies the unchanged 276-migration chain.
New synthetic author/reviewer accounts, Trips and private Storage receipts are
created through the existing actual signed-session APIs; author proposals are
seeded by HTTP, not by the author form UI. The reviewer uses the compiled whole
App's actual password and TOTP sign-in. Desktop and phone each approve/reject
both expense and deletion proposals, for eight UI decisions and 38 browser
checks. Each decision has exactly one database intent. For each device the real
successful approval response is discarded, then a page reload and the existing
Check original FX expense review action recover it without repeating the write.
That reload retains the same sign-in; it is not successor-session App evidence.
Final snapshots preserve exact EUR12.34, recorded USD/EUR1.25 and receipt links.
The fixture gives each decision a fresh Trip: the initial shared-Trip setup
correctly received PT409 after later seed writes invalidated an earlier observed
Trip revision. That legitimate rejection did not justify relaxing the backend;
its failed runs and complete cleanup evidence remain privately preserved.
The connected phone check also caught the new entry outside TabPanes, underneath
its header controls. Moving it into the padded Costs summary fixes reachability.
Actual pointer clicks and explicit dialog viewport bounds now cover both devices;
no forced clicks or hidden-header workarounds are used.
No uncaught App errors or unapproved external requests occur.

The full compiled build uses MapLibre only and passes the local Cloudflare dry
run; every served artifact byte is hash checked. This compiled schema276 check
qualifies reviewer flows only. The selected create/receipt/copy/export matrix
remains separately recorded against its schema275 artifact until final assembled
acceptance. The fixture temporarily admits only the same three named Files/
read-preflight APIs recorded previously and restores their original ACLs;
all function bodies, owners and grants match the starting catalog afterward.
The unresolved production rollout grants remain explicit prerequisites, not
implicit authorization from this fixture. No migration, SDK contract, RLS policy,
function body, normal/native admission or hosted service changes this checkpoint.
All task-owned services/Chromium are retired; preexisting containers are preserved.

The 256-case client regression selection includes 37 focused review cases for
permissions, observed details, exact acknowledgement binding, UTF-8 limits,
repeated decisions, lost replies and lifetime changes. These unit tests use the
real typed parsers with explicit transport/command-host doubles; the 38 browser
checks independently use real local services. Client TypeScript, all 74 source
checks, carryover and the final source scan pass. Targeted lint reports zero
errors and 39 warnings, including existing Costs layout complexity and test
fixture/style warnings. No source was published or deployed. The next step is
unsent receipt continuation and actual successor App recovery before grant
reconciliation and the final assembled matrix.


## Latest checkpoint — receipt continuation after a real new sign-in

The compiled whole App now has independent local desktop/phone evidence for
three receipt scenarios per screen size. Every case uses new synthetic Family
accounts and Trips, actual password/TOTP sign-in, the real expense form and
receipt chooser, actual Storage registration/finalization, actual UI logout and
a new password/TOTP sign-in. Six actual successor session IDs differ from their
predecessors; the predecessor sessions are removed and sensitive snapshot reads
using the former signed JWTs are refused. No session replacement is manufactured
in localStorage and no business response or SDK transport is mocked.

The partial-draft case interrupts the second of two real receipt uploads after
the first has registered. A reload and logout preserve the complete parent,
original FX selection, individual upload identities and all Blob bytes. The new
sign-in continues only missing registration, then separately chooses Prepare
expense save. These steps send no financial write. An unbound draft prepares a
new original in the current sign-in while retaining its original selection and
older capture scope. A later explicit submit saves one exact EUR12.34 expense
with recorded target USD and rate1.25; both receipts are linked and confirmed.

The committed case discards a real successful financial reply, then logs out
and signs in again before recovery. Checking the old original inspects its
actual result, publishes complete current FX/Files data, and closes the local
receipt handoff without another save. The unknown case prepares an original but
never sends it before logout. The successor can inspect its unknown result and
explicitly cancel it, with no replacement or predecessor financial submission.
Cancellation leaves money unchanged and preserves the uploaded receipt file.
Both paths retain the exact original financial request, including its older
session, in the terminal journal. All eight selected receipts match their actual
private Storage bytes and their preserved local Blob digests. Each operation has
one and only one database intent, including explicit unknown cancellation.

The first connected run exposed misleading display text: a new sign-in correctly
offered only inspection/cancellation, but a generic message said Retry sends the
old request, and there were two identical Check buttons. The FX task now supplies
a precise unresolved message for this state and the shared recovery panel draws
one Check action. Current-sign-in retry and cancellation retries retain their
existing behavior. Two rendered regression cases cover same-sign-in and
successor messaging while preserving the original and making no financial send.
This changes presentation only; authorization, RPCs and schema are unchanged.

The corrected source passes all 74 connected browser checks, 388 client cases
across14 files (including151 focused recovery cases), client TypeScript, all74
source checks and carryover. Targeted lint has no errors; its recorded warnings
remain visible in the private qualification receipt. The full MapLibre build and
Cloudflare dry run pass against the byte-verified compiled artifact. The source
export preserves every website byte/mode and all prior1334 private exclusions.

As in the earlier selected-App fixtures, only the same three named Files/read-
preflight APIs receive temporary fixture EXECUTE grants; all function bodies,
owners and ACLs are restored afterward. No business function is patched and all
276 committed migrations/SDK source stay unchanged. All task-owned services and
Chromium are retired, with preexisting containers preserved. No website source,
hosted database, Auth, Storage or Cloudflare settings are published or changed.
These are selected author/receipt successor flows, not full final matrix or
reviewer/deletion successor App acceptance. Next is named grant reconciliation
and that final assembled matrix before B04c3 closes.

Session interpretation follows [Supabase session IDs and sign-out](https://supabase.com/docs/guides/auth/sessions).


## Completion checkpoint — declared Files readers and one assembled App artifact

The missing permissions were intentionally closed read/preflight entry points,
not missing tables or an incomplete grant of the private financial schema.
Migration `20261207110338_family_qualified_expense_files_read_admission` grants
EXECUTE to authenticated on exactly these existing functions:

- `get_family_trip_files_workspace_v1(uuid)`
- `get_family_expense_bundle_upload_preflight_v1(uuid,uuid,text,uuid,text)`
- `get_family_trip_file_retention_v1(uuid,uuid)`

Every function already validates current private Auth/MFA and same-Family Trip
access. The preflight independently checks current Costs, Files metadata and
direct upload authority and returns closed financial/native admission flags.
Retention exposes only published/pending financial hold bits, without private
expense or proposal details. Their bodies, owners and private helpers are not
modified. No blanket schema grant, new definer, table, role, policy or index is
introduced. The migration pins all three function definitions, owners and exact
predecessor ACLs, validates every target before granting, and verifies the exact
resulting ACLs afterward. It requires the exact staged276 predecessor.

Its reverse removes only those read grants and its own migration receipt after
validating the exact277 state. Since it changes no saved data or function body,
it is safe after actual financial use: real saved FX, receipt links, original
Storage bytes and existing command history remain intact. The earlier financial
migration reversals still require their own unused-history conditions. An
operational rollback must pair the read permissions with a compatible website;
revoking them is not permission to delete business history.

All53 real-service/migration checks pass. Failed forward and reverse transactions
leave the original state intact; drift and duplicate application are refused;
unused and used rollback/reapply restore exact catalogs. Anonymous, service-role,
AAL1, foreign-Family/Trip, archived-Person and revoked-session callers are denied.
An authorized read-only viewer receives only the permitted file information and
cannot gain direct Costs/upload authority. Tables, RLS, constraints, memberships
and rollout settings are unchanged by the migration. Local advisors have exactly
the same single modeled pg_cron warning as schema276. No hosted advisor is run.

The assembled matrix restores fresh schema/static metadata, creates only new
synthetic actors/media and applies the complete committed277 chain. It adds no
fixture API grants. A single frozen whole-App build/asset manifest serves every
browser suite:28 create/receipt/copy/managed-export checks,44 expense/deletion
reviewer checks with real new-sign-in recovery, and74 receipt/author successor
checks. All146 checks pass on desktop and phone. Four reviewer and six author
successors use actual UI logout and fresh password/TOTP sign-in; former signed
sessions cannot read sensitive data. Each of18 expense/review operations has
one intent, including explicit unknown cancellation. Two Trip copies and two
managed version5 export downloads also pass against real Edge/Storage bytes.
No replacement business responses, fake SDK or manufactured browser Auth are used.

Every suite verifies the same exact compiled asset bytes. The standard MapLibre
build and local Cloudflare dry run pass; no uncaught App errors or unapproved
external requests occur. All74 source-boundary tests and carryover pass. The
application/SDK runtime is byte-identical to the previous checkpoint, preserving
its388-case regression and TypeScript evidence; those tests are not relabelled
as a new run. Earlier booking/receipt reference-race service evidence retains
all its exact source bindings. All276 predecessor migrations and1335 prior
private-source exclusions remain unchanged. The new migration, reverse and
private qualification drivers are separately excluded; complete website source
is preserved. Owned services/Chromium are retired and all preexisting containers
are preserved. Source publication, hosted Supabase and Cloudflare are unchanged.

B04c and B04c3 now complete locally. This is the FX/receipt foundation and selected
App matrix, not B04d payments/settlement, B04e ordinary editing, native admission
or production qualification. Local target advances to277 (25 pending financial
migrations), while archive/IDB18 and queue schema2 stay unchanged. Payments and
settlement must use recorded exact FX and balanced atomic retained commands;
legacy unknown rates stay explicit. That is the next delivery unit.

Privilege design follows [PostgreSQL GRANT](https://www.postgresql.org/docs/17/sql-grant.html)
and [Supabase function permissions](https://supabase.com/docs/guides/database/functions).
