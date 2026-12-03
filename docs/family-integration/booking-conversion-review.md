# Shared conversion proposal review and retained recovery

B02e3c5d3 completes the local shared review candidate for conversion proposals.
Both booking tabs use the same review panel, immutable proposal view, decision
form and retained recovery surface. The explicit `bookingConversions` cohort
option now also selects the v6 mixed-review reader. Normal startup and hosted
writer/reviewer admission remain unchanged.

## The displayed proposal includes every conversion choice

The shared details show current and proposed booking type, the submitted
conversion direction and reason, current/proposed venue and visit relationship,
clock retention or replacement, and a separate legacy-clock replacement reason.
Microseconds are rendered from canonical strings without Date conversion.
Explicit cleared relationships remain distinguishable from retaining originals.

The existing hotel review details now read the conversion's nested companions.
They show independent current/proposed stay dates, check-in window and next-day
offset, check-out, time zone and guidance notes; link/create/detach behavior;
arrival preservation/creation/release; and saved-place creation or edits. New
lodgings use their submitted name even before they exist. Coordinate strings,
explicit override resets and all acknowledged active/retained affected-reference
counts remain visible. Reservation address, saved place and stay guidance are
presented separately.

Current active stay details come from the coherent review view. Missing active
stay details are labelled unavailable; no retained stay facts are invented. The
server still checks the complete original observation and relationship state
before approval. A known changed source booking type or missing current booking
disables approval while keeping rejection available under current authority.

Older proposals retain their own layouts and command grammars. A mixed v6 view
can contain v1 through v6 proposals without treating an older update as a
conversion or dispatching it through a newer writer.

## One immutable attempt owns review and recovery

A pure review-intent builder captures the selected proposal ID, complete command
digest, original author operation/reservation/action, current reviewer scope and
exact accept/reject note. It grants no authority. The observed workspace checks
that the displayed view is an unchanged object it actually read. Mutating a
conversion reason or another nested choice cannot become a review command.

The first submit allocates one review operation and retains it before dispatch.
After an uncertain reply, the form locks the original decision and note. Retry
checks its exact durable outcome; a confirmed decision with a failed refresh
also recovers without sending another review. Historical v1/v5 proposals keep
their historical review endpoints and shared outcome wrapper; v6 uses its exact
review and outcome endpoints. No endpoint fallback is introduced.

Cancelling an original review attempt does not withdraw or decide its proposal.
An unknown attempt is journaled for cancellation before dispatch and remains
retained if the cancellation reply is lost. A fresh review remains possible once
that attempt is resolved. Only the author can withdraw a proposal, using the
exact retained v6 booking original. Withdrawal has its own recovery journal and
never creates a review attempt.

The common cold recovery surface names conversion saves and reviews explicitly.
It works after the proposal has disappeared from the pending list and while a
normal Trip load is held by retained work. A later sign-in can inspect or cancel
an earlier original but cannot redispatch it. Offline state, closed or retired
forms, changed server/actor/sign-in, altered display data and private database
retirement refuse without replacing an original.

## Local qualification and remaining work

Eight owned schema229 API cases use real Auth, TOTP and PostgREST. Seven review
commands are produced by the actual shared TypeScript builder. The cases cover
outbound clock replacement and stay detachment, inbound lodging/stay/arrival
creation, shared-place proposal rejection, mixed v1/v5/v6 decisions, unknown
review cancellation followed by a fresh attempt, author withdrawal, current
combined authority and exact function/ACL drift. No migration or new advisor
finding is introduced; owned fixture resources are cleaned.

The client selection passes 508 checks, including 39 new shared review,
component and recovery cases. Rich actual reviewer/author packets validate
redaction and exact author originals. Both real booking-tab components render
the conversion details. Lost replies, failed refresh, cancelled attempts, cold
recovery and later sign-ins pass alongside the prior form/read/review/archive
regressions. TypeScript and targeted shared-module lint pass without warnings.
The existing cohort factory retains its single prior length warning with no new
warning rule occurrence. Component-export contract checks and the retained-source
artifact scan pass.

C5d is locally qualified. C5e still owns remaining coordinated effects and full
actual desktop/phone browser acceptance before B02e4 rollout. Production stays
last qualified schema210; candidate211–229 and 19 pending migrations stay local.
This batch changes no hosted database, Cloudflare deployment, source publication,
QA account or normal admission. TREK v5.2.2 remains deferred.
