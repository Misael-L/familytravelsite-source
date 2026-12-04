# Booking lifecycle: real browser recovery

B02f4b1 qualifies 66 checks in actual Chrome, split evenly between a 1440-pixel
desktop viewport and a 390-pixel touch/mobile viewport. The compiled fixture
composes the existing Family planner boundary, shared desktop removal hook,
phone reservation-card hook, Trash/review panels, original journal and recovery
engine. It uses actual GoTrue/TOTP and PostgREST, real IndexedDB, and the browser's
Web Locks implementation. It does not mock the SDK, storage, locks or business
RPC responses. The phone path is browser emulation, not a physical phone.

The inherited schema-only fixture receives five unadmitted lifecycle migrations
without fabricating migration receipts. Thirty-two setup checks verify its
default API closure and real actor/session authority before fixture-only API
grants. All lifecycle dispatch/native admission declarations remain false.
Normal application startup is not enabled by this test composition.

The browser checks cover explicit Direct Trash and same-ID restore, generation
progression, retained bill/currency presentation, traveler-link counts, offline
refusal, and painted dialog bounds. They verify that the actual desktop and phone
removal hooks never call physical deletion. Synthetic file counts are zero in
these browser cases; B02f3g's separate byte/Storage qualification is inherited,
not repeated or replaced by these UI assertions.

Eighteen network fault injections distinguish requests aborted before dispatch
from replies discarded after a real successful server response. A lost reply
retains the original without optimistic removal. Explicit retry either sends
the same command unchanged or finds its durable receipt without another save.
Cancellation requires a separate confirmation. An interrupted cancellation is
armed in the original journal, its queue row is then deliberately removed in the
owned test database, and a real page reload recovers that journal-only original.
It confirms the cancellation without dispatching the abandoned mutation.

A live synthetic Family-role downgrade revokes Direct permission after a lost
committed response. Cold recovery still retrieves the existing receipt. A new
real sign-in cannot dispatch an earlier-session original, but can explicitly
cancel its own unknown attempt. Switching real accounts opens another private
database without exposing the former account's original; returning restores
that exact retained work. Separate source, Person, layer, private-owner, session
and disposal changes retire captured production workspace sessions.

Two real tabs share the same IndexedDB database. One holds the existing exclusive
queue lock while the other's recovery waits. The browser lock manager reports
the pending acquisition. Releasing the first lock allows exact-original recovery
with no duplicate save. This tests actual tab coordination; the five separate
database commit races remain covered by B02f4a.

A Propose-only traveler submits without changing the published booking. A
different reviewer approves or rejects. Lost approval replies retain the exact
review operation and whitespace-preserving note, disable note editing, and
recover after reload without a second review. The author's resulting receipt
does not expose the reviewer's note. Explicit author withdrawal leaves the
published booking unchanged and preserves the original proof.

The final exact-source run passes all 66 browser checks with no uncaught page
errors or external page requests. Application input hashes remain unchanged.
Full client TypeScript, Python compilation, JavaScript syntax and formatting
pass. Targeted ESLint passes with the Node/browser globals declared for the
mixed test runner; two Fast Refresh warnings remain in the standalone compiled
fixture, which does not use HMR. Earlier runs found test setup, asynchronous
assertion and filled-textarea locator mistakes; their owned services were
retired. No application or schema change was needed for these results.

B02f4b remains open. The next unit qualifies the full App/bootstrap composition,
older-client/queue and service-worker compatibility, and any remaining product
recovery gaps. This harness does not qualify signed-URL/browser-cache revocation,
physical phones, the official native shell, or every role/race permutation.
B02f4c must still coordinate compatible server/client contracts, grants/profile,
exact built-artifact acceptance, recovery/rollback and controlled rollout.
Current literal-false admission must not be flipped independently.

Supabase233/Cloudflare4725b6ee remain the recorded production baseline. No hosted
call, QA activation, backup, publication or deployment occurs here. TREK v5.2.2
remains deferred. Never reuse credentials, worker inputs or consumed rollout
executors from these retired fixtures.
