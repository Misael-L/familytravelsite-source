# Lifecycle release: durable database intents and stopped-action inspection

B02f4c3b3a qualifies the pause/database prefix of the new ordered operator.
Fully synced intent and HEAD records precede each database dispatch. A failed
reply, source check or receipt write stops the owner and preserves the pending
action. Restarted journals are inspection-only. Confirmed absence retains the
intent; a confirmed commit records its readback without admitting another step.

The new exact manifest and Journal239 policy reuse the unchanged filesystem,
hash-chain and clock primitives from release231_journal. Its internal v1 storage
header is retained. This does not consume an old packet, sequence, SQL recipe or
executor. An old sequence explicitly refuses the new journal subclass. Context
handoff, new capture, installations, acceptance and reopening remain excluded
from this narrower prefix until their own integration is qualified.

One bounded read-only repeatable-read request verifies the exact 233 or 239
ledger, function/ACL model, nonce, original OIDs, window, hook, Storage policies,
cron and drained activity. It takes the writer's advisory fence and refuses an
unclosed previous CLI owner. A renewed reader may differ only in finite CLI
expiry. Inspection may observe an expired window; it never extends it or
changes its context. The committed owner must match the physical identity
recorded with the durable pause. Private metadata is retained as commitments.

20 real local SQL checks pass on the approved full-data recovery. The successful
run drops a real reply after all six migrations and receipts commit once, closes
the owner, restarts the journal and confirms the result through a fresh reader.
Separate tests cover loss before dispatch, retained absence, wrong outcome,
another journal restart, renewed reader and expired-window inspection. Readback
changes neither database metadata nor execution admission. After explicit
fixture-only window restoration, all 310 original full-column table projections,
304,649 rows and sequences match, apart from the six exact new ledger rows.

15 contracts cover failed fsync, abrupt process exit, lost replies, failed receipt
writes, corrupt/unsafe journals, old-manifest refusal, source drift and no replay.
The first attempt stopped before container creation. A second run stopped when
the original-row audit still included the intentionally paused cron state. The
corrected complete run restores the fixture first and passes. Both owned offline
RAM targets and expanded private archives are removed; previous Docker data and
the approved backup generation remain preserved.

The fixture models release-plan commitments and external acceptance. Its explicit
window restoration is separate from the inspector and is not a production reopen
qualification. New remote TLS/Management transport, actual API/Storage HTTP
probes, bounded credential handoff, the full coordinator and protected inactive
staging remain unqualified here. The parent website artifact, six migrations,
cleanup bundle and controller binding are unchanged. Full release admission and
execution readiness remain false. No hosted project state, QA, source publication
or Cloudflare upload/activation changed.

Evidence: `evidence/trek-521/b02f4c3b3a-booking-lifecycle-database-prefix.json`.
Next B02f4c3b3b qualifies explicit bounded credential handoff; B02f4c3b3c completes
the whole ordered operator, real probes/readback and protected staging. B02f4c3c
then performs controlled rollout and hosted acceptance. B02g follows and TREK
v5.2.2 remains deferred. No outside-chat action is currently required.
