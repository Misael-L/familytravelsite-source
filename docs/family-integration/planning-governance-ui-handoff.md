# Planning proposal and review controls — B04e

The website now attaches planning proposal/review controls to Costs list and table rows under the independent local governance qualification. The panel uses the existing journal22 recovery workspace; Direct count changes keep their separate controls and admission. Only one planning panel can be open, and an open panel blocks separate financial mutation entry points.

Opening the panel reads local saved requests without Auth, context, list, save or outcome requests. Loading a proposal form, pending list or proposal detail is explicit. The form accepts positive whole Persons/Days or blank unknown values and binds submission to the loaded full business observation. A changed financial row cannot be mixed into its owning Costs cohort.

An independent reviewer can approve or reject a proposal with a note. The author can withdraw their submitted proposal using a new explicit command, but cannot review it. A known changed/deleted subject disables approval while preserving rejection and author withdrawal. Current SQL authority and exact-observation checks remain authoritative, including changes that happen after the UI read. The complete pending list is scoped by the backend, then filtered to the panel's expense.

Saved requests remain visible across closing, cold reopening and sign-in changes. The panel exposes explicit inspect/retry/stop, offline withdrawal of an unsent request and current-status refresh. Unknown outcomes are neutral; an unconfirmed stop keeps sending and new requests blocked. Stopping a submission that was already stored returns its proposed result rather than withdrawing the proposal. A superseded review displays the current independently resolved proposal without borrowing the winning acknowledgement. A failed current confirmation offers refresh rather than another decision.

The panel publishes current proposal detail only after the workspace's scoped detail/list confirmation. It does not optimistically write money, counts or a global financial store. Source, account, Family, Person, Trip mapping, repository lifetime, private-session end and the exact Costs cohort remain fences. Closing or retiring the panel prevents late publication and retains saved originals. Drafts are frozen once an intent starts; a failed preparation can be explicitly refreshed after checking the local journal. Other pending original work blocks a new request.

All 34 new messages are present in all 23 Family locales. Every earlier translation value is preserved. The browser checks include Spanish and Arabic, right-to-left layout, viewport bounds and keyboard submission.

## Verification

- 782 client tests across 26 files, including 29 new panel cases, five new Costs attachment/guard cases and locale coverage.
- 34 isolated real-Chrome desktop/phone scenarios with actual IndexedDB and Web Locks, controlled loopback HTTP and synthetic cached Auth. Covered submission, approval, rejection, author withdrawal, a superseded review, lost replies and cold reload, exact retry, stopped/unknown requests, failed refresh, stale/invalid input, closing during I/O, offline withdrawal, keyboard use and Spanish/Arabic layouts. Screenshots were inspected; there is no horizontal overflow at the tested viewports.
- One website-panel flow against actual isolated local GoTrue/PostgREST with three synthetic accounts and nine database postchecks. It verifies interrupted submissions, approval and withdrawal, a prepared competing reviewer, rejection, cancellation recovery, successor sign-in and offline unsent withdrawal. Exactly one planning count change is published; money above JavaScript's safe integer remains exact. These service tests use fake IndexedDB and synthetic Web Locks, with actual Auth/RPC/RLS Trip-header reads.
- Client TypeScript with the existing 8-GiB heap setting; Family shared package build; 74 source-preservation checks; unchanged backend carryover verification; formatting; targeted lint with zero errors and 41 advisory warnings (complexity/length, fixture/assertion typing, deliberate lifetime reset and promise-presence checks).

No backend regression suite was repeated: backend source, transport, journal22, archive, queue and all 293 SQL migration bytes are unchanged from the preceding qualified checkpoint. Its 2,068 backend cases remain recorded there. The local-service database assertions and actual panel flow were run for this checkpoint. All nonce-owned services, RAM and credentials were removed, and the owned loopback browser server was stopped after verification.

## Delivery status

This completes the local website attachment of planning proposal/review recovery controls. It does not complete B04e, qualify a compiled whole-App release, establish real competing-tab acceptance, enable normal/native financial controls or qualify unbounded/paged history. Continue with remaining Costs entry-point parity, exact whole-App desktop/phone and real-service/tab recovery acceptance, export history/capacity boundaries and the paired rollout.

Local target schema293, physical IndexedDB18, queue2 and preservation archive22 remain unchanged. The recorded hosted baseline is schema252 with 41 financial migrations pending; hosted status was not inspected here. Cloudflare, hosted Supabase, source publication and release activation are unchanged. TREK v5.2.2 remains deferred.
