# Shared booking conversion forms and observed sessions

B02e3c5d2 adds an explicit conversion action to the desktop reservation dialog
and phone reservation sheet. The same conversion controller, fields, preparation
and retained session serve both shells. This is a local candidate; normal
website startup does not admit conversion controls or the v6 read selector.

## A separate opening preserves existing edits

“Convert saved booking” opens the saved booking's current v6 context. It does
not interpret an ordinary type-field change as a conversion. The prior editor
stays mounted at the parent component level, with its typed header, timing,
travelers and hotel draft intact. Cancelling returns to those edits. Completing
a conversion closes both editors after a coherent refresh.

The conversion starts from saved facts, rather than borrowing unsaved values
from the other form. Its observed session checks the raw booking, allocation,
normalized venue, timing and hotel stay link against the displayed Trip revision.
Read-only provenance markers are removed before that comparison. No fake hotel
or ordinary protocol context is constructed. Shared timing and lodging controls
consume explicitly typed presentation inputs without a protocol format, Auth
scope or observation digest.

## Every conversion choice remains explicit

The form owns the target type, reason, header changes, complete travelers and
one Direct/Propose choice. It requires exactly one side to be a hotel. Clock
choices retain the original values unless replacement is enabled. Replacement
uses the existing named-zone, explicit-offset and microsecond-aware controls;
legacy timing still needs its separate replacement reason.

An unclassified legacy venue cannot silently pass through as a newly classified
fact. The user must choose or clear it. The form validates that choice before
retention or dispatch, and the original metadata stays preserved. Explicit new
ordinary visits and venues must belong to the observed Trip and remain active.
A hotel cannot keep an ordinary visit link; stay arrival guidance is independent.

Converting to a hotel can retain no stay, link an available existing stay or
create a lodging/stay/arrival as one operation. The existing shared lodging
controls retain separate reservation address, saved place and stay guidance.
They hide independent reservation-date and publication controls during conversion
and refuse unsupported stay updates. Shared-place changes still require their
complete affected-use acknowledgement and matching publication authority.

Converting from a linked hotel requires explicit detachment. That removes the
booking relationship while preserving the independent stay dates, guidance and
arrival. Saved lodging details cannot be edited through an outbound conversion.
Files, costs and imports remain outside this command; no independent companion
write or partial conversion is introduced.

## One original owns retry and recovery

The observed session allocates one operation ID, captures the complete context
and binds an exact command. Retention precedes dispatch. Repeated identical saves
join or recover that original. A changed reason, timing, relationship, header or
traveler selection cannot replace an unresolved original.

The qualified v6 recovery journal handles lost replies and verified outcomes.
A confirmed conversion with a failed refresh retries its original decision without
sending another save. Proposal submission returns its durable operation identity
without fabricating a published booking. Closed forms, offline state, database
retirement, changed server, account, sign-in or Trip end the observed session.
A retired planner port cannot open a new conversion from its old launcher.

The explicit local cohort option requires the existing complete hotel/timing
candidate and selects the complete v6 read with provenance. Historical defaults
and protocols remain unchanged. Shared mixed-review presentation remains C5d3;
this option is not a production admission switch.

## Qualification and release boundary

Six owned schema229 cases execute five commands produced by the actual TypeScript
form builder through real local Auth, TOTP and PostgREST. They verify legacy
metadata and instants, classified hotel microseconds, atomic manual lodging/stay/
arrival creation and exact retry, detachment preserving stay/arrival, and proposal
approval without a submission overlay. All function bodies and ACLs stay exact;
no migration or new advisor finding is introduced. Temporary fixture resources
are cleaned after each run.

The client selection passes 469 checks, including 30 new form/session/read/component
cases. Both shells cancel back to typed edits and submit through the retained
conversion path. Historical hotel, ordinary, timed, review and archive cases
pass. Five actual API result views also pass the opted-in v6 reader and reopen as coherent observed conversions, without an older-version fallback. Client TypeScript and the new/shared modules' zero-warning lint pass.
The three existing shell/cohort files retain 14 pre-existing warnings, down from
16 at the preceding commit; no new warning rule occurrence is introduced.
Component export contract checks and the exact retained-source scan also pass.

C5d3 shared review presentation/recovery controls and C5e remaining coordinated
effects/full actual desktop/phone browser acceptance still precede B02e4 rollout.
Production remains last qualified schema210, with the local candidate at229 and
19 pending migrations. This batch changes no hosted database, deployment, QA
account, source publication or normal admission. TREK v5.2.2 stays deferred.
