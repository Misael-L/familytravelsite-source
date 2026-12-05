# Schema240 handoffs and ordered service rollout

The corrected seven-migration database batch now has a locally qualified durable
journal, read-only inspection, two explicit credential handoffs and an ordered
service coordinator. The original six migrations, seventh visibility repair,
database core, all previous239 sources and consumed journals remain unchanged.

All58 contracts pass:15 durable-prefix,15 handoff,14 ordering and14 service-gate
checks.25 real SQL checks on the latest approved offline full-data restore prove
that the two handoffs preserve the original600-second window and300-second CLI
credential limit. Competing owners, unchanged authority contexts, modified role
rights, expired windows and a third handoff refuse. A committed handoff whose
reply is dropped remains pending until independent inspection; positive readback
never grants execution admission. All309 original projections,304710 rows,
duplicate multiplicity and sequences are preserved, and the RAM copy is removed.

The ordered coordinator also passes29 actual owned-service checks with local
Auth/TOTP, REST, Storage and SCRAM over hostname-verified TLS. It confirms pause,
atomic database commit, complete cleanup-source installation, acceptance and
reopen in order. Each of the two handoffs occurs at its required boundary. A
completed local installation with a deliberately lost reply cannot be replayed;
a changed dependency is refused by inspection. The successful run restores the
normal request hook, job states,240 catalog and the same owner/Family. Private
file bytes and complete object metadata survive; all3481 frozen website files
and the complete cleanup candidate are compared again. Both fixtures and their
local credentials/TLS keys are removed.

The first service attempt stopped before service creation because its copied
fixture reference used an incorrect backup directory. That path was corrected;
the separate final attempt passed. Both attempt records remain preserved.

These are local qualifications. Hosted source publication, Access/version and
Edge metadata, managed grantor provenance and external product acceptance are
modeled. Cleanup installation here copies and checks the complete local source;
it does not deploy the hosted Edge Function. No hosted credential, production
QA, Supabase migration, source publication, Cloudflare upload or activation was
performed. No production profile is executable.

The [concrete240 adapters and native QA preflight](booking-lifecycle240-concrete-runtime.md)
are now qualified locally. Next bind the final rollout command and actual hosted
website activation/QA sequence. Fresh authority, recovery and normal233
state checks still precede controlled execution. Preserve the already published
source and inactive1baab22c version; do not repeat consumed publication/upload
intents, run the superseded239 launcher or down-migrate after lifecycle writes.
B02g follows; TREK v5.2.2 remains deferred. No user action is needed now.
