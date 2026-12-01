# B02d1: recover an unknown Family lodging review

An unknown review from an earlier Auth session previously left the sole reviewer
blocked: the original could be checked but not executed by a successor session,
and there was no safe way to settle it. The reviewer must be able to cancel that
attempt, preserve its original for export and make a fresh decision without
withdrawing another person's Family proposal.

## Distinct business and delivery decisions

Migration `20261130210902_family_stay_review_recovery.sql` adds an immutable
private cancellation record for a review attempt. Typed nullable foreign keys
refer to either the creation proposal or change proposal, with exactly one
required. A generated kind, actor/operation key, relational ownership checks,
exact command digest and original/cancelling session identities bind the record.
Foreign keys are indexed. RLS is enabled and application roles receive no table
access. Existing proposal and resolution records are preserved.

Cancellation is allowed only after the existing private-session, current Family,
Person and Trip assurance checks. It uses the same Trip transaction lock as both
review writers. A completed review returns its existing acknowledgement. An
intervening final proposal decision returns superseded. An unknown original can
be cancelled idempotently, leaving the proposal pending. A changed original is
refused. Both existing review writers check the cancellation record after taking
the Trip lock, so a delayed original cannot execute after cancellation. The lock
makes a concurrent review/cancel decision terminal in one direction. A new review
has a new operation and current session; it cannot rewrite the cancelled attempt.

The record preserves intent and delivery history, not a new business resolution.
It does not change a stay, arrival, hotel booking, proposal status, reviewer
permission or Trip revision. Settling an old attempt does not require renewed
Direct authority to publish it. Current Direct authority is still required for
the new Family decision.

## Version and browser boundaries

The v1 review outcome functions and their strict response grammar remain
unchanged. New v2 outcome RPCs add the explicit cancelled status and cancellation
choice. The website uses v2 for live review recovery and accepts v1 historical
journal proofs. The normal website admission guard allows only explicit
non-cancelling v2 reads; this feature's writers remain held in default App startup.
An old client's review cannot bypass the new writer guard. Full frozen older-App
acceptance remains a separate B02d gate.

Both shared lodging controls and cold planner recovery expose a second
confirmation that names the review attempt and explains that the Family proposal
is preserved. Dismissal sends nothing. Cancellation is durably armed in the
existing original-command journal before the request. A lost reply, reload or
new sign-in resumes that cancellation rather than executing the review. The
original row remains exact and exportable. After settlement the complete planner
refreshes; the proposal can be reviewed afresh. An already completed decision is
kept even when its reply was lost.

## Qualification and remaining work

The evidence binds selected client tests, actual local password/TOTP/PostgREST
calls, SQL checks, shared desktop/phone browser controls, migration rollback and
source/compiled input hashes. Local fixtures use synthetic actors in nonce-owned
RAM derivatives and clean only those resources. No hosted Supabase setting or
Cloudflare deployment is changed by this batch.

B02d2 continues with combined native lodging/transport projection and actual App
startup, followed by full planner, frozen older-client and service-worker
acceptance and refreshed recovery/staging before hosted acceptance. This bounded
review-recovery fix does not qualify those remaining gates. TREK v5.2.2 remains
deferred while the existing Family baseline is completed.
