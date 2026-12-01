# B02c3c3b1: observed transport conversion and complete provenance reads

The locally qualified conversion foundation now has a separate observed command,
immutable original-operation decisions, explicit outcome/cancellation, and current
reads that retain provenance. B02c3c3c now qualifies the website adapter and
retained conversion recovery; native conversion controls remain held. B02c3c3b2 now locally qualifies copy lineage, complete V3 reads and
portable provenance export; see `transport-provenance-transfer.md`.

## One original operation

`family.transport-conversion-command.v1` captures the original actor, linked
Person, Family, Trip, published layer and database session, plus the observed Trip
revision/legacy digest, full desired document and interpretation note. It cannot
be substituted for an ordinary booking, route or transport-document original.

The writer checks current private MFA/session, membership, linked Person, Trip
access and Direct reservation authority under the existing Trip/recovery lock.
It refuses retained reservation proposals. The private primitive then compares
the observed legacy state and atomically preserves the original and converts the
booking. The writer rechecks current authority before recording its immutable
terminal decision.

A retry uses the same original session and exact complete command. A committed
retry returns its existing receipt before resolving mutable catalog/day facts;
it never converts a second time. Changed intent, a cancelled original or a changed
original actor/session refuses. Receipt insertion is in the conversion transaction,
so a late failure rolls back current rows, provenance and decision together.

Outcome lookup and explicit cancellation require the same current linked actor
and current Trip access, while permitting a successor database session. They do
not require current Direct write authority. Lookup cannot execute an original.
An unknown lookup is pure. Cancellation records a terminal decision that prevents
later execution; a committed original remains committed. Mutable days, catalogs
and legacy rows are not reinterpreted while resolving an original.

## Current reads and exact original text

The context exposes the complete original, its exact PostgreSQL JSON text,
observation and current eligibility, with native controls false. A separate
current provenance read retains the original even after the live booking is
deleted. Current state is separate from the first explicit interpretation and
from the immutable acknowledgement.

`family.transport-booking-view.v2` reads current headers, routes, leg documents
and all retained originals from one STABLE content snapshot, with fresh authority
before and after. Every live booking carries an explicit nullable original-digest
marker. The client requires its corresponding original, rejects duplicates and
foreign/mismatched current states, and verifies all exact-text SHA256 digests
before returning the packet. Deleted originals remain present with null current
state. A v1 read of a Trip containing converted provenance refuses instead of
silently omitting it. V1 reads of other Trips retain their established behavior.

These contracts are not yet wired into the primary website or offline caches.
They do not establish native form, service-worker or older-App rollback acceptance.

## Transfer compatibility is an admission prerequisite

Trip copying deliberately resets booking references and creates a new proposal.
Copying an entire immutable original would reintroduce old references and other
source-specific facts into that proposal. Portable export also applies its own
protected-field and active-content rules. A raw historical JSON text must be
qualified against those rules before either transfer is admitted.

B02c3c3b1 initially refused new converted copies and exports explicitly while
retaining existing copy receipts and unconverted behavior. B02c3c3b2 replaces
these temporary guards with complete local backend transfer behavior: immutable
copy lineage without restoring reset references, complete V3 reads, and a labelled
filtered export with its own checksum. See `transport-provenance-transfer.md`.
Earlier B1 test evidence remains historical, including its two refusal cases;
the B2 suite replaces those expectations with positive transfer acceptance.

B02c3c3c now supplies qualified website integration and retained conversion
recovery; see `transport-conversion-client.md`. Linked stays/governance are next,
followed by complete native forms and B02d acceptance. Backend transfer qualification
does not establish website, hosted worker delivery or production admission.

## Verification scope

The owned RAM fixture uses real local GoTrue/TOTP and PostgREST for contexts,
conversions, retries, outcomes and reads. It also covers concurrency, successor
sign-in, revoked session/membership, read-only authority, stale observations,
late receipt failure, preserved exact numbers, live deletion, coherent concurrent
reads and compatibility holds. Actual captured SQL/HTTP bodies pass the current
client validators without dropping fields. Earlier timing/document/conversion
regressions run in the same fixture.

No hosted database, account, Edge Function, source publication or Cloudflare
version changes here. Browser forms, primary website conversion/recovery, hosted
artifact delivery and official mobile clients remain separate qualification work.
