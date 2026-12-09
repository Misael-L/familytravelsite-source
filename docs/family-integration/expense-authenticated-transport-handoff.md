# B04b3c3b — authenticated expense transport checkpoint

This checkpoint completes the authenticated transport portion of B04b3c3b.
The unit and its parent remain in progress. Production is unchanged at schema252
and Cloudflare `ba5c7ff6`; schema257 remains local preparation with five financial
migrations pending. No SQL, grants, hosted Auth, Edge, source publication or
website activation changed here.

## Exact authenticated calls

The SDK now maps all seven schema257 command/proposal/reviewer wrappers and the
schema256 complete expense snapshot. Requests are checked and cloned before
awaiting authentication. Each invocation captures the browser client, source and
host lifecycle owner; success and failure are fenced against those captures and
the current sign-in. Host callers can bind even context/snapshot queries to the
opening user and session. A predecessor session may be inspected through its
outcome contract but cannot be used to dispatch a save or review.

These browser identity checks are lifecycle checks. They do not authorize Family
access or validate the JWT as a server would. The existing SQL independently
validates the actual Auth session, MFA and current Family/person/role authority.
The wrappers use the browser's ordinary Supabase client, not an administrative
key, table writer, staging path or numeric fallback. No dependency was upgraded.
A stale local TypeScript link was repaired to an existing lock-matching 6.0.3
installation for local verification; no retained source dependency changed.

## Website retained-command adapter

`createAuthenticatedExpenseWorkspace` binds the current private writable session,
repository actor, source, linked person, selected Trip, identity mapping and
published layer before exposing operations. It uses the actual SDK wrapper code
and existing durable expense session/journal, rather than requiring consumers to
supply modeled command ports. Its scope remains explicit localhost qualification;
normal application startup does not install it.

A new original must be prepared from an observation returned to that workspace.
Copied or caller-supplied observations cannot enter its new-command path, and a
prepared operation ID cannot be rebound to different original bytes. Current
server observation, permission and separate dispatch/native admission checks
still precede a save. Exact decimal strings reach the RPC unchanged.

The complete Trip publication callback remains mandatory. Acceptance cannot
retire an original merely because a financial-only or optimistic update succeeded.
A failed complete read, publication or journal transition preserves recovery.
Dropping offline after preparing an original still retains that original before
returning the reconnect refusal, without sending an authenticated request. A
lost save reply can be recovered through a fresh successor-session workspace;
inspection never dispatches the save again.

The current implementation still requires an already selected Trip. It is not
the cold startup discovery or native exact editor integration promised by the
whole B04b3c3b unit. The publication callback is modeled in these tests; the actual
cohort publisher and startup boundary remain to be connected.

## Reviewer originals

The new reviewer client captures the review operation separately from its author's
business original. It validates and freezes the complete proposal detail, reviewer scope,
command hash and decision into a frozen `family.expense-review-intent.v1` object.
It parses bound nested receipts/outcomes, allows successor inspection, and refuses
predecessor review replay or any replacement of the author's original. Stale
approval is refused; rejection can operate on a changed current financial state
without rewriting the captured business proposal.

The website adapter exposes checked lists/details, preparation and read-only
review outcome inspection. It exposes neither review dispatch nor cancellation:
those need a separately retained reviewer original and durable cancellation state.
The low-level SDK review/cancellation transport is implemented and tested, but it
is not a native UI admission or a durable host review runtime. SQL/native flags
remain closed. Historical receipts and journal entries are never current authority.

## Verification and remaining work

The qualification evidence records the exact checks, source bytes and local logs.
Tests use the actual SDK/website adapters and Dexie transactions with fake IndexedDB,
modeled browser-client RPC/Auth replies and synthetic Web Locks. They include
source/person/Trip/view/session changes on both response outcomes, closed admission,
readonly/offline refusal, complete-publication failure and uncertain acceptance.
They do not establish live GoTrue/PostgREST authority or real-browser acceptance.

Continue B04b3c3b with durable reviewer originals/outcomes and cancellation journals,
shared recovery guards, native typed controls and normal startup discovery, then
connect the actual complete Trip publication and cold recovery boundary. Do not
mark this unit complete from its transport tests. B04b3c3c full financial managed
exports/readers and B04b3c3d owned real-service/browser qualification remain next.
B04c–e full expense UI, receipts, FX, settlements and paired rollout still follow.
TREK v5.2.2 remains deferred. No outside-chat action is required for the next work.
