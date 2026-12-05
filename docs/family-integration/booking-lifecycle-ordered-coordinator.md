# Lifecycle release: ordered coordinator integration

B02f4c3b3c2a qualifies the local coordinator across the real database and local
Auth/REST/Storage services. The next subunit binds concrete source publication,
protected inactive Cloudflare staging and the hosted Edge write/readback adapters.
No production execution profile is admitted by this unit.

The preparation order is corrected: corresponding source publication and the
protected inactive version must be prepared and verified before starting the
short database-maintenance window. A slow publication or asset upload must not
consume that window. The earlier reviewed-input packet remains immutable byte
evidence; its publication/upload ordering is superseded by the new order binding.
Controlled activation, hosted QA and normal Access restoration remain later
rollout steps.

The coordinator composes the qualified database/handoff prefix with a separate
ordered journal. The full-plan digest is committed inside the fresh prefix plan;
an old prefix cannot be repurposed. The prefix remains the sole authority for
physical database ownership, the atomic commit and the two explicit handoffs.
The ordered journal records pause, database, installation, acceptance and reopen
intents before their actions. Both original journal deadlines apply, and neither
can be extended. Prepared source/version/target bindings are rechecked before
each step and before each handoff.

The exact frozen artifact and complete cleanup dependency closure are inputs to
the callbacks. One installation attempt follows the confirmed239 commit and
second handoff. Acceptance must bind the expected reopened state before reopening
is attempted. Actual owner bootstrap, normal hook/cron, the239 function catalog,
original private bytes and complete object metadata must match afterward.
An unknown or lost reply leaves its intent pending. Fresh installed/absent
readback remains inspection-only; absence never clears an uncertain intent or
permits replay. There is no automatic renewal, activation, down-migration or
historical cleanup-worker reinstallation.

Fourteen contracts pass. The final integration run passes 29 checks in two
sequential owned RAM service fixtures. It uses real GoTrue/TOTP, three REST roles,
Storage, SCRAM/TLS, all six atomic migrations and both bounded handoffs. It
rechecks all 3,481 frozen website files and all five cleanup deployment files.
Publication, version/Access preparation and hosted Edge deployment metadata are
explicitly modeled in these integration fixtures.

The fault case completes a real five-file local installation, then deliberately
drops its reply. Reexecution is refused. A changed SDK dependency is refused by
fresh SQL/source inspection. Restoring the exact file permits positive readback
without execution admission. Only explicit owned-fixture restoration then reopens
that test database; this is not production recovery qualification. The complete
case runs all five confirmed steps, verifies the actual poststate and reloads
both journals as inspection-only records. All owned services and test credentials
are removed. The first integration revision also passed; the final revision adds
the prepared-input check before handoff and is qualified separately.

Separate hosted read-only checks confirm the expected active Cloudflare version,
a healthy Supabase project, owner MFA, the complete cleanup version 3 source and
an Access challenge on the existing version URL. One short-lived CLI credential
qualifies the real pinned TLS connection, read-only transaction, exact 1,076-function
catalog and original 233 migration receipts. The initial attempt found a removed
old temporary CLI folder; a fresh private local configuration fixes that path.
No secret is included in the handover. Follow-up readback confirms the credential
expired, zero CLI sessions and no release window.

No Family/Auth/Storage business data, schema, Edge installation, QA account,
source publication or Cloudflare version changes here. The temporary CLI lease
is the only hosted operational change. The frozen website is not rebuilt and the
database/handoff SQL sources remain unchanged from the prior service binding.

Evidence: `evidence/trek-521/b02f4c3b3c2a-booking-lifecycle-ordered.json`.
Next B02f4c3b3c2b qualifies the concrete preparation and hosted write/readback
adapters, prepares the protected inactive version and binds fresh recovery/target
admission. B02f4c3c then performs controlled rollout and hosted acceptance.
TREK v5.2.2 remains deferred.
