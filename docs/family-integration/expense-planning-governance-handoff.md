# Planning proposal review and recovery — B04e local checkpoint

Schema 288 adds planning proposals, independent approval/rejection, author
withdrawal and retained decision recovery. The existing `costs.planning` rollout
stays disabled by default. This checkpoint does not enable ordinary website/native
controls or complete B04e. Copy/export and application cold recovery remain next;
TREK v5.2.2 stays deferred.

## Business, authorship and current permission

A proposal captures a scope-free planning business document: Trip and expense
UUIDs, the exact financial state/targets/observation, independent planning state,
desired counts and parent-row/FX/receipt/planning digests plus financial generation.
Author Auth user/session identifiers and captured permission flags are absent.
The private journal separately retains the actual author's full original scope.

The admitted proposal-context RPC requires a live private AAL2 session, current
Trip/Family access, Costs proposal authority and the current planning rollout.
Submitting requires the unchanged captured business under the Trip lock. It writes
no counts, money or publication clock. Identical submissions recover their stored
acknowledgement; a changed original cannot reuse the operation identity.

A reviewer receives only the stored business, author Person, opaque original-command
hash, their own current scope, current planning display and resolution metadata.
The author and current Direct Costs reviewers can inspect the proposal; another
child or Family cannot read its private details. Pending lists are complete,
bounded and visibility-scoped. Published financial business identifiers remain
business data; no author Auth identity is manufactured for a reviewer.

Approval requires a different current Direct reviewer and the enabled planning
gate. The server compares the complete fresh business to the exact stored proposal
before changing counts. Financial or planning ABA, deletion/recreation or another
count change cannot revive an old approval basis. The approved effect records the
reviewer's operation and the original business digest, before/after planning
states, changed/no-op result and publication clock. Money/shares/payers/FX and the
expense revision remain unchanged. An unchanged count proposal can be approved as
an explicit no-op without advancing the planning clock.

Rejection and author withdrawal record terminal decisions without applying counts;
they can close a stale/deleted subject. Review notes are preserved in the immutable
original and returned with resolution Person metadata. An author cannot review
their own proposal, including when that author has Direct permission. A pending
proposal has at most one terminal decision. Losing unseen review attempts return
`superseded`; they never silently become the winning decision.

## Relational history and atomicity

The new private relations hold governance operations, resolutions and referenced
People, plus installation metadata. Trip/Family/Auth/Person and parent-operation
references use real indexed foreign keys. Expense UUIDs remain historical identities,
so subject deletion preserves its proposal, effect and recovery evidence. Original
commands and canonical hashes are immutable document artifacts, not mutable EAV
metadata. A review/withdrawal references the original proposal instead of copying
its business or inventing a Direct financial command.

Immediate insertion triggers validate binding, create the exact People closure
and insert the resolution in the same private save transaction. No deferred helper
needs private-table access after the RPC owner boundary ends. An injected failure
at resolution insertion rolls back counts, Trip clocks, journals and People links.
Unique proposal resolution and the Trip lock serialize competing reviewer decisions.
All history rejects update/delete/truncate; used installation requires forward
recovery. Unused install/rollback are transactional and compare exact routine
bodies, authorities and triggers. Every predecessor function remains unchanged.

The shared expense-operation lock and reciprocal journal guards prevent reuse
across financial, Direct planning and planning-governance originals. The temporary
Family export barrier now covers governance-only history too. A queued/processing
export blocks a first governance record; later exports cannot silently omit it.
Existing completed artifacts are unchanged. History-aware copy/export must replace
the temporary barriers before production admission.

## Recovery and client lifetime

Submission, review and withdrawal each retain their own exact acknowledgement.
A submission's old `proposed` receipt remains evidence of submission; callers read
the separate proposal detail to learn its current resolution. Cancelling an
already-retained submission returns that submission receipt and does not withdraw
it. Withdrawal is a new explicit author operation. Save/cancel races produce one
terminal operation record.

Known outcomes are inspectable under a new live sign-in of the same source account,
Family, Person and Trip, including after subject deletion or closing the write gate.
Save still requires the original sign-in. First cancellation of an unknown attempt
requires current applicable authority and an enabled planning gate. If it cannot
be confirmed, the original stays unresolved; no client may infer cancellation or
resubmit automatically. Revoked sessions and suspended membership cannot recover.

The typed web client owns and freezes business/originals, validates decision effects
and scoped pending lists, and fences source, surface, account, Family, Person, Trip,
session and lifetime before/after asynchronous calls, including errors. Review
preparation binds the exact unresolved proposal/hash and current reviewer scope.
There is no default raw transport, proposal-to-Direct conversion, rebase, implicit
retry, successor-session write or native control admission.

Only five narrow public authenticated RPCs enter the existing definer boundary;
private cores remain invokers with fixed search paths and revoked execution. All
new tables have forced RLS and no client table privileges. The business data parser
uses canonical denied flags only to reuse financial validation; those flags never
confer permission or become an author scope. See the
[Supabase function security guidance](https://supabase.com/docs/guides/database/functions).

## Qualification and next work

Qualification uses fresh nonce-owned bounded-RAM services restored from schema/static
catalogs only. Every business record and GoTrue/TOTP account is newly synthetic.
Advisor reports are compared with all entries and multiplicities retained; row
ordering is not a finding. All 73 owned service checks and 1,592 backend tests in 41 files pass. The 82
new governance tests also pass against the actual API bytes; these runs overlap
and are not additive. Both TypeScript checks, formatting, 74 source preservation
checks and backend carryover pass. Source hashes and the owned-service cleanup
proof are recorded in checkpoint evidence. No hosted
service, compiled whole-App, native or browser acceptance is claimed here.

Complete planning copy/export and replace the temporary barriers with qualified
history-aware behavior. Integrate source-owned cold recovery before inline
Persons/Days and derived estimates. Remaining Costs parity/localization and exact
SQL/compiled whole-App/real-service/tab/history/capacity qualification still precede
paired rollout. IndexedDB 18, archive 19, queue 2 and the managed 8 MiB archive/export
cap remain unchanged. The local target is schema 288 with 36 pending financial
migrations. Hosted Supabase, Cloudflare and source publication are unchanged.
No outside-chat user action is required for the next local work.
