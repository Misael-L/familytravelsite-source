# Observed direct planning saves and recovery — B04e local checkpoint

Schema 287 adds direct planning commands, retained terminal outcomes and explicit
cancellation. A new `costs.planning` rollout is seeded disabled. This checkpoint
does not enable ordinary website/native controls or complete B04e. Proposal/review,
copy/export and application cold recovery remain next; TREK v5.2.2 stays deferred.

## Original and current authority

The separate write-context RPC returns the unchanged schema 286 planning context
inside an admitted envelope. The inner read-only admission and every financial v1
format remain unchanged. The RPC requires live AAL2/session/Trip/Family scope,
current Direct Costs authority and the current Family planning rollout. Reading
an ordinary context or possessing a proposal draft never creates Direct authority.

A command owns its operation UUID, existing expense UUID, full original scope and
complete captured context. Before an unseen save, the server locks the Trip and
shared expense-operation identity, checks the rollout/Direct authority and compares
the whole fresh context to the exact original. Parent financial collection generation,
row/FX/receipt observations and independent planning clock all remain bound. Same
values after an intervening change do not revive an old observation. Planning-only
saves preserve financial amounts, shares, payers, FX and the expense revision.

The separate operation UUID allows an explicit same-count save to record a terminal
no-op without advancing the planning or Trip clock. Repeating the exact original
returns its stored acknowledgement. Reusing its UUID with changed bytes, a cancelled
original or an existing financial operation is refused. The shared operation lock
and a reciprocal financial-journal guard prevent cross-protocol key reuse without
rewriting any predecessor function.

## Normalized retained history

The private immutable operation relation has a UUID primary key, actor/operation
uniqueness, relational Trip/Family/Auth/Person references, the original session and
historical expense UUID, canonical command hash, terminal status and acknowledgement.
It deliberately has no live expense foreign key: deleting the subject must preserve
its known effect and recovery receipt. Identity/binding checks compare the command
scope to the relational columns. The insertion trigger binds committed receipts to
the actual planning effect and unchanged money state.

Historical People referenced by the published original have indexed relational
references in a junction table, including the actor, creator and financial
participants. An immediate journal trigger atomically creates and validates the exact People
closure; an insertion guard refuses unexpected links. The check runs inside the
private RPC boundary without granting deferred checks private-table access.
Cancellation records are attempts and retain only their actor relationship. The
history cannot be updated, deleted or truncated. This preserves earlier financial
originals and avoids an untyped metadata column on the live expense.

The acknowledgement binds operation, subject, Trip, before/after planning state,
changed/no-op result, publication clock and original context digest. Its
`read_current_required` flag is always true. Recovery returns historical evidence;
it must not overwrite a newer current planning state in a caller's cache.

## Recovery and cancellation

Outcome lookup uses a live current private session of the same source account,
Family, Person and Trip; the original may belong to an earlier sign-in. Save still
requires the original sign-in. Subject deletion or recreation does not erase a
stored acknowledgement or make an unseen old observation executable again.

An unseen operation returns `unknown`. Explicit cancellation retains a terminal
cancelled record; save/cancel races serialize to one winner. Cancelling an already
committed operation returns that committed effect. It does not undo the planning
change. First cancellation of an unknown original requires current Direct authority
and an enabled planning gate. If either is unavailable, it fails without recording
a cancellation. Existing terminal outcomes remain inspectable after the write gate
closes. No client is allowed to treat an unconfirmed `unknown` as safely cancelled.
Suspended membership and revoked private sessions cannot recover another result.

The typed web client deep-freezes exact originals and validates effect/recovery
responses. It fences source, surface, account, Family, Person, Trip, session and
owner lifetime before and after asynchronous calls, including errors. Preparation
requires matching explicit write admission and cannot rebase a draft or turn a
proposal into Direct. It has no raw transport fallback, implicit retry, automatic
resubmission after `unknown`, successor-session save or native control admission.

## Export barrier and release limits

Retaining history before adding its export representation must not silently omit
it from a later Family export. A Family advisory lock serializes the first retained
planning operation with new export jobs. A queued/processing export blocks a new
planning operation atomically, including its count/Trip changes. Once planning
history exists, a new export request is refused until a subsequent qualified
export migration can include it. Existing completed artifacts remain unchanged.
This is a temporary barrier, not completed planning export functionality; the
planning rollout must remain disabled for production until that work is complete.

Only the three narrow public RPCs receive authenticated execution. Private cores,
history relations and installation metadata retain denied client access/RLS.
Definer wrappers enter the existing private boundary; invoker cores perform all
current checks with fixed search paths. See the
[Supabase function security guidance](https://supabase.com/docs/guides/database/functions).
The installation pins new routines/authorities, triggers and seeded feature state.
Unused rollback is transactional and refuses drift. Used history requires forward
recovery. No predecessor migration or routine body is rewritten.

Qualification uses nonce-owned bounded-RAM services restored from schema/static
catalogs only; all business records and GoTrue/TOTP accounts are new synthetic data.
56 owned service checks and 1510 backend tests in 40 files pass; 66
new command/client tests also pass against the actual API bytes. These runs
overlap and are not additive. Both TypeScript checks, formatting, 74 source
preservation checks and backend carryover pass. Source hashes and cleanup
proof are recorded in the checkpoint evidence. This is not whole-App, hosted-service or native acceptance.

## Next

Add planning proposal/review governance and its recovery outcomes. Complete the
copy/export representation and replace the temporary export barrier with qualified
history-aware behavior. Integrate source-owned cold recovery before inline
Persons/Days and derived estimates. Remaining Costs parity/localization and exact
SQL/compiled whole-App/real-service/tab/history/capacity qualification precede
paired rollout. IndexedDB 18, archive 19, queue 2 and the managed 8 MiB archive/
export cap are unchanged. The local target is schema 287 with 35 pending financial
migrations; hosted history, Cloudflare and source publication are unchanged.
No outside-chat user action is needed for the next local work.
