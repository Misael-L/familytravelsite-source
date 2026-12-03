# Complete booking cutover controls

The schema210 to231 group has separate, explicitly selected controls. The pinned
catalog comes from a native restore of the verified recovery generation and
records every affected public function's owner, definition hash and semantic
EXECUTE ACL at each migration boundary. It covers 48 existing and 39 new entry
points. The four retired export entry points remain disabled.

Canonical copies of the private operator modules live under `scripts/backend`.
The established `scripts/family` import paths retain exact compatibility copies.
Packaging checks both copies against the native-qualified bytes; website source,
client APIs, browser tests and build material remain retained.

Pause requires the exact schema210 ledger, permanent session hook, managed
operator identity, scheduler state and settled export/upload state. It captures
the original command permissions and configuration, revokes the selected API
execution grants, pauses export scheduling and installs restrictive Storage write
policies and the temporary request guard. The guard rejects writes and preserves
the permanent session check for permitted read methods.

Every migration boundary validates the nonce, finite deadline, operator context,
exact SQL receipt, function revision, paused ACLs, policies and scheduler/config
commitments. Source ordering and hashes are checked before rendering the single
invoker group. An untouched abort restores the exact baseline; committed target
reopen requires the original runtime acceptance binding and canonical target ACLs.
A partial release cannot be reopened or treated as an untouched abort.

Explicit CLI context recovery accepts only baseline210 or target231 and a
previously captured private context digest. Only credential expiry may change;
role identity, attributes and memberships remain bound. Renewal does not reopen
writes or extend the original deadline. Baseline recovery requires a fresh capture;
target recovery retains the committed outcome. At most three explicit generations
are accepted. These helpers neither issue credentials nor change hosted roles.

Local qualification exercises real PostgreSQL roles and registered Supautils
policy on an isolated RAM restore, including direct pause/abort, CLI context
renewal, drift refusal, all 21 controlled group failure boundaries and canonical
reopen. The fixture models the known Supautils and request-hook configuration
explicitly, then removes its temporary CLI setup and restores the captured role
expiry. Original data, roles, memberships, sequences and Storage policies must
remain intact. No authentication claims or successful API responses are invented.

This qualifies the SQL and local operator-context contracts. The physical retained
connection and capture owner, TLS/SCRAM credential transport, HTTP admission
probes, uncertain-result journal and exact release driver still require schema231
qualification before operational packet binding. The final frozen source/artifact
and hosted acceptance follow. Local SQL attestation alone never authorizes a
production reopen. Historical controls and all migration SQL remain unchanged;
TREK v5.2.2 stays deferred.
