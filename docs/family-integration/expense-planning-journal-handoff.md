# Durable Persons/Days originals — B04e local prerequisite

Individual expense planning changes now have a source-owned journal and an
authenticated recovery workspace on existing local schema293. This fills a gap
before attaching the inline Persons/Days inputs: the preceding checkpoint's
journal covered whole-trip copies, not individual count changes. No new migration,
ordinary control, native admission or hosted change is introduced. B04e remains
in progress; TREK v5.2.2 remains deferred.

## Original, transport and current confirmation

Preparation captures the full admitted Direct planning context, desired nullable
positive whole counts, expense, operation, original sign-in and source/account/
Family/Person/Trip scope. It deep-owns caller input before awaiting I/O. A rejected
or mismatched context stores nothing; proposal authority never becomes Direct.
The existing exact financial state, saved FX, receipt observation and independent
planning clock remain inside the unchanged planning-command original.

A narrow authenticated adapter maps only the existing read-context, admitted
write-context, save and explicit outcome/cancellation RPCs. It checks current
source, client and actual Auth identity around successful and failed I/O. There
is no direct-table access, unlisted wrapper or financial/proposal fallback. The
separate local planning qualification requires the established local expense/FX
qualifications and exact loopback source. Native workspaces are refused before
Auth; this checkpoint does not qualify native inspection or mutation.

The complete original and lossless queue-row digest commit before sending. A
durable attempted marker commits before any save, and an explicit cancellation
marker commits before stop dispatch. Unknown results preserve the original and
its current phase. Cancellation pending cannot be submitted, retried, withdrawn
as unsubmitted or replaced by another preparation. Explicit retries reuse the
same operation and full context without rebasing. A lost terminal-journal write
keeps the attempted row available for later inspection. Terminal proof and queue
removal commit atomically. Contradictory later outcomes and changed/corrupt journal
facts are refused without deletion.

The existing source-owned Web Lock and exact-entry comparisons coordinate
workspaces; missing locks refuse sending. Lifetime/source/account/Trip checks
surround asynchronous work. Other pending work blocks preparation/send while
allowing inspection. A successor sign-in can inspect or stop the old original but
cannot send it. An unsubmitted original can be withdrawn offline without Auth or
RPC. The generic queue explicitly holds this protocol and never replays it.

A committed acknowledgement is historical evidence. Confirmation requires a new
scoped planning read and publishes only that current context. It does not assign
an old receipt's counts to a live cache. A newer change is returned as current;
a missing/unreadable expense or a sign-in change prevents confirmation. Money
remains exact, and planning estimates remain derived from the existing helper.
No amount, payer, allocation, financial revision or saved FX is rewritten here.

## Preservation compatibility

The new `expense_planning_commands` domain uses sticky preservation archive21.
Physical IndexedDB18, queue2, 8 MiB original/result limits and the existing
1,000-row/24 MiB shared journal bounds remain unchanged. When the new domain is
absent, every predecessor domain retains its exact serialization. Once archive21
is written it stays at that version even if the count-change section is emptied.
The pinned archive20 reader refuses to update it and treats its work as protected.
No old command or whole-trip-copy original is reinterpreted as a count change.
Managed recovery export retains complete pending and terminal archive21 facts
without granting replay authority.

## Verification and remaining work

All 2,043 backend tests in 49 files and 534 client tests in 18 files pass. These
include 22 new transport tests, 36 predecessor/archive cases and 57 workspace
cases. Focused selections overlap the regressions and are not additive.

The actual workspace also passes a separate local GoTrue/PostgREST flow and eight
database/source checks. Services are restored from existing schema/static metadata;
all Family/Auth/business records are new synthetic data. The flow closes/reopens
source-owned IndexedDB, recovers a lost committed response once, recovers a lost
stop reply, cancels under a successor sign-in, refuses an original after a second
caller changes its observation and confirms newer counts from a historical receipt.
Two genuine changes and three cancellations are retained; no trip copy or extra
Trip is created. The exact amount above JavaScript's safe integer boundary is
preserved. This uses fake-indexeddb and synthetic Web Locks with real HTTP/Auth/
RPCs and RLS header reads. It is not compiled whole-App or real competing-tab
qualification. Owned services and temporary database data are removed afterward;
the temporary credential configuration is deleted.

Both TypeScript checks, 74 source-preservation checks, targeted formatting and
backend carryover verification pass. Client TypeScript uses an 8 GiB Node heap.
Targeted lint has no errors and 31 warnings concerning fixture typing/assertions,
existing archive complexity and the new workspace's size. All 293 migrations and
prior backend routines, whole-trip-copy controls and source-publication policy
remain unchanged. The carryover manifest adds only the new authenticated adapter.
Exact source hashes, test logs and cleanup evidence accompany this checkpoint.

Next: attach and verify inline Persons/Days inputs and derived estimates using
this recovery workspace, then finish planning proposal/review recovery and the
remaining Costs parity/localization. Exact compiled whole-App desktop/phone flows
with real services, competing tabs, interrupted publication and history/capacity
qualification still precede paired rollout. Production planning/planning-copy gates
remain disabled. Nothing was published, and production was not inspected here.
