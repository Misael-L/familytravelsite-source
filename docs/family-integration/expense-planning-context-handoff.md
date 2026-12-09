# Scoped expense planning observation — B04e local checkpoint

Schema 286 adds one authenticated planning-context RPC and a typed, immutable
preparation/read client. It does not add a save, proposal, outcome, copy/export
format or inline control. Ordinary website and native write admission remain
closed. This checkpoint does not complete B04e; TREK v5.2.2 remains deferred.

## Coherent observation and permissions

`get_family_expense_planning_context_v1` takes an explicit Trip, existing expense
and exact desired planning counts. It returns the existing financial context,
current independent planning state, desired counts and extra observation fields.
The existing financial formats and every predecessor function remain unchanged.

The parent observation contains the complete financial state/revision, current
Trip/Family/user/Person/session, relevant targets and pending financial proposals.
The new observation also binds the existing durable expense collection generation,
full parent-row digest, FX digest, receipt-association digest and planning-state
digest. The collection generation survives deletion and recreation of an expense
UUID and increments even when financial values return A→B→A in one transaction.
Planning's independent clock covers set/clear and planning-only ABA. Together they
provide the observations needed by the next command layer; returning them does
not implement SQL command preflight or retained outcomes.

Reusing the existing collection clock avoids another identity table or an edit
to financial v1 contracts. Its conservative tradeoff is that an unrelated expense
change can invalidate a preparation. A fresh explicit preparation can observe the
new context; this reader never automatically rebases a retained draft.

The read uses the existing Trip advisory-lock and row-lock order, then rechecks
current session/scope and observed state before returning. Money uses saved
integer minor units and historical precision. Missing planning counts remain
NULL; the reader does not infer assumptions from participants or calendar dates.

The narrow public RPC follows the existing authenticated definer boundary;
its private implementation is an invoker. It checks the live private AAL2 session,
Trip access and Costs direct/propose authority through the established helpers.
Only `authenticated` receives public EXECUTE. Anonymous and service-role execution,
private helper execution and direct planning/installation-table access remain
revoked. Fixed search paths are explicit. A definer is necessary here to enter
the established private database boundary, not to bypass a permission failure.
No account authorization comes from editable user metadata. See the
[Supabase database-function guidance](https://supabase.com/docs/guides/database/functions).

A child with proposal authority can read a proposal preparation; that does not
create Direct authority. Both outer commands/native admission flags remain false,
as do the inherited financial dispatch/native flags. The current write rollout
is not enabled by reading an editing context.

## Client lifetime and strict contract

`expensePlanningContext.ts` validates exact bounded fields, both expense identities,
the existing financial target/precision binding, canonical bigint generation,
planning revision and digest syntax. It rejects any admission upgrade. Parsed
contexts and drafts are owned deep-frozen values. A draft includes its source
origin, operation UUID and explicit Direct/propose choice but contains no command
or dispatch method and cannot be used as an executable financial original.

The supplied port must be independently authenticated. The reader owns inputs
before awaiting it and checks source, surface, Trip, Family, user, Person, session
and owner lifetime before/after the asynchronous call, including rejected calls.
It verifies response scope, expense and exact desired values. Invalid input is
rejected before I/O. The assertion for an existing draft compares the whole
observed context; it neither upgrades permission nor replaces an older original.

## Migration and qualification

The migration requires the exact schema 285 predecessor. An installation record
pins the new routine authorities and trigger definitions. Install and unused
rollback are transactional. The unused rollback changes no existing financial
function, count or business row; grant/trigger drift blocks it. The first successful
read permanently records use, after which uninstall is refused and forward
recovery is required. Failed/denied reads do not set that marker.

Qualification uses fresh nonce-owned RAM services restored from schema/static
catalogs only. All Families, Auth accounts, TOTP factors and expenses are newly
created synthetic data, and existing identity-binding guards stay enabled. The
service proof covers actual GoTrue/TOTP/PostgREST, permission denials, coherent
reads, same-transaction financial/planning ABA, count clearing, expense
recreation, successor sign-in, membership suspension, session revocation and
rollback/history refusal. It does not qualify a planning writer or the compiled
website. Owned services are cleaned up after the rehearsal.

All 40 owned service checks and 1,444 backend tests in 39 files pass. The
60 new context/draft tests also run against the actual API bytes; the runs
overlap and are not additive. Both TypeScript checks, formatting, 74 source
preservation checks and backend carryover pass. Source hashes and the complete
check list are recorded in the accompanying evidence receipt. No hosted Supabase or Cloudflare action is part of this checkpoint.

## Next

Add observed planning commands and retained outcomes/cancellation, followed by
proposal/review governance. They must compare the original full parent observation
and independent planning state under the same lock and current authorization;
the storage core alone does not provide that authority. Preserve the exact old
financial state, command and receipt shapes. Complete copy/export and cold recovery
before enabling inline Persons/Days and derived estimates. Remaining Costs
parity/localization and complete SQL/compiled whole-App/real-service/tab/history/
capacity qualification still precede paired rollout.

The local target is schema 286 with 34 pending financial migrations. Hosted
schema history is unchanged. IndexedDB 18, archive 19, queue 2 and the managed
8 MiB archive/export cap are unchanged. No outside-chat user action is required.
