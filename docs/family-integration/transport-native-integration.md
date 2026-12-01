# B02c3e2–e3: native transport integration candidate

The actual desktop `TransportModal` and phone `MTransportFormSheet` use the shared
Family transport editor when an installed planner cohort explicitly enables
`transportForms: true`. The normal App bootstrap remains held until B02d
acceptance. Default backend `native_controls` declarations remain false.

## Opening and authority

The editor reads the complete V3 booking packet and published planner view,
checks their actor, Family, Trip, revision and numbered-day agreement, and opens
the appropriate observed document or explicit legacy conversion context. A
catalog response, context or background refresh cannot rebase an existing draft.
The opening owns its read session, source, identity map, Trip, layer and lifetime.
Closing, changing actors, ending the private session or releasing the cohort
retires that opening. Late responses cannot close a newer editor or reveal the
previous actor's fields.

Manual creation/editing requires the candidate cohort, published layer and
current direct schedule/reservation authority. Automated transit, route finding
and import entrypoints remain separate. Released Family owners never fall back
to a legacy form. The raw `useBookingEdits.handleSaveTransport` callback also
checks the latched booking boundary before any reservation, cost or UI effects.
The native Family editor calls its observed port directly.

## Catalog choices

The first real API/browser run exposed a missing backend contract: airport and
airline catalog tables do not grant direct client SELECT. Reproducing successful
SDK reads in unit tests did not qualify that access path.

Migration `20261130205443_family_transport_catalog_choices.sql` adds two bounded
Trip-scoped read RPCs, rather than broadening table grants. Both use the existing
private-session, current membership/person and Trip assurance checks and the
booking scope lock. Search accepts an explicit airport/place/airline kind and
2–120 literal characters, searches name/code, excludes archived entries and
returns at most twelve stable ordered results. Punctuation is literal, never SQL
or PostgREST filter syntax. The exact choice returns only display fields and its
server observation from the same locked catalog row in one transaction. It
retains the existing complete-row fingerprint grammar. Public/anonymous/service
execution is revoked; authenticated execution still requires the scoped checks.
No catalog write permissions, Trip writes, tables or RLS policies are added.

The client validates the response format, Trip, kind, identity, duplicate/result
bounds and source reference. Adding a result only makes it available to the
stop/carrier selector. The user explicitly chooses it; typing a display name
does not invent a catalog identity. The complete observed save validates the
source again, so a later catalog change refuses the original command.

## Complete saves and legacy conversion

Normalized editing preserves every existing document/clock field, optional
null/empty value, child identity, source observation and independent companion.
Numbered days stay undated. Exact fractional seconds and explicit/unknown UTC
offsets survive the form; the server retains physical zone/offset validation.
Route replacement still requires its separate explicit review before Save.

Legacy conversion shows original details and the exact server `original_json`
text. It never reserializes that text through JavaScript numbers. The initial
conversion locks header and route facts; the user explicitly chooses the leg
clocks, explains that decision and confirms review. Conversion preserves the
immutable original and independent file/cost links. Header/route editing can
follow through a new normalized opening.

Before a valid first send, ordinary validation leaves the draft editable. After
that boundary the editor freezes the complete original intent. Unknown outcomes
retain that original in IndexedDB. Retry uses the same operation and complete
intent; Check/Retry/cancellation use the existing original-operation protocol,
Web Locks and retained recovery UI. Cancellation requires second confirmation.
A response acknowledgement never substitutes for a complete current read. The
cohort refreshes the full Trip, planner and complete booking packet after a
terminal decision before publishing current native rows.

## Qualification and release limits

The adjacent evidence records the exact implementation commit, selected client
regressions, real local Auth/TOTP/PostgREST desktop/phone browser proof, migration
rollback, local role/path audit, independent SQL companion/original checks and
source/compiled input hashes. Browser fault injection only blocks a send or
discards a real successful response. Synthetic credentials are private and the
nonce-owned RAM derivative is cleaned; retained source databases are preserved.
The MapLibre build uses the existing isolated-core fixture binding, not a new
production binding. Source exclusion review preserves the prior private boundary.

B02d remains responsible for full normal App startup, combined native lodging and
transport projection, frozen older-client behavior, service-worker acceptance,
sole-reviewer recovery for an unknown lodging review from an earlier session,
staging and hosted release acceptance. Native candidate qualification alone does
not activate these paths in production. TREK v5.2.2 remains deferred until the
existing Family baseline plan is complete.
