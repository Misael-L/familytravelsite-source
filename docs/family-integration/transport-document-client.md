# B02c3c2: website transport adapter and retained recovery

The website now has a complete manual transport protocol port, explicit catalog
source lookup, coherent normalized booking reads and retained original-operation
recovery. Existing booking and route-only originals retain their meanings. This
local batch does not enable native transport forms, legacy conversion, linked
companions or production writes.

## Adapter and current reads

The explicit `/trips/:trip/family/transport-document` API provides create/edit
contexts, exact catalog selection, save and original outcome/cancel paths. The
SDK wrapper, Axios adapter and application dispatcher preserve the typed original.
They bind the request path, operation header, source URL, actor, Person, Trip and
published layer; a changed source/session/view or abort ends the operation. A
receipt cannot be used as current booking data.

`PlannerCohortBookings.openTransportDocument` is an explicit qualification port.
Its integration flag defaults off. It captures the complete canonical form state,
retains the original before execution, joins repeated submissions of that same
intent and requires a fresh coherent read after confirmed commit. Changing fields
after retention requires resolving the original first. A failed refresh keeps the
committed original and allows rereading without another write.

The normal booking reader preserves its existing RPC for legacy rows. If a read
contains `leg_schedule` rows, it requires the new complete booking/transport RPC.
A missing, refused or inconsistent complete read has no metadata-only fallback.
One STABLE database content snapshot returns the existing booking packet and all
normalized transport documents, with fresh current authority before and after.
The client validates matching Trip/revision, header fields, owned child/source
identities, leg references and day observations before publishing anything.

Native reservations retain the entire canonical document as
`family_transport_document`, in addition to the raw booking snapshot. Compatible
leg-time/day/reference display fields are projected explicitly; header dates are
not inferred from a partial event or a nearby numbered day. Stops without map
geometry remain in the canonical state. Native rendering and form qualification
still need to cover every canonical field, including separate civil-date and
zone/offset facts. The supported projection refuses normalized rows without their complete
document. Full saved-trip admission remains a separate qualification step. Source/read-session and repository context fences also refuse
late online responses after the original local read session ends.

## Original journals and compatibility

The established preservation key remains `-4`. The new
`family.original-command-archive.v3` adds a `transport_document` namespace while
keeping booking/route entries, bodies, hashes and proofs unchanged. Booking-only
and route-only writes keep their earlier formats until the new namespace is used.
An existing v3 journal is not implicitly downgraded by another protocol.

Complete-document queue rows use schema version 4, separate from generic queue
formats 1–2 and dedicated route originals at version 3. Generic replay never
interprets or sends them. Queue/decision updates use an owned database transaction,
lossless original identity/hash checks and a compare-and-swap against the captured
queue and journal. Terminal decisions preserve the original for export while
removing only the exact proven queue row. Unknown, unsupported or corrupt formats
remain retained and blocking.

The exact earlier v2 parser is preserved as a test fixture with only its type
import relocated. It holds a v3 journal opaque, blocks generic continuation and
refuses to rewrite it. Existing production booking-parser compatibility remains
covered too. This is parser/storage compatibility; it does not qualify a complete
frozen older App or service-worker rollback with normalized bookings.

## Recovery and admission

Recovery discovers the original on the current source/actor/Trip without sending
a command. It uses the shared product booking-recovery controls, explicit Check,
Retry and confirmed cancellation, and Web Locks across tabs. A new sign-in can
check or cancel the same linked actor's original, while execution still requires
the original database session. Checking a committed original archives its terminal
proof and performs no second save. Lost cancellation replies retain the original
and pending decision for explicit completion.

Primary website and SDK policies admit complete reads, catalog/context reads and
explicit read-only outcome lookup. The website outcome route always constructs
`p_cancel:false`; the SDK independently requires that exact read-only body.
Complete saves and cancellation remain outside the primary write admission until
the complete feature is qualified. The test port does not change those gates.

## Qualification and limits

Local checks cover the actual adapter/controller/SDK request boundary, IndexedDB
journals, queue blocking/export, session/layer/source changes and preserved older
originals. The database rehearsal reruns the earlier 140 cases plus seven complete
read cases, including a deterministic concurrent commit against the actual STABLE
content reader. Actual SQL/HTTP packets pass through the current client validator
without dropped facts.

Installed Chrome exercises the explicit protocol port and real shared product
recovery controls at desktop and phone widths, using fresh local GoTrue/TOTP,
PostgREST, real IndexedDB and Web Locks. Successful service responses are not
substituted. Faults deliberately stop sends or lose actual committed/cancelled
responses. Cold reload, two-tab retry/cancel, cleanup/export and real global
sign-out/successor sign-in are covered. The build and fixture inputs are hashed
before/after. Only owned RAM fixture resources are removed.

This does not qualify the default App bootstrap, complete native transport forms,
physical iOS/Android clients, service workers, full saved-trip/older-App rollback,
legacy conversion, automated transit or companion workflows. Those remain in the
delivery plan before production admission. No hosted changes occur in this batch.

B02c3c3a now locally qualifies the private conversion foundation and exact
original provenance; see `transport-conversion-foundation.md`. The observed
conversion lifecycle and coherent provenance reads are now locally qualified
under B02c3c3b1. B02c3c3b2 now qualifies complete V3 reads, copy lineage and
portable exports; see `transport-provenance-transfer.md`. B02c3c3c now qualifies
retained website conversion recovery; see `transport-conversion-client.md`.
Linked stays/governance are next. Full native forms and
B02d acceptance follow. The upstream upgrade remains deferred until baseline closure and owner
resume.
