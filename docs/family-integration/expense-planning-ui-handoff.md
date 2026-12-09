# Inline Persons/Days and estimates — B04e local checkpoint

Costs list and table rows now offer a locally qualified planning editor. It uses
the existing source-owned planning journal and authenticated workspace, with
explicit current reads, save and recovery controls. This checkpoint qualifies the
Direct editing path locally. Planning proposal/review recovery and remaining
Costs parity still follow. B04e remains in progress; TREK v5.2.2 remains deferred.

## Visible behavior

Planning counts expands within an expense row. Opening reads its local journal
without Auth, an RPC or an automatic resend. Load current counts explicitly reads
the current saved basis. Missing values stay blank; neither roster size nor trip
dates become implied assumptions. Positive whole Persons/Days are optional, and
invalid, fractional, exponent, zero or oversized input cannot reach preparation.

The editor previews Per Person, Per Day and Per Person/Day using the existing
exact-money helper and the currency precision saved on the expense. Draft previews
are labelled unsaved. Custom and ticket allocations retain the helper's existing
per-person suppression. These estimates do not change real payers, shares,
settlement balances, amounts or saved FX. Actual financial changes are refused
through this path. Both layouts reuse the same editor; table mode expands a full
row instead of opening another modal. Long exact values wrap on a phone.

The loaded planning context becomes the expected observation for Save. The
workspace compares its whole financial/planning observation to a fresh admitted
write context, normalizing only the user's desired counts. A changed collection
clock, money state, planning clock/counts, FX or receipt observation refuses a new
preparation without storing a command. Refresh explicitly loads a new observation;
a retained original is never rebased. The optional expectation is a client-side
preparation argument and does not change any existing server command format.

A successful save is followed by current-result confirmation. An old acknowledgement
never supplies current counts. A failed refresh keeps the committed original and
offers Refresh current counts, without another save. Closing, filtering away or
collapsing the editor retains submitted originals for later recovery. Opening a
planning editor disables separate expense/payment mutation entries until it closes;
its availability does not depend on the separate financial editing workspace.

Read/proposal-only authority can display counts but exposes no Direct Save. The
normal/native routes remain disabled by the existing qualifications. Labels,
validation, recovery states and actions have 22 new messages in all 23 Family
catalogues. Completing the older Costs wording and broader locale acceptance is
still part of the remaining delivery work.

## Recovery and lifetime

Prepared, attempted, cancellation-pending and terminal originals have explicit
controls. Retry reuses the same command and operation. Unknown inspection is a
neutral retained state. An unconfirmed stop cannot rearm sending or offer a new
change. Known stopped/withdrawn history stays available. Offline withdrawal is
limited to an unsubmitted original and needs no Auth/RPC. A cancelled request
cannot become a confirmed save.

The editor owns the source, account, Family, Person, Trip mapping, exact displayed
financial row and current Costs cohort. A mismatched row/Trip cannot be opened.
Source/actor/cohort changes retire its fields, and unmount prevents late reads or
responses from updating another view. A fresh financial read that differs from
the displayed Costs row is refused rather than mixed with that cohort. The editor
writes no optimistic global store and has no legacy writer or proposal fallback.

## Verification and limits

All 626 client tests in 22 files pass. This includes 25 editor cases, 35 Costs
Explorer cases (five new integration cases), 64 planning-workspace cases (seven
new read/expectation cases), locale coverage, the financial summaries and the prior
copy/journal/export regressions. The focused selections overlap the full selection
and are not additive. Client TypeScript and the Family shared-package build pass.

All 28 isolated Chrome desktop/phone scenarios pass with actual rendered controls,
IndexedDB and Web Locks. They cover exact values above JavaScript's safe integer
boundary, clearing counts, keyboard submission, lost replies across page reload,
unknown results, explicit retry/stop, refresh failure, close during save, offline
withdrawal, read-only authority and invalid/stale inputs. Desktop and phone drafts
were visually inspected and fit their viewport without horizontal overflow. HTTP
responses and cached Auth are controlled; this is not whole-App, actual competing
tab or production-artifact acceptance.

The actual local GoTrue/PostgREST workspace flow and all eight database/source
checks also pass with the new loaded-context expectation. Only existing schema293
and static metadata are restored; all accounts and Family/business records are
new synthetic data. It recovers lost saves/stops after IndexedDB reopen, refuses
stale observations, preserves exact money and confirms a newer basis from an old
receipt. This uses fake-indexeddb and synthetic Web Locks with real Auth, RPCs
and RLS header reads, rather than a whole-App browser. Owned services and temporary
database data were removed, and the temporary credential configuration was deleted.

All 74 source-preservation checks, targeted formatting and unchanged backend
carryover verification pass. Targeted lint has no errors; remaining warnings concern
component/workspace complexity, fixture typing/assertions and deliberate lifetime
state resets. Exact warning counts and source/test hashes are in the evidence.
No backend routines, migrations or source-publication policy were changed. The
preceding backend regression evidence retains its recorded scope and was not rerun.
Physical IndexedDB18, queue2, sticky archive21 and existing bounds remain unchanged.
No source was published, no hosted service was inspected or changed, and production
planning/planning-copy gates remain disabled.

Next: planning proposal/review recovery and remaining Costs parity/localization,
then exact compiled whole-App desktop/phone qualification with real services,
competing tabs, interrupted publication and history/capacity behavior before paired
rollout. This local checkpoint does not grant execution admission.
