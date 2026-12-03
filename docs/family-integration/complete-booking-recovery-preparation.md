# Complete booking recovery preparation

B02e4c2a prepares recovery for the exact schema210 to schema231 booking group.
The successor inventory records the 21 existing migration files and their hashes;
it changes no SQL and preserves every earlier manifest. A separate generation on
the existing approved backup drive captures the database, Auth records, roles,
Storage identities and private media. Earlier generations remain intact. Media
reuse still requires identity and byte verification, followed by a separate
verifier that rehashes the completed archives and every stored object.

The cold-restore rehearsal uses a newly created, nonce-owned PostgreSQL container
with bounded RAM, no persistent volume, host bind, network or published port.
Cron execution and outbound database requests remain disabled. Every archived
table projection is checked as a multiset, including duplicate multiplicity;
roles, memberships and sequence states must match the snapshot. The local
migration session uses the managed nonsuperuser identity and previously qualified
Supautils configuration. It does not emulate end-user authentication or claim a
complete managed-project restore.

The transaction rehearsal injects failure after each of the 21 migration prefixes.
Each failure must restore the entire original schema, data, ledger, role graph,
database settings and sequences. The complete group then commits with exact SQL
receipts. Checks cover 37 booking/planner RPC permissions and the RLS and ACLs of
all 14 new tables. Existing SQL contract suites and every captured Storage policy
must continue to pass. All original data projections are checked again afterward.
The two source-defined security-coverage entries are validated as exact additions;
every pre-existing registry row must still match its archived value.

Committed-schema fallback has a narrower, explicit meaning. The tested admission
rollback disables only the five booking UI flags, preserving booking tables,
originals, decisions and permissions. Reapplication must restore the exact
function graph and schema. This is not a destructive downgrade of committed data.
The separately qualified retained production client preserves newer pending work
and cancellation intent, as recorded in B02e4b2 and B02e4c1. A database restore
must not be substituted for uncertainty recovery or silently discard later writes.

The decoded plaintext archive and owned RAM target are removed after the run.
Private backup media, synthetic test exports and operator diagnostics are not
website publication material. A recovery capture does not change the deployed
schema or website.

The read-only snapshot is not a locked cutover snapshot. B02e4c2b must still
qualify the exact schema210 to231 write barrier, physical operator, bounded
credential/context recovery and release journal before binding an operational
packet. B02e4c3 then freezes the final website source and artifact; B02e4d owns
exact-artifact and hosted acceptance before controlled rollout. Existing schema210
release controls do not authorize the newer group. Production remains schema210,
and TREK v5.2.2 remains deferred.
