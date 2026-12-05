# Lifecycle release: bounded credential-context handoff

B02f4c3b3b qualifies explicit handoff to a renewed CLI-role context before or
after the atomic six-migration commit. It does not issue credentials or select a
hosted target. A new exact manifest admits at most two handoffs inside the
original 600-second window. Existing prefix journals and old executors are not
repurposed. Prior owners must close before the renewed channel is admitted.

The handoff verifies the original nonce, window commitment, complete catalog,
ledger, policies, hook, background jobs and drained activity. Only the finite CLI
expiry may differ in authority records, and it must increase. The original
database and journal deadlines remain fixed. A protected preimage and bounded
history live only in the transient release-state table; no application schema,
business record, existing migration or public function changes.

Fully synced journal intent precedes the authenticated handoff request. The
transaction records its generation, previous commitment, protected metadata and
physical owner. It preserves the original migration owner after a committed239
handoff. A lost reply keeps the handoff pending. A fresh read-only snapshot can
confirm the installation, including the original preimage and full-state receipt,
but positive readback remains inspection-only. No automatic renewal, replay,
reopening or deadline extension follows it. A separate explicit handoff may
admit the next fixed owner while the original budget remains valid.

25 real local SQL checks pass against the approved full-data recovery. They cover
an actual lost handoff reply, journal restarts, refused live prior owner, unchanged
context, wrong preimage, authority drift, expired window, both handoff positions,
single atomic migration commit and third-handoff refusal before a request.
After explicit fixture restoration, all 310 original full-column projections,
304,649 rows and sequences match apart from the six exact new ledger rows.

15 new contracts and 15 earlier prefix regressions pass. The shared inspection
assertions are factored once for read and handoff transactions; both prior
read-only queries remain byte-identical. Two initial SQL runs stopped on JSONB
operator precedence in the protected-state comparison. Explicit parentheses fix
the expression, and only the corrected complete run qualifies. All three owned
offline RAM targets and expanded private archives are removed. Previous Docker
data and the approved backup generation remain preserved.

This qualifies context handoff over real local CLI-role channels. Local expiry
adjustments model credential renewal; Management issuance, newly qualified remote
TLS, actual API/Storage probes, production target admission, the full coordinator
and protected staging remain outside this unit. The target and external product
acceptance are modeled. Fixture restoration does not establish a production
reopen qualification. Full release admission and execution readiness stay false.
No hosted project state, QA, source publication or Cloudflare upload/activation
changed. The frozen website and complete cleanup bundle remain unchanged.

Evidence: `evidence/trek-521/b02f4c3b3b-booking-lifecycle-bounded-handoff.json`.
Next B02f4c3b3c completes the whole ordered coordinator, real probes/readback and
protected staging. B02f4c3c then performs controlled rollout and hosted acceptance.
B02g follows; TREK v5.2.2 remains deferred. No outside-chat action is currently
required.
