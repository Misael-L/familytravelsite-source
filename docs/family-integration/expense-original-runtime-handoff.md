# B04b3c1 — retained exact expense originals

B04b3c remains in progress. This unit qualifies the local expense original runtime
and its typed mutation-adapter hook. Production remains schema252 / Cloudflare
ba5c7ff6; the local financial schema is256. No migration, API grant, real Auth/HTTP
service, hosted setting or published source is changed here. The normal
application does not install the new mutation hook or native controls yet.

## Original and status model

`ExpenseCommandSession` composes the existing exact SDK with the existing private
queue ownership primitives. Original requests are parsed and deeply frozen;
financial strings, targets, publication and observations are never rebuilt from
a numeric UI row. New retention requires the original observed context and its
explicit dispatch/native/authority admission. SQL255/256 still report closed
gates. Tests model admitted contexts through explicit injected ports; that is not
a grant or evidence of a working hosted endpoint.

The runtime is selectable only with the existing exact-reader local-v5 source
(`http://127.0.0.1:58071`) plus the separate
`VITE_FAMILY_EXPENSE_COMMAND_QUALIFICATION=local-original-v1` marker. There is no
default RPC/table transport. Context/save/outcome and current-snapshot reads must
be supplied explicitly. Every SDK invocation inherits the original operation
context, in addition to account/source/Trip/person/session/layer and private-device
fences on success and error. PostgreSQL remains the authorization authority.

Initial submission durably retains one exact original before dispatch. A complete
existing local original changes a second Submit into an outcome check, rather
than an automatic repeat. Only the separate explicit Retry action may re-dispatch
that same original after an unknown outcome, using the original sign-in and an
unchanged freshly checked observation. A successor session can inspect or cancel,
but cannot retry its predecessor's save. No context refresh rebases the command.

Direct acceptance is a committed expense result. Proposal acceptance is proposed
business work, not committed money. Checks/withdrawal follow the original's
current server outcome, including later approval, rejection or withdrawal.
Cancellation that discovers an existing commit refreshes it without undoing it.
Returned acceptance facts are deeply frozen before asynchronous publication.

## Durable queue and publication

The new expense-commands URL namespace is explicitly held by generic mutation
sync, including malformed or interrupted syncing rows. RetentionPolicy alone
would not have prevented generic dispatch; the integration test exposed that
missing hold and it is now registered alongside the existing original protocols.
The row body remains the entire exact original across actual IndexedDB reopen,
generic flush and retained export. No generic retry, coalescing, remapping or
conflict overwrite can turn it into a freshly built native expense.

The explicit runtime coalesces one same-action flight and rejects conflicting
actions. Exclusive cross-tab ownership, exact row/metadata comparison, existing
queue/import/archive guards and source/private-session checks precede effects.
A mismatched acknowledgement never exempts a retained row from the read guard.
The new expense-specific read guard recognizes proposals and cancellation of an
unknown operation, without weakening stay/file/governance response dialects.

Confirmed results require a fresh complete expense snapshot with the same current
owner/session, a sufficient Trip revision and, when present, a sufficient expense
revision. Complete Trip refresh is prepared and synchronously published under
the retained-row guard. Missing, unsupported, stale, foreign or failed refreshes
retain the original. Terminal work is acknowledged only after guarded publication;
there is no optimistic insert/delete, silent empty fallback or local guess that a
request succeeded. A proposal stays retained while awaiting its final outcome.

That active proposal retention temporarily blocks another local mutation for the
same Trip. It is a deliberate incomplete-stage limitation, not the final UX.
B04b3c3 must move accepted proposals into a qualified versioned journal before
normal UI admission, while preserving reviewer/outcome and terminal proofs.

## Actual caller boundary

`createExpenseOriginalMutation` accepts only the exact original plus an explicit
submit/retry/inspect/cancel action. It binds the canonical Trip, expense identity
and create/replace/delete HTTP method. The actual `tripResourceMutations` adapter
has an optional typed original-command hook. In the exact-reader qualification
build it refuses raw numeric expense mutations instead of entering legacy
list/upsert/delete/staging. The ordinary application does not supply that hook;
no default writer or hosted control is enabled by this unit.

## Remaining B04b3c

B04b3c2 must reconcile the actual database cross-callers and reviewer interfaces:

- Trip copy still inserts older expense header fields. Qualify canonical
  share/payer/item/assignment copying, historical unit/allocation preservation,
  new expense/item identities and mapped booking links. Original commands and
  receipts belong to their source Trip; never clone them into a destination.
  Record the new copy operation's provenance and preserve source permissions.
  Inspect the confirmation contract before deciding whether a copied cost is a
  template or carries actual payer contributions; never accidentally copy settled
  payment history or assume the old omission was the intended final policy.
- Generic expense proposal payloads still use the partial numeric model; older
  booking/reservation unlink/update callers also need exact observed integration.
  Adding the native command runtime does not qualify these definer/SDK callers.
- Public/reviewer interfaces need exact scope, stale-original, author/reviewer,
  permission and retry-proof qualification. Keep grants closed until accepted.
- The inherited origin checker still disallows a recorded forward config patch
  for `supabase/config.toml`; reconcile exact baseline/current bytes and history
  with a narrowly tested provenance record before release, not a bypass.

B04b3c3 follows with durable proposal/terminal archive versions, export/restore,
startup recovery and real authenticated transport/native caller wiring. B04c–e
still include receipts/retention, recorded FX, payment/settlement and full exact
financial display/editor, product/browser and paired release qualification.
TREK v5.2.2 remains deferred. This runtime does not qualify the full expense flow.

## Validation

The accepted fixture ports use the checked-in synthetic SQL255 original and
receipt, plus an explicitly modeled complete expense snapshot. Modeled admission
is declared in the tests. No restored business records, real tokens or credentials
are used, and no new SQL behavior is claimed. Dexie with fake IndexedDB and synthetic Web Locks exercise actual queue/request
adapters, loss/retry/ownership/publication cases and prior protocols. These checks
do not establish real-browser cross-tab behavior.
See `evidence/trek-521/b04b3c1-expense-original-runtime.json` for accepted checks,
exact source hashes and the remaining closed boundaries.
