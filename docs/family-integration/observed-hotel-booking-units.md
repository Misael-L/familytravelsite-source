# Observed atomic hotel booking units

B02e3c4b1 qualifies a single existing-lodging reservation/stay/link/arrival writer
and original-operation recovery on local schema223. It does not admit the native
website forms. B02e3c4b2 now coordinates explicit saved-location creation
and address edits in the [hotel location unit](observed-hotel-location-units.md).
Coherent shared forms and browser acceptance remain subsequent gates.

## One operation and one proposal

`family.booking-unit.v4` carries the original Auth/Person/Trip scope, one operation
UUID, one reservation UUID, explicit desired Person allocation, reservation fields
and a complete `family.hotel-booking-companion.v1` choice. Creation requires a
hotel header and its independent nullable civil dates. Update accepts the
established header/date patch; ordinary booking timing, raw metadata, files,
costs and native `create_accommodation` documents are refused as a whole.

Reservation facts, normalized stays, numbered-day spans, links and owned arrival
stops retain their existing tables. No new business table, ledger, permission
switch or transaction permit is introduced. The existing immutable booking unit
operation/resolution ledger stores the original v4 command and its exact receipt.
Private stay operations apply inside that transaction; they do not dispatch
another public save or create a child proposal/decision.

The public protocol adds context/save/outcome/review/review-view v4 endpoints.
The established reviewer dispatch-outcome/cancellation v2 remains valid because
its original review envelope and receipt grammar are unchanged. Old save formats
cannot accept a v4 request. Old reviewers explicitly refuse a v4 proposal even
when rejecting it, avoiding a decision through an incomplete permission path.

## Observations and current authority

The opening observation binds the Trip revision, complete reservation/calendar
facts, explicit Person roster, stays and day spans, all links, saved-location
references, day observations and arrival/visit state. Counts and complete byte
bounds refuse oversized reads instead of truncating them. The server returns
active stay choices; a linked trashed stay is represented only by identity and
inactive status. Its retained contents do not appear as active choices.

Fresh dispatch takes the existing Trip recovery advisory lock, validates the
current private AAL/session and Family/Person relationship, and compares the
whole original observation while locking its relational children. PostgreSQL's
[locking rules](https://www.postgresql.org/docs/17/explicit-locking.html) apply
through the transaction. Current selected lodging/catalog and itinerary-day
facts are checked before any business DML. The original author must remain an
active linked Family person on approval.

Booking-only `retain` needs reservation authority. Every explicit stay/link
choice additionally needs schedule authority in the requested Direct/Propose
mode. Direct never falls back to Propose; Propose never publishes because rights
later increase. Approval and rejection of a combined unit require current Direct
rights in both domains. Review and final dispatch recheck current authority.
Stale proposals can be rejected or withdrawn without applying their children.

## Independent facts and relational replacement

Omitted stay fields preserve the exact observed original. Explicit null clears
nullable facts only. The complete resulting check-in window must remain valid,
including its day offset. Guidance remains `time(0)`, independent of hotel
reservation dates and legacy timestamps. Header notes and stay notes do not
overwrite each other. Unknown metadata is never reconstructed through a browser
number or replaced by an empty object.

An explicit create/link or changed lodging selection can align the reservation's
catalog identity with that selected lodging. The writer detaches an old active
link before changing the catalog identity, then applies the stay and restores the
checked relationship. All steps occur in one transaction with the original
constraints active. No broad catalog/Trash guard bypass is installed. A retained
unknown catalog identity is preserved when neither its relationship nor location
is explicitly replaced. Unlink retains the header/catalog and both stay/visit
facts. A link to a trashed stay can be retained for a booking-only edit; changing
that relationship requires restoring the stay through its governed flow first.

Private child observations are derived only after checking the whole original
unit under the Trip lock. They account for the parent's own preceding writes in
the same transaction; they cannot rebase an external stale request. Typed stored
clock equality keeps a `12:00` versus `12:00:00` presentation change a business
no-op with unchanged rows and revisions.

## Arrival ownership

Owned arrival movement preserves its UUID, notes and duration. An explicit
release leaves the visit active and independent. Ensure may reuse an existing
independent arrival at the selected location/day without taking ownership or
editing it. Otherwise it uses the explicitly supplied unused arrival identity.
Off-calendar creation cannot invent an itinerary day.

When moving the owner of a shared arrival, the original visit is released and
retained for its peers. That move requires Ensure with an explicit fresh arrival
identity. Preserve does not allocate a hidden UUID. A private compatibility
placeholder is inert unless an owned arrival already exists; it cannot create a
visit without that explicit Ensure policy.

## Recovery and compatibility

Immutable shape validation is separate from current day/catalog validation.
Unknown or obsolete named-zone/day choices can still be inspected or cancelled;
recovery does not reinterpret a historical command against today's facts. Exact
request hashing prevents changed-input reuse of an operation UUID. A successor
session belonging to the same user/Person may inspect or cancel an original but
cannot silently dispatch its old session-bound intent.

The receipt grammar remains v1. Initial dispatch still binds its Direct/Propose
choice; final outcomes must also accept an approved proposal's committed receipt,
or a rejected/withdrawn proposal's corresponding final receipt. The new client
outcome checker binds operation, reservation, Trip, actor, action and final status
without rewriting the retained original. The older dispatch-only checker remains
unchanged.

Existing v1/v2/v3 operation receipts remain exact. Trip copy and Family export
retain normalized hotel/stay facts and portable submitted unit intent. Copy does
not copy an unresolved proposal into published facts. Raw restore/import and
website startup admission remain separate gates.

## Local qualification and remaining scope

The owned Auth/TOTP/PostgREST suite exercises direct create/edit, explicit Person
allocation, omission/clear/no-op behavior, legacy microseconds/vendor numbers,
link replacement and Trash retention, numbered-day assignment, stale references,
whole-unit approval/rejection/withdrawal, combined permissions, inactive actors,
successor sessions, exact retry/cancellation, concurrent dispatch, review
cancellation, rollback after late child failure, arrival ownership, catalog
replacement, copy/export and historical receipts. Client checks consume synthetic
packets captured from that successful local suite. They do not contain hosted
credentials or Family data.

The only changed prior function bodies add v4 validation to the private immutable
operation binding and refuse v4 in the old v3 review dispatcher. Existing grants
are preserved. New private helpers have no browser/service-role grants; new
public endpoints require authenticated callers and enforce current access inside
the functions. Native controls remain false.

B02e3c4b2 adds the observed saved-location creation/address companions and matches
the existing ledger bounds to the admitted v4/v5 original sizes.
Next B02e3c4c integrates coherent reads, shared desktop/phone forms and retained
browser recovery; B02e3c4d qualifies actual browser/API flows. No hosted migration,
source publication, Cloudflare activation or QA reactivation is part of this batch.
Hotel/ordinary type conversion also needs an explicit link/timing policy in the
full-form qualification stage; v4 does not silently reinterpret either domain.
