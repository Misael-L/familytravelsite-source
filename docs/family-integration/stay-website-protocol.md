# B02c3d3a: website stay protocol and retained originals

The subsequent review-attempt recovery fix is documented in
[stay review recovery](stay-review-recovery.md). The limits below describe this
earlier qualification and are retained as historical evidence.

The next shared product-controls batch is documented in
`stay-website-forms.md`. Its qualified cohort connects forms, complete planner
refresh and cold recovery while keeping normal App admission held. The scope
and limits below record the earlier protocol batch rather than its successor.

The website now has a separate, explicitly qualified stay-management port for the
schema207 backend. It covers atomic creation, observed edits and hotel links,
civil or numbered-day Trash/restore, Direct/Propose decisions, Family review,
proposal withdrawal and original-operation recovery. It does not route new stay
commands through the older civil-date-only stay or accommodation writers.

## Request and read boundaries

`/trips/:trip/family/stay-management` returns the coherent management view. Explicit
POST suffixes `page` and `context` read the selected snapshot; `commands`,
`outcome` and `cancel` operate on a complete `family.stay-website-original.v1`
envelope. Its discriminated kind identifies creation, change, creation review or
change review. Every original retains its exact source, operation, actor, Auth
session, observation, publication choice and optional companion decisions.

The adapter validates the path Trip, source, idempotency header, account,
published layer and current Auth session before and after asynchronous work.
Reads and receipts are bounded and validated without removing unknown fields.
Creation receipts bind the original stay, optional booking and arrival identities;
change receipts bind the action. A review receipt identifies the author's
operation, so the adapter also checks the review's exact outcome before accepting
that acknowledgement. A submission cannot silently change Direct into Propose
or publish a proposed original.

The form port obtains one observation and retains the resulting complete command
before sending it. Subsequent attempts use the same operation and observation.
Changed form input requires resolving the old original and opening a new form.
Closing a form, changing the server, account, sign-in, Trip or itinerary layer
retires its lifetime. No receipt or proposal is installed as an optimistic native
planner row; a successful form operation also requires a fresh management read.

## Browser preservation and recovery

Stay originals use queue schema6 and the `stay_management` domain of journal v5.
The exact previous v4 interpreter is frozen in the tests. Earlier clients cannot
interpret the new journal or generically replay the new queue rows. Existing
booking and transport domains remain intact when either side updates metadata.
Original bodies and lossless row digests remain preserved through account
database reopen, export and refused cleanup.

Recovery checks the server's exact outcome before any retry. A successor Auth
session may check or withdraw the original, but cannot execute an unknown
command from its predecessor. Withdrawal is armed durably before its request;
a lost cancellation reply or a failure before send resumes that decision after
reload. Reviews have an outcome endpoint and cannot be withdrawn or rewritten.

A proposed dispatch has a durable server acknowledgement, while its business
state remains explicitly `proposed`. The journal's `committed` dispatch state is
therefore not proof that a stay has been published: its typed outcome carries
the business status. Proposed originals remain discoverable for withdrawal or
later review-outcome checks, without blocking unrelated subsequent dispatches.

## Qualification and remaining acceptance

The local driver uses a fresh nonce-owned RAM database, actual GoTrue password
and TOTP, PostgREST, the compiled website adapter and real Chrome IndexedDB and
Web Locks at desktop and phone widths. It injects only connection failures and
lost replies. SQL verifies independent hotel facts and exactly one row for each
created stay. Source and compiled-input hashes bind the qualification; the driver
cleans only its owned resources and credential payload.

This is the website protocol/form-controller qualification, not the production
stay forms, default App startup, service worker, older-App rollout, official
mobile client or hosted acceptance. The primary website boundary admits only the
new reads and explicit non-cancelling outcome lookups. Creation, changes,
withdrawals and reviews remain held there until the shared website controls and
complete refresh/recovery integration pass B02c3d3b. No new schema migration or
hosted change is part of this batch.
