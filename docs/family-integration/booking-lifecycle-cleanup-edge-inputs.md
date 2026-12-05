# Lifecycle cleanup: complete Edge release inputs

B02f4c3b1 closes a prerequisite in the ordered release preparation. The earlier
handover pinned only the cleanup entry file, which had not changed. It did not
bind the changed worker or shared inspection helper that actually execute.
The current deployed version 3 was downloaded with all three transitive source
files and its deployment metadata. This is an audit predecessor, not permission
to reinstall an older worker after lifecycle writes.

The new function packet contains the entrypoint, worker, inspection helper,
function-local import map and the existing verified 587,207-byte SDK bundle. The
worker's one cross-function import is relocated to the exact helper copy in its
own function folder; that transformation is recorded explicitly. No worker or
shared-helper logic changes. The five deployment files, original canonical
sources, 17-module SDK lock/build witness, configuration and producer are bound.
Fresh hosted readback must compare the complete closure and function-local
import-map selector before it can attest installation. Missing/extra files,
changed helpers, symlinks, unexpected dependencies/configuration and fabricated
readiness refuse validation. Historical four-function release tools stay intact.

Actual compiled execution exposed a separate real defect: the pinned Storage
SDK returns HTTP failures in `StorageApiError.status`. The entrypoint read only
`statusCode`, so 404 and permanent 400 responses became generic retryable failures.
The entrypoint now retains `error.status` with `statusCode` as a compatibility
fallback. This changes the earlier entry-only witness explicitly. It does not
change the website artifact or six pending migration bytes.

The exact corrected packet builds without a network in the already cached,
immutable Supabase Edge Runtime image. Its compiled ESZip executes against a
synthetic RPC/Storage HTTP responder and an internal Node client on a new private
Docker network, publishing no host ports. 17 actual handler checks pass:
anonymous/wrong-secret denial before backend calls, CORS/method handling, retained
objects, three armed-conflict types, lease mismatch, unsafe/catalog/enqueue
failure, successful delete, 404 completion, 400 permanent failure and both cron
headers. They exercise the real pinned SDK and classifier. 13 artifact-binding,
seven physical-owner/isolation and 17 worker behavior regressions also pass.

Two early runtime attempts stopped at Docker's unavailable port publication on
an internal network. The private in-network client fixes that fixture limitation.
A third partial run found the status-mapping bug. Only the corrected full run is
accepted. All four fixtures’ 16 owned containers, networks and synthetic credential
files are removed; existing Docker resources remain. These are synthetic HTTP
contracts, not a new qualification of hosted services or actual private objects.

The reviewed inputs bind the complete cleanup packet and compiled proof to the
existing recovery, six exact migrations and frozen 3481-file website/source.
Its 260 browser checks remain inherited product qualification. The final public
entry file/metadata and complete source closure must still be downloaded after
any real Edge deployment. CRON_SECRET authentication and `verify_jwt=false` are
preserved. No cron, hosted Auth/QA, schema, function deployment, publication or
Cloudflare version changed in this unit.

Full release admission and execution readiness remain false. B02f4c3b2 next
qualifies the new guarded database owner, atomic six-migration ledger and
pause/reopen behavior. B02f4c3b3 completes the ordered operator, durable journal,
stop inspection and protected staging bindings. B02f4c3c then performs controlled
release and hosted acceptance. After lifecycle writes retain state, original
intents/receipts and all read/Storage guards; never use empty-state teardown or
automatic historical-worker downgrade. B02g follows; TREK v5.2.2 stays deferred.

Evidence: `evidence/trek-521/b02f4c3b1-booking-lifecycle-cleanup-edge.json`.
No outside-chat action is currently required.
