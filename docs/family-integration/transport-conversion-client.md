# B02c3c3c: website conversion and retained original recovery

The website adapter now has an explicit conversion protocol, distinct from
complete document saves and the older route/booking originals. A qualified
conversion session opens the observed legacy context, verifies its exact text
checksum, and retains the proposed document and explanation together before
sending. It cannot rewrite or invent a replacement observation on retry.

The qualified planner composition selects complete V3 reads for every booking
read, including a Trip with no live normalized booking. Direct conversion
originals and copy lineage remain available after booking deletion. Every live
projection includes its verified current document and any direct original or
copy marker. A V3 failure has no V1 or metadata-only fallback. The existing
baseline reader stays separate until complete workflow admission; the explicit
`transportConversion` option enables this qualification path. Native forms,
default App bootstrap and hosted admission remain separate work.

## One durable conversion original

A new `family.transport-conversion-intent.v1` contains the source URL and the
existing complete conversion command. The command keeps its original actor,
session, Trip, reservation, observation, explicit document and resolution note.
The HTTP adapter binds path, body and retry header to that same identity. Current
source, actor, layer and repository/session ownership are checked across awaits,
including asynchronous original-text verification.

Queue schema 5 stays opaque to generic replay and earlier document/route readers.
A shared version 4 preservation journal adds a separate `transport_conversion`
domain without restamping older originals. Other protocol writes preserve this
journal version and conversion entries. Unsupported journals or representations
remain opaque and block changes. Existing archive bounds and lossless row hashes
continue to apply.

A retained operation is settled only by a matching terminal backend outcome.
Unknown Check performs no mutation. Retry first checks the original outcome;
only its original sign-in may execute an unknown command. A successor sign-in
with current linked ownership can inspect or confirm cancellation. Cancellation
retains a durable pending decision before sending; a lost response or page reload
resumes that decision rather than converting the booking.

Queue locks serialize decisions across tabs. Before removing the live row, the
client verifies that the queue, original, archive and terminal proof still match.
Cleanup, export and local-account database changes preserve retained work. A
committed conversion is followed by a fresh complete current read; the historical
acknowledgement never substitutes for the current booking state. A failed refresh
can be retried without executing the conversion again.

## Website and SDK boundaries

The explicit context and retained-original reads and read-only outcome lookup
are admitted in primary read/write profiles. Conversion execution and cancellation
remain outside those primary write scopes until native workflow acceptance. The
local qualification composition exercises the complete protocol through the real
adapter and SDK with synthetic local services; it is never a deployable entrypoint.

The original reader returns the backend's exact immutable text and verified
checksum. Portable export history remains a different filtered format and grants
no restore/replay authority. The complete read preserves restricted copy markers
without disclosing inaccessible source identifiers.

## Qualification scope

Client tests cover exact retention before send, joined submissions, required
explanation, changed intent refusal, lost commits and cancellations, successor
sessions, generic replay refusal, failed refresh, HTTP owner/header/source binding,
source/actor/layer/offline/form lifetime changes, corrupt provenance, deleted
originals and copies, cleanup/export and older namespace preservation.

The dedicated browser fixture uses owned RAM services, real Auth/TOTP/PostgREST,
real IndexedDB and Web Locks at desktop and phone widths. It seeds separate legacy
cases so conversion is never mistaken for editing an already converted booking.
It injects failures only before sending or by discarding a real successful response.
Afterward SQL compares all original snapshots, including opaque numeric text,
and confirms cancelled cases retain their legacy business rows. This does not
qualify complete native forms, service workers, full older-App rollback, physical
mobile clients or hosted production behavior.

No new database migration is required in this batch. The nine existing unpublished
transport migrations remain prerequisites. Next is linked stay companions and
Family governance, then complete native transport forms and full B02d acceptance.
The upstream upgrade remains deferred.
