# Conversion contexts and retained browser originals

B02e3c5d1 connects the already qualified schema229 conversion functions to the
versioned client transport, mixed review parser and durable recovery journals.
This is the prerequisite for the shared conversion controls. Those controls and
their complete desktop/phone acceptance remain outstanding. Normal read/writer
admission and hosted state are unchanged.

## An explicit update operation

The caller must request a v6 conversion context for an existing reservation.
Neither the transport nor its handler accepts conversion creation. The regular
booking opener refuses this context; changing an ordinary form field cannot
silently turn its opening into a conversion.

The context validates the actual booking, normalized venue, classified clocks,
numbered days, active roster, active and retained stay link, complete location
impact registry, combined admission and all observation digests. Hotel clocks
are allowed only through this explicit version. The top-level nullable venue is
compared with the normalized state pair without relying on JSON key order.
No fake ordinary/hotel context is constructed to enable a different writer.

The v6 review view includes v1 through v6 proposals. It retains the established
current-state/reference checks, requires each conversion's allocated identities
to be distinct, and accepts an exact original only for its author. Reviewers see
the redacted intent. Missing current records, identity collisions and an author
original inserted into a reviewer's view refuse the whole packet.

## Dispatch and recovery keep their original protocol

Save and outcome requests select the v6 functions from the retained original's
format. A conversion review uses its v6 execute and outcome wrapper; its outcome
wire format remains the established review-outcome.v2. Historical review
wrappers keep their existing endpoint selection. There is no endpoint fallback
or reconstruction of a command from current form fields.

Conversion saves use retained queue schema17 and reviews use schema18. The
generic queue format remains unchanged and treats both as opaque originals.
The established explicit recovery engines retain their account, Person, Family,
Trip, source, publication-layer, sign-in and active-opening fences. A later
sign-in can inspect or cancel an original but cannot dispatch its earlier save.

A lost save/review reply is resolved through its durable outcome before retry.
Cancellation is journaled before the request; losing that reply leaves a pending
original until a terminal outcome is verified. A proposal's submission original
remains exact when its later approved outcome replaces the earlier proposed
proof. Invalid hashes, mismatched outcomes or changed retained rows refuse
without deleting or rewriting the original. Clearing local data also refuses
while unresolved retained work exists.

## Older clients must preserve unfamiliar work

The metadata archive advances to `family.original-command-archive.v9` when a
conversion save/review enters it. V9 deliberately keeps the same domain fields
as v8: no new browser table, duplicate archive or database migration is needed.
Its version is sticky even if a domain becomes empty. Updates to other command
domains preserve conversion entries and prior domain bytes.

Reusing v8 would let an older reader recognize metadata whose booking command
grammar it cannot process. A new version makes that reader refuse a rewrite and
preserve the archive as opaque work. Tests use a frozen copy of the preceding
commit's actual v8 reader, with only its type-import path adjusted. This is a
compatibility boundary, not permission for an older client to replay a v6 save.

## Local qualification and remaining work

Eight owned local API cases use real Auth, TOTP and PostgREST against schema229.
They capture actual hotel/ordinary/classified-clock contexts, mixed v1/v5/v6
review views, author/reviewer redaction, approval, rejection, authority changes,
unknown cancellation and later-session recovery. Function bodies and ACLs are
unchanged; local advisors report no new findings. Owned fixtures and temporary
RAM resources are removed after the run.

The client selection passes 301 cases, including 30 new conversion journal
checks, historical booking/review recovery and archive regressions. Client
TypeScript, targeted lint and 27 component export contract cases pass. The
ordinary-booking browser fixture explicitly refuses to simulate conversions;
conversion tests use recorded actual API packets instead.

Next is B02e3c5d2: explicit shared conversion form/session controls. B02e3c5d3
then qualifies the shared mixed-review presentation and recovery controls.
C5e still owns remaining coordinated effects and complete actual desktop/phone
form acceptance before B02e4 rollout. This batch changes no hosted database,
Cloudflare deployment, source publication, QA account or normal admission.
TREK v5.2.2 stays deferred.
