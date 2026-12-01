# Complete published planner read — B02d2a

The older paired lodging/booking projection cannot represent numbered-day stays
and current normalized transport documents together. The new
`get_family_complete_planner_view_v1(uuid)` composes the existing published
planner, complete V3 transport/provenance and lodging-management contracts under
the existing per-Trip command lock. It also returns every active or retained
hotel/stay backlink. All components must report the same Trip revision. Counts
and a 16 MiB aggregate bound fail explicitly rather than truncate the graph.

This is a new versioned read API. Existing tables, mutation contracts, public
read grammars and immutable migration files are preserved. The definer function
uses the existing live private-session and Trip-access checks, a fixed empty
search path and an explicit authenticated-only execute grant. It introduces no
table grants or write admission. The lock is deliberately exclusive, matching
existing command serialization; this favors a coherent aggregate over maximum
parallel read throughput. Subsequent performance work can introduce a separate
snapshot strategy only with equivalent race and lifecycle tests.

The client validates actor/Family/Trip/session scope, revisions, calendar days,
location observations, independent hotel facts, arrival ownership and backlinks
before publishing a projection. The V3 reader adds two provenance markers to
every booking record. A hotel has null/false markers; comparing its underlying
row to the lodging observation excludes only these two verified decorations.
All other booking fields and dates must match exactly. The transport packet and
its complete provenance remain intact.

An anchored stay produces an ordinary native accommodation plus its full typed
`family_lodging` observation. This retains seconds, overnight check-in offset,
time zone, calendar basis, independently dated hotel and owned-arrival details.
Civil stays outside the Trip calendar remain in `familyLodgings` and explicit
`unplacedStayIds`. No zero, fabricated or unrelated day identity is substituted.
New packet data never enters the older V4 complete-trip cache.

Ordinary `installFamilyPlanner` admits this candidate only in a separately
marked owned loopback build. Hosted/default/release-profile builds cannot
activate it. The complete bundle, paired reads and shared lodging workspace
use the compatible combined reader. Early and final guards reject account,
source, layer, private-session, cancellation, disposal or offline changes.

Qualification uses real local Auth/TOTP/PostgREST and Chrome at desktop and
phone widths, plus SQL permission/session and concurrent-writer checks. A
deterministic synthetic packet captured from the real SQL producer exercises
client consistency refusal and lossless projection. The driver rehearses
migration rollback and verifies original transport text and independent file
and expense links after browser operations. Reproduction and limits are in
`client/tests/browser/complete-planner/README.md`.

This substep does not establish full normal `src/main`/App startup, native
lodging card/edit routing, complete offline caching, older-client/service-worker
compatibility, official mobile or hosted acceptance. B02d2 remains open until
the full App and native lodging surfaces are qualified. B02d3/B02d4 then cover
the remaining lifecycle, recovery, rollback, staging and deployment gates.
