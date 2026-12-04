# Booking lifecycle: real role, session and race acceptance

B02f4a runs 108 local checks against real GoTrue/TOTP, PostgREST and Storage.
It uses six distinct synthetic AAL2 actors: a Patriarch owner, Parent reviewer,
Child proposer, Child without a Trip-traveler grant, Guest traveler, and
Patriarch in another Family. The capability policy explicitly permits reviewers
to publish Direct changes and Trip travelers to propose. This tests the actual
policy rather than assuming each role always has the same authority.

Before temporary fixture grants, all seven lifecycle/v7 API functions remain
closed to anon, authenticated and service_role. The owned fixture then grants
only the existing authenticated API seams for testing. Server contexts still
report dispatch/native admission false. No normal profile, API contract,
backend function, deployment or hosted privilege changes in this unit.

The checks cover current user/Person/Family/session binding, Direct versus
Propose authority, read-only nontravelers, anonymous/AAL1/other-Family refusal,
and user-editable metadata that claims elevated authority. The latter is updated
through the real Auth API and included in a new signed login; it does not change
the database-derived Family authority or Person identity.

Direct Trash and same-ID restore preserve lifecycle generations. Exact retries
return the durable receipt without another write. Changed action/note/decision,
cross-Trip reuse of the same actor-operation identity and dispatch of cancelled
originals are refused. Unknown inspection is read-only; explicit cancellation is
terminal. Proposals do not publish a lifecycle change. A different reviewer can
approve or reject, while a Propose-only actor cannot. Queue descriptors omit
session and private note data. Author outcome inspection returns the resulting
decision without exposing the reviewer's note.

Real successor logins cannot execute earlier-session commands or reviews. They
can inspect/withdraw the author's exact pending proposal or cancel their own
unknown review, then submit a fresh review explicitly. Existing signed tokens
also lose write authority after live role, traveler, membership or Person
changes. A real Auth admin ban and real global sign-out are enforced. These
requests use actual issued JWTs, not injected SQL Auth claims.

Five cross-commit races use separate real API transactions. A SQL connection
only holds the existing Trip advisory lock to order arrival; it never executes
business actions or replaces a function. When Trash arrives first, the real
worker skips its pre-existing retained-file claim and exact bytes/links survive.
When cleanup arrives first, it deletes the unrelated-to-Trash expired object
and the member's stale Trash attempt is refused without a lifecycle intent or
retention claim. Review-first/withdrawal-second preserves the approved result;
withdrawal-first refuses the later review and marks its unexecuted outcome
superseded. Competing reviewers create one canonical resolution.

Refusal cases compare the complete synthetic Trip/lifecycle/file/expense/audit
graph before and after the request. The worker runs through the real local
PostgREST and Storage APIs. All owned services, SQL gates and worker processes
are retired. The inherited fixture clones schema and static metadata only;
it does not copy source Family/Auth rows or media. Its explicit non-superuser
platform-role model retains the limits documented by B02f3g.

The first fixture attempt stopped on an invalid test-only membership enum and
was retired. The corrected exact source passes all 108 checks, including all
five races. Fifty-six source checks and Python compilation pass. No application
runtime or schema fix was needed for these results; B02f3's advisor qualification
is inherited for the unchanged backend, not repeated here.

B02f4 remains open for real browser coordination, original-journal ownership,
cold/lost-response recovery and complete desktop/phone product acceptance.
Network loss, UI recovery, older-client/service-worker compatibility, signed URL
revocation, physical phones and native shells are not qualified by these API
checks. The current literal-false client/server admission contracts must be
qualified together before a production profile or flag changes. Exact-artifact
and controlled rollout checks still follow. Supabase233/Cloudflare4725b6ee remain
the recorded production baseline; TREK v5.2.2 remains deferred.
