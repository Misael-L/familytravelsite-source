# Shared hotel booking forms and recovery

B02e3c4c2 uses the schema225 candidate's observed v5 hotel booking operation. Desktop and phone share one hotel draft and field component. Normal startup and deployment admission remain unchanged.

The reservation's dates, notes and independent address are separate from the linked stay's dates, guidance and notes and the shared Trip lodging's overrides. Blank reservation dates remain undated. A venue can be retained by omission, explicitly set or explicitly cleared. Unclassified legacy venues and timestamps are preserved; forms do not rewrite raw metadata.

The hotel form can keep/unlink/link/create/update a stay, select numbered Trip days or explicit calendar dates, retain full check-in and check-out seconds, an overnight check-in window and its IANA time zone, and keep or ensure an arrival, or release an owned arrival where applicable. A trashed stay exposes only its retained identity; restoration is required before changing the relationship. New manual lodging coordinates remain unknown unless both exact decimal strings are supplied. Editing a shared lodging requires acknowledgement of its observed affected stay, visit and booking references, including retained counts. Catalog override resets remain explicit.

Direct and Propose are explicit publication choices. Applicable booking, schedule and place permissions must all permit the selected choice. There is no permission-error fallback. One operation owns the hotel header, venue, travelers, stay, arrival and shared-place companion; no independent child save can publish part of the form.

The shared review display shows the independent venue, complete stay guidance and dates, arrival policy, saved-place changes and acknowledged reference counts. It accepts mixed historical and current proposals. Author originals remain exact; rejected or cancelled work is never reconstructed as another version.

Journal schemas7/9/11 and review8/10/12 retain their historical grammars. Historical hotel v4 work uses13/14; the current hotel v5 operation and review use15/16. Original bytes, hashes, decisions and source/actor/session bindings are retained before dispatch. Lost replies and failed refreshes recover the same operation. A successor sign-in can inspect or cancel prior work but cannot submit it. Unknown work, changed sources, private database leases, offline sessions, released forms and draft layers remain fenced.

Hotel/ordinary edit conversion is deliberately unavailable in this candidate; the original type's domain stays fixed. B02e3c5a now qualifies the explicit conversion choice and non-writing reference resolver; see [conversion architecture](booking-type-conversion-contract.md). The atomic writer, retained provenance, coherent reads and conversion UI remain B02e3c5, alongside remaining booking fields. File, cost and import effects still require their own qualified workflows and refuse the whole hotel save. This batch does not broaden production write admission.

Qualification includes actual packets captured from a disposable local SQL/Auth/TOTP/PostgREST fixture, strict parser/draft/review tests, DOM-rendered desktop and phone saves through the observed operation, retained reply/refresh recovery and existing ordinary/timing/planner regressions. Transport simulations are distinguished from real API capture; full browser-to-API acceptance remains B02e3c4d. No hosted mutation or production QA is performed here.

B02e3c4d browser acceptance uses the existing accessible shared field wrapper, so dropdown option text cannot become part of its label. Ensure-arrival reuses an existing same-lodging/day stop and creates one only when needed; a released stop keeps its independent ownership.
