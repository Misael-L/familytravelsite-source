# Lifecycle release: guarded database controller

B02f4c3b2 qualifies the new schema 233-to-239 database component against the fresh,
approved full-data recovery. It does not execute a production release or reuse
a consumed 233 executor. The website artifact, cleanup bundle and six migration
files remain unchanged. A separate read-only production query confirms that
the live 1,076-function baseline, definitions, owners and effective EXECUTE ACLs
match the recovered model exactly. Cutover still requires another fresh read.

The controller has one fixed physical SQL channel and a new private release-239 nonce
window. Admission requires the delegated CLI login, nonsuperuser postgres role,
known original migration receipts, exact function/ACL preimages, session hook,
background-job state and settled media/export activity. Locks use one consistent
order, with bounded requests and no network or backup work inside transactions.
The PostgreSQL identity/TTL guard and physical channel implementation are reused
as unchanged primitives; historical release controllers and recipes stay intact.

Pause temporarily closes explicit public command EXECUTE grants, blocks API
requests through a dedicated HTTP 503 hook, applies restrictive Storage write policies
and disables the two known cron jobs. No global Auth/platform freeze is claimed.
The original hook/configuration, cron records, function OIDs and Storage policy
preimages are retained privately. The command model uses explicit C collation
to avoid locale-dependent identity ordering. It covers 1,076 original functions
and 1,117 after the six DDLs, with 431/438 explicitly granted public commands.

All six migration bodies and their exact full-file ledger receipts execute in
one transaction, on one physical owner. Transaction-local PID, backend start,
transaction start and XID checks refuse a detached fragment. Every prefix checks
the expected ledger, function bodies/owners/ACLs, original OIDs, nonce window,
settings, Storage policies, cron and drained activity. The owner remains paused
after 239 commits. This receipt format stores each original migration file as one
statement-array element; it does not claim the CLI's statement splitting.

Reopening restores only the expected 239 grants after the exact acceptance
commitment, or restores untouched 233 before any migration commit. It restores
the permanent session hook and both original cron states: exports active,
Storage cleanup inactive. After 239 commits, the untouched abort is refused even
when lifecycle tables are empty. No down-migration path is supplied. A failed or
uncertain call aborts the channel and stops; it does not retry, renew credentials
or reopen. Source-rendering failures also stop before another request.

The full-data qualification passes 39 real local SQL checks. It covers competing
owners, maintenance-hook denial for three API roles, wrong/expired windows,
grant/catalog/cron drift, standalone fragments, physical channel replacement,
injected failure after each of six migrations, exact atomic commit, refused 233
abort after commit, acceptance mismatch and precise reopening. All 310 original
full-column table projections, 304,649 rows and sequences remain identical;
only the six exact ledger rows are added. Original function OIDs, role settings,
membership options and effective ACLs are preserved. 17 refusal/ordering/receipt
contracts pass separately, including modeled lost-reply stop behavior.

The inventory first refused a locale sort mismatch. Two early controller runs
stopped on SQL token spacing before any migration commit. Only the corrected
complete run counts as acceptance. All five owned offline RAM fixtures are
removed, including the inventory/failed attempts. No retained Docker volume,
original backup, hosted schema, Auth/QA, Edge function or Cloudflare deployment
was changed. Local CLI expiry adjustments are fixture-only.

This is SQL/ownership qualification over real Unix-socket CLI-role channels.
It does not newly qualify remote TLS/Management transport, actual REST/Storage
HTTP pause probes, a real lost-commit reply or external product acceptance. The
acceptance digest is modeled here. Those gates, durable stop inspection and
explicit bounded credential handoff belong to B02f4c3b3 ordered integration,
alongside full cleanup readback and protected inactive website staging. Full
release admission/execution readiness remain false. B02f4c3c performs controlled
rollout and hosted acceptance afterward; B02g follows. TREK v5.2.2 is deferred.

Evidence: `evidence/trek-521/b02f4c3b2-booking-lifecycle-database-controller.json`.
No outside-chat action is currently required.
