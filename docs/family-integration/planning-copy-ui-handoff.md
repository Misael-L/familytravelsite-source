# Planning-copy controls — B04e local checkpoint

The dashboard copy route now selects the planning-copy dialog when the separate
local planning-copy qualification is enabled. It connects the existing schema293
workspace and archive20 journal to ordinary copy, inspection, retry, stop and
confirmation controls. B04e remains in progress; TREK v5.2.2 remains deferred.

## Behavior and recovery

Opening the dialog reads source-owned local originals without an Auth lookup or
RPC. A new copy captures one operation ID, obtains the admitted context and retains
the original before sending. The destination is shown only after a saved receipt,
a current destination-header read and a fresh Trip-list confirmation. A list-read
failure offers confirmation refresh rather than a second copy.

A lost response retains the attempted request. Reopening or reloading shows its
recovery controls without sending automatically. Check saved result inspects that
same original; an unknown result is a neutral retained state. Explicit retry sends
the same original without fetching a replacement context. Stop saved copy records
the cancellation marker before requesting its result. Until cancellation is
confirmed, sending and preparing another copy remain unavailable. A confirmed
cancellation retains its history and never invokes the copied callback. If stopping
finds an already committed copy, that destination is confirmed instead.

Close dismisses the view without cancelling or discarding the original. A late
response cannot publish into a closed or expired view. Account/context lifetime
changes hide retained content and remove mutation controls. An unsubmitted request
can be withdrawn offline without Auth or RPC. Native creation, retry and stop
remain disabled; inspection and committed-result confirmation remain available.
The existing workspace still enforces its independent authorization and lifetime
checks. The new dialog shares its qualification helper with that workspace.

The prior FX dialog remains unchanged. The dashboard selector chooses the planning
route only under all existing local qualifications plus the explicit planning flag
and exact loopback source. A refused planning request has no fallback to another
writer. No production build profile or hosted setting enables these controls.

## Verification and limits

All 441 client regression tests in 16 files pass, including 15 new dialog cases,
7 route-selection cases and coverage of all seven new messages in 23 Family
languages. The selection also covers the preceding dialog, dashboard hook,
planning-copy workspace, archives and retained exports. The smaller focused run
overlaps this selection; its counts are not additive. New state messages are
localized; completing all remaining Costs and recovery wording is still pending.

All 22 isolated Chrome desktop/phone scenarios pass with actual rendered controls,
IndexedDB and Web Locks. They cover page-reload recovery after lost save and stop
responses, unknown results, exact retries, failed list refresh, close during save,
offline withdrawal, session expiry, keyboard focus/Escape and settled viewport
bounds. The settled desktop and phone dialogs were visually inspected. These use
modeled HTTP and synthetic cached Auth. They do not qualify a compiled whole App,
real service authentication, actual competing tabs or the production artifact.
The previous checkpoint's real-service evidence retains its recorded scope.

Client TypeScript (with an 8 GiB Node heap), the Family shared-package build,
74 source-preservation checks,
carryover verification and targeted formatting pass. Targeted lint has no errors;
its nine warnings concern complexity/length, test fixture typing, existing workspace
assertions and deliberate lifetime-state reset. All 293 migrations, backend source,
backend carryover metadata, prior FX controls and source-publication policy remain
byte-identical to the preceding checkpoint. No new migration is introduced.
Physical IndexedDB18, queue2, sticky preservation archive20 and existing limits
remain unchanged. The preparation summary now correctly records archive20; its
inherited archive19 label was stale. Actual archive bytes and the previous
checkpoint receipt already used archive20. No hosted service was inspected or
changed; nothing was published.

Next: integrate inline Persons/Days controls and their derived estimates, finish
remaining Costs parity/localization, then qualify the exact compiled whole App,
real desktop/phone service recovery, competing tabs, interrupted publication and
history/capacity behavior before paired rollout. Planning and planning-copy gates
remain disabled in production. This checkpoint alone grants no execution admission.
