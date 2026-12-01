# B02c3d2a: governed atomic lodging creation

This batch supplies a complete backend creation protocol for one planned stay,
an optional new hotel reservation, and an optional owned arrival visit. It covers
Direct publication, a submitted Family proposal, approval/rejection, withdrawal,
exact retry and original-command recovery. B02c3d2b later qualifies editing,
existing-hotel links and numbered-stay Trash/restore; see
`governed-stay-changes.md`. Website form admission remains pending. Production
and the default App are unchanged.

## One unit of intent

`family.stay-create.v1` retains an explicit Direct/Propose choice, original actor/session, Trip revision and
lodging-projection hash. It explicitly selects civil dates or observed itinerary
day IDs. Local check-in guidance remains distinct from an appointment timestamp.
Hotel reservation dates are independent nullable civil facts; no stay dates are
silently copied into them. An arrival is explicitly requested by a new UUID and
its actual arrival-day UUID, or is absent. New arrivals belong to their own stay;
this creation API does not adopt or take ownership of an independent visit.

The normalized business rows remain in the existing stay, calendar subtype,
hotel reservation/calendar, link and visit relations. The command JSON is an
immutable write intent and retry/history record, not a second business state.
The old civil-only readers retain their refusal for numbered stays. A new bounded
coherent companion reader returns complete active stays, booking facts, owned
arrivals and shared submitted proposal intent without exposing original Auth
session IDs to other Family members.

## Authority and approval

Creation requires current MFA/session, membership, Person, Trip read authority
and schedule authority. Creating the optional hotel also requires reservation
authority. All requested domains must currently allow Direct or Propose. Mixed
Direct/Propose permission requires proposing the entire unit. A direct command
never falls back to a proposal after permission loss; an explicit proposal never
publishes automatically after permission gain. The proposal path never publishes one child while leaving another awaiting
approval. Only a reviewer with current Direct
permission in every requested domain may approve or reject it.

A submitted proposal is shared Family intent, not a private draft. It does not
create stay/hotel/arrival rows or advance their revisions. Approval rechecks the
original Trip and source/day observations under the existing recovery lock, plus
the current reviewer and active author Person. An expired author session does
not destroy a submitted proposal. A changed Trip produces a conflict without
materializing children; a reviewer may still reject that retained proposal.

The existing generic plan draft/request lifecycle remains intact. The specialized
immutable proposal and resolution relations keep the multi-domain lodging unit
indivisible; generic per-module approval must not split it. The website governance
UI still needs to consume this protocol before activation.

## Decisions and recovery

The original operation binds Trip, actor, operation UUID, original session and
command digest. A historical submission acknowledgement remains historical after
review; the outcome/read APIs report the current final decision. A successor
session for the same current Family Person may inspect/cancel the retained
original, but cannot execute its old-session command. Recovery validates pure
original syntax, not mutable lodging/catalog/day facts.

Unknown cancellation is terminal. A pending proposal can be withdrawn by its
original author even after losing write authority, provided current read/session
access remains. Approval and withdrawal serialize on the Trip lock and have one
immutable final resolution. A committed operation cannot be converted into a
cancellation. Reusing a review operation UUID for another proposal is refused.

The complete apply function uses the existing transaction-scoped visit and
native-stay contexts, and removes both before returning. Constraints enforce a
live owned arrival's same Trip, lodging, untimed classification and actual stay
arrival day for both calendar bases. The existing dated-calendar constraint is
updated through a pinned prior-function hash; it is not disabled. Neither GUCs,
client table privileges nor user metadata confer write authority.

Both new ledgers have RLS and no client/service-role grants. All internal helpers
have empty search paths and explicit execute revocations. Only the complete
public context, creation, outcome, review and coherent reader accept authenticated
callers. The backend protocol is not a website/native admission flag.

## Copy, export and rollout

Published normalized rows use the existing copy path, including mapped stay/day
and owned-arrival identities. Submitted unapproved intent remains separate from
published rows. Export includes portable submitted intent/resolutions scoped to
the selected exported Trips, using the existing secret-field omission and size
limits. Original session-bearing envelopes are not included in portable exports.

Local qualification uses nonce-owned RAM PostgreSQL, actual GoTrue password/TOTP,
PostgREST, concurrent operations, injected late failures and exact migration
rollback. The actual client validators are compiled against captured SQL/HTTP
packets without stripping fields. Private diagnostics and synthetic credentials
are retained only in private temporary fixture directories.

The older source fixture's temporary control files disappeared during this
batch. Recovery verified its independent retained Docker nonce label, image,
loopback bindings and all 187 source migration versions/hashes, then created a
new local control workspace. It did not replace the missing original files,
change the retained database, weaken fixture checks or copy business rows.

B02c3d2b now qualifies observed edits, existing-hotel linking, numbered-stay
lifecycle and reviewer-original recovery with the same atomicity and permission
rules. Next is website forms/governance, retained originals across interruption
and full desktop/phone acceptance. No
hosted migration, source publication or Cloudflare activation belongs to this
local batch.
