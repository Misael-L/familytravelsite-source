# Booking visibility correction before rollout

The owned frozen-App check caught SQLSTATE25006 on the dashboard reservation GET.
The restrictive booking visibility policy called the write protocol's locked Auth
session check. PostgREST runs GET/HEAD in read-only transactions, where that row
lock is invalid. The previously prepared233-to239 batch was never deployed.

Migration20261204090547 replaces only that Boolean visibility function's call to
`require_private_session(true)` with its existing nonlocking `false` path. Current
Auth session, MFA/Family assurance, active Person and Trip access checks remain.
Write commands keep their original locked boundaries. No table, policy, grant,
function OID, booking, linked file or lifecycle receipt changes. The original six
migrations remain intact. Both the forward and rehearsal-only reverse are pinned
to exact predecessor definitions; the reverse deliberately restores the known
GET failure and is not a production recovery recommendation.

The real owned test reproduces405/25006, verifies failed-DDL rollback, confirms
GET/HEAD200 after repair, reverses to reproduce the error again and reapplies the
fix. All1117 function identities/owners/ACLs and the retained booking graph stay
intact. Anonymous, AAL1, another Family's MFA owner, suspended membership, banned
account and the retired token cannot read the private booking.20 exact frozen-App
checks pass:10desktop and10phone, covering New Trip/MXN/seven undated days,
hotel creation/edit, conversion and restore lost-reply recovery, Trash visibility,
duplication and assigning dates while preserving day IDs. No uncaught page errors
remain.34 scope/admission/native contracts and74 source contracts pass.

These are owned local services, not hosted acceptance. External control-plane
metadata/source refs and managed grantor provenance are modeled. The corrective
DDL was applied locally without inventing a migration-ledger receipt. Every
started owned fixture and browser is removed; QA logout, ban, rejected login,
zero sessions and rejection of its retired token are verified. Early stopped
attempts remain preserved. The first attempted local teardown used the production
SQL adapter with an owned fixture credential; retirement SQL was unconfirmed for
that removed fixture, and a production connection may have been attempted. It
performed no hosted mutation. Subsequent teardown uses the explicit owned adapter.

The old operational admission is superseded, its source hash no longer matches,
and its new later-migration guard refuses the stale239 package even with otherwise
matching source evidence. Do not run or rewrite its saved intents or receipts.
The [atomic233-to240 database core](booking-lifecycle240-database-batch.md) is
now locally qualified for all seven DDLs. Next qualify its bounded handoffs and
ordered service owner, refresh recovery/current-state admission, and pair backend/
cleanup deployment with activation of existing1baab22c and actual hosted QA. The frozen
3481 website files and already-published source tag remain unchanged. Production
is still233; the live QA remains banned with zero sessions. No user action is
needed, and TREK v5.2.2 stays deferred.
