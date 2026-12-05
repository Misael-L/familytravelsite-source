# Atomic schema240 database batch

The locally qualified batch applies the original six lifecycle migrations and
20261204090547 in one physical transaction under maintenance. The intermediate239
state is never exposed. The original DDL bytes and catalog phases0–6 stay exact;
phase7 changes only the private booking visibility function definition. Its
catalog matches the previously tested read-only repair and20 frozen-App checks.

The new catalog loader requires exact canonical bytes, including Boolean types;
a red contract caught Python numeric/Boolean equality accepting substituted
metadata before that check was tightened.21 controller contracts now pass.
All41 actual SQL checks also pass on a new offline RAM restore of the latest
approved schema233 recovery: competing owner, expired/mismatched window, ACL/job/
catalog drift, unexpected channel replacement and unowned fragments refuse.
A failure after each of the seven migrations rolls the whole group back. All
seven exact ledger receipts commit together; acceptance gates reopening, and a
committed batch cannot use the untouched233 abort path.

All309 original full-column projections and304710 rows, their duplicate
multiplicity and sequences are preserved. Pre-existing function IDs, final
function definitions/owners/ACLs, role settings, original job states, normal
request hook and Storage trigger preimage are verified. Both owned RAM fixtures
and expanded private SQL files are removed. The pause request is3236435 bytes
and the atomic group717030 bytes, within the existing4MiB physical channel.
The bounded request/window settings and nonsuperuser CLI profile remain.

This qualifies the database core. Acceptance is modeled here; managed privilege
and membership-grantor provenance follow the existing owned restore model.
No hosted Auth/REST/Storage, refreshed remote TLS, credential handoff, ordered
service/cleanup installation, website activation or hosted browser acceptance is
newly qualified by these tests. None is implied by a passing local SQL receipt.
No production profile is executable and nothing was deployed.

The [two explicit handoffs and ordered240 service owner](booking-lifecycle240-ordered-rollout.md)
are now qualified locally. Next qualify the concrete hosted adapters and prepare
coordinated backend/cleanup rollout, existing1baab22c activation and hosted QA. Fresh authority/recovery checks still
precede execution. Preserve every old packet/journal for inspection; the stale239
launcher remains superseded. The website's3481 frozen files and published source
are retained. B02g follows; TREK v5.2.2 remains deferred. No user action is needed.
