# Lifecycle release: real service maintenance checks

B02f4c3b3c1 checks the maintenance window with actual local GoTrue/TOTP,
PostgREST, Storage and SCRAM connections using TLS with certificate and hostname
verification. The local target, release acceptance and managed privilege
provenance remain modeled. This does not qualify Management credential issuance,
hosted transport, the complete release coordinator or production admission.

The service rehearsal found a real gap in the previous release controller:
Storage accepts an already issued signed upload through its service context, so
restrictive policies for anonymous and authenticated roles alone do not pause
that path. A temporary statement trigger now rejects Storage object inserts,
updates, deletes and truncates, including that service path. The original
trigger catalog, guard definition, owner, privileges and enabled state are
checked at each window inspection and handoff. Disabled, delegated or changed
guards are refused without changing the original window. The owned guard
function and its dependent trigger are removed during controlled restoration;
original policies and triggers must match their preimages afterward.

Twenty-nine actual service checks pass. An ordinary upload and private file
registration succeed before maintenance. Anonymous, member and service REST
requests then observe the actual PT503 hook. Insertion, replacement, deletion
and the preissued signed upload are refused while original private bytes and
the entire object metadata row remain unchanged. All six migrations commit
once under the pause. Two locally rotated SCRAM credentials transfer the fixed
operator context without extending either deadline. After explicit fixture-only
acceptance, the same Family/owner and member private read are restored. The same
signed URL then accepts only the expected new synthetic content. Both invalid
password and invalid hostname connections are refused.

PostgREST's configuration notification is asynchronous. Immediately after the
old maintenance schema is removed, a pooled request can still name its hook.
The bounded, read-only restoration check waits only for PT503/PGRST002 or the
exact missing `family_release239` schema response. None counts as success;
the original Family, person and user must return HTTP 200 within eight seconds.
Fourteen refusal and observation contracts pass, alongside the existing
controller, prefix and handoff contracts.

The fixture restores only schema and four static metadata tables from the
approved archive: 233 application migration records, 85 Auth migration records,
82 Storage migration records and 29 capability catalog rows. No original
Family/Auth records or media enter these API services. Extraction checks reject
missing, extra or incomplete metadata before startup. Namespace permissions and
four Storage relation permissions are modeled from separate read-only hosted
metadata checks. A compatible, digest-pinned Storage 1.98.7 service replaces the
historical bootstrap image, whose upload implementation cannot use the newer
versioning schema. Versioning is disabled in the synthetic bucket. Startup must
leave the restored Storage migration records unchanged.

The corrected controller also passes its 39 full-data SQL regression checks,
including all six injected atomic rollbacks and preservation of all 310 original
table projections, 304,649 rows, sequences and original function identities.
The clean sequential run removes its owned RAM target and expanded private
archive. An earlier concurrent run passed those assertions but its inventory
check observed this turn's retiring test services; its incomplete record is
preserved separately and is not counted as the qualified run.

The hardened source also passes all 25 full-data bounded-handoff checks,
including actual lost committed replies and inspection-only readback. Both
original deadlines and all original data remain preserved. The inspection SQL
now checks the statement fence; the earlier byte-identical query qualification
does not describe this changed revision.

These are database maintenance controls, not a claim that Auth or every provider
operation stops globally. The scoped service read verifies original private
bytes while member policy helpers are paused. Existing signed URLs are tested
as capabilities; none is published in the handover. Hosted reads of permission
metadata are recorded separately from the qualifications, which make no hosted
calls. No hosted data, permissions, QA account, Edge Function, source publication
or Cloudflare version changes in this unit. The website is not rebuilt.

The earlier controller and inspection bindings remain historical evidence and
must not admit this changed source. The new service binding is required before
integrating the full coordinator. B02f4c3b3c2 completes that coordinator, current
target/cleanup readback, Management/hosted transport checks and protected inactive
staging. Controlled rollout and hosted acceptance follow in B02f4c3c. TREK
v5.2.2 remains deferred.
