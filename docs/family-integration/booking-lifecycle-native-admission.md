# Booking lifecycle: versioned native admission candidate

B02f4c1 adds the native candidate boundary without changing the historical
closed v1 context/proposal grammars or the v7 planner grammar. The new context
and proposal envelopes are v2; the complete planner envelope is v8. Their exact
native declarations are required. A v7 packet with its flag changed remains
invalid, and the new reader refuses old envelopes without falling back.

The additive migration installs seven native public RPCs: v2 context, proposal
queue, command, command outcome/cancellation, review and review
outcome/cancellation, plus the v8 complete read. Only `authenticated` receives
execution grants. Historical v1/v7 RPCs remain closed to application roles;
private tables and helpers receive no new grants. Every wrapper delegates to
the existing checked business protocol. The security-definer boundary is
necessary to call those private implementations without exposing their tables
or granting private-schema access to the caller. Empty search paths and the
postgres owner are explicit. Live AAL2/session, Family, Person, traveler,
Direct/Propose, distinct-reviewer and original-operation checks stay intact.

The context admission declaration identifies a supported protocol. Its separate
authority facts still determine which publication is allowed; it grants no
role or permission. Existing command, review, receipt and retained-journal
grammars remain unchanged so operation IDs and original private notes are not
rekeyed during admission or recovery.

One new candidate profile selects the complete booking cohort, v8 read,
native lifecycle handler and native controls through ordinary planner
bootstrap. It requires the existing exact website/API binding and refuses
qualification-marker drift. Current production/booking profiles retain their
old read generations and closed lifecycle controls. The new candidate is
recognized by the public build-configuration checker, native route boundary
and installed SDK fetch boundary. Only the seven exact native RPC/body shapes
and eight exact lifecycle action routes are added. Raw table writes, unrelated
mutations and invented/historical lifecycle endpoints remain refused there.
No production lifecycle profile is inferred or accepted by this unit.

The fresh synthetic GoTrue/TOTP/PostgREST fixture first checks the existing
closed boundary. Its temporary old API grants are explicitly retired before
native DDL is tested. A failure injected after function creation/grants must
roll back the entire native transaction. Real role/session/review operations
then use only the new RPCs. Rolling back the additive boundary must restore
the exact predecessor function catalog/ACLs while preserving all retained
booking/lifecycle/original/resolution/file-link/expense/audit rows. It does not
delete business state or replay an original. Its real ledger remains233;
raw candidate SQL creates no fabricated migration receipt.

The advisor comparison requires exact findings before/after installing the
native DDL. After business tests and rollback, only disappearing
`unused_index` INFO findings are allowed because actual workload can exercise
those indexes. Any new finding, disappearing finding of another kind, or
changed warning/error fails. Baseline warnings are not claimed to be resolved.
Fixture-only TLS is provisioned before bootstrap superuser is removed; all
migration and business checks run with the restricted postgres-owner model.
Only nonce-owned RAM services are created and retired, without changing
retained Docker volumes, system trust or hosted resources.

Client checks cover ordinary-bootstrap composition, exact profile and dual
request boundaries, strict native/old grammar separation, complete active and
retained projections, original transport/receipt preservation, current cohort
and recovery regressions. These are client/model checks plus actual local API
acceptance, not a claim of positive full-App browser acceptance for this new
candidate. The previous worker artifact lacks these new App inputs and cannot
be promoted as containing them.

Next B02f4c2 must build and bind the actual new candidate, verify positive
normal-App desktop/phone Direct, Propose, distinct review, cold/lost-response
and retained-original behavior, and qualify a production profile/final exact
artifact. Recovery capture, ordered deployment/rollback binding and controlled
rollout then follow. After real lifecycle writes, rollback must retain the
lifecycle storage and old-reader guards; dropping retained state to return to
schema233 is not a supported recovery action. Never replay consumed233 rollout
executors. Six migrations and the cleanup-worker update remain local. Current
Supabase233/Cloudflare4725b6ee are the recorded baseline, and TREK v5.2.2 remains
deferred. No hosted change, QA activation, backup, source publication or
deployment is performed here.

The final source passes157 local API/ACL/session/rollback checks with six real
AAL2 actors,656 client regressions in15 files, full client TypeScript, targeted
lint without warnings, formatting and Python syntax. All three owned fixture
attempts are retired. The first attempt placed fixture TLS setup after dropping
bootstrap privileges; this was moved before the restricted-owner checks. A
later attempt's exact post-workload advisor comparison correctly exposed
disappearing unused-index INFO notices; the final comparison permits only that
specific change and rejects added findings or any warning/error change.
The successful run retires16 such INFO notices. Its install-time advisor set
is exact and rollback restores the exact function catalog and grants. Three
complexity warnings in the initial client change were resolved by extracting
small routing helpers. Source-scope and exact exported-source checks accompany
the committed handover. Evidence:
`evidence/trek-521/b02f4c1-booking-lifecycle-native.json`.
