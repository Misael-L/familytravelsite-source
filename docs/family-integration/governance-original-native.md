# Governance originals and native recovery — B02g4c2

This is a locally qualified native governance and cold-recovery candidate. Implementation: `0f42a8223590fbadf45ff1387ea0afe3175d26f0`. Production, hosted Supabase schema240, health/import gates and normal App startup are unchanged. No new migration or API grant is introduced. The unchanged B02g4c1 database protocol remains closed. TREK v5.2.2 is deferred.

## Retained protocol and native integration

Governance v2 originals use their own queue stamp23 and v11 preservation namespace. The queued row retains the exact source, command, original actor/sign-in, complete observed group, explicit submission/review decision and row metadata. The v11 archive merges other protocols losslessly; the frozen v10 parser holds it opaque, as do generic queue interpreters. Historical v1 commands are preserved without conversion or automatic replay. IndexedDB schema15 and the generic mutation format remain unchanged.

The explicit candidate native port returns the complete observed v2 context alongside the existing governance view. The actual proposal confirmation carries that context through the existing hook and chrome. Fresh commands require matching source, actor, Family, Person, Trip, layer, sign-in and observed confirmation. A changed intent cannot replace an uncertain command. Complete typed location/visit proposals are supported; opaque historical content remains readable and unadmitted.

The new handler refuses by default before Auth/SQL. The native port also requires the server admission declaration by default; local fixtures explicitly opt out. Normal application startup does not select this candidate. No permission or release admission is inferred from a local qualification toggle.

## Outcome, cancellation and complete refresh

The original is persisted before dispatch. Explicit recovery checks the server outcome first and sends only an unknown original under its original sign-in. A new sign-in can check or cancel the actor's original after current read authority is checked, but cannot submit old unknown work. Source/actor/Family/Person/layer/private-session checks stay pinned across every asynchronous step. Separate recovery engines serialize under the existing queue Web Lock.

A cancellation intention is journaled before its network request. A lost cancellation reply or an archive-only reload resumes that same cancellation. Unknown or inconsistent outcomes leave the original intact. Terminal proof and queue deletion commit together, preserving the exact original for export. The UI explains that cancelling an unreceived attempt preserves the saved draft or pending proposal; it does not reverse a completed Family decision.

The normal planner recovery dispatcher exposes the existing native Check/Retry/cancellation controls while a pending original holds full Trip entry. Cancellation requires a second confirmation and dismissal is local. A terminal result leads to a fresh guarded complete Trip load; the acknowledgement is not used as a planner snapshot. If refresh fails, its original and terminal proof remain durable, and a later load can complete without another submission. A private draft original can be inspected after a reload onto the published layer without rewriting that original's layer.

## Qualification

The regression selection passed **1,770 client tests in 59 files**, with no skips. The final focused selection passed **128 tests**, including 22 recovery cases, six actual cohort/native cases and the existing 100-case planner suite. The native confirmation test uses the actual governance hook/chrome and candidate port; the cold lost-reply test uses the real installed planner dispatcher, reader and publisher. Archive tests include frozen-v10 refusal, lossless companion preservation and opaque legacy rows. TypeScript passed with an 8 GiB heap; targeted ESLint passed with zero warnings.

All **eight owned-local SQL/Auth/TOTP/PostgREST website tests** passed against unchanged closed241/242/243 SQL. They exercise submission, individual/bulk review, rejection, committed lost replies, interrupted cancellation and fresh-sign-in inspection/cancellation restrictions through the real website handler/queue/archive. The final runner freezes all website/qualification inputs before and after the test. API grants were reclosed, credentials removed and only nonce-owned RAM services removed; the retained source database was untouched. No new schema/advisor claim is made: B02g4c1's exact SQL and advisor qualification remains the baseline.

The compiled Chrome fixture passed **16 desktop/phone checks**, including true page reload, source-owned IndexedDB, lost-reply recovery, old-sign-in retry refusal, harmless cancellation dismissal, explicit cancellation and archive-only interrupted cancellation. There were no external requests, console errors or uncaught exceptions. Both final cancellation screenshots were inspected. The proof binds unchanged application/fixture inputs and exact built artifact files. RPC/Auth and the guarded completion callback are synthetic test composition; full cohort publication is separately covered above. These are not normal App, physical-phone, official-app or hosted acceptance checks.

All **66 source contracts** passed. Independent export verification and the preservation receipt additionally check every retained Git blob/mode, all 1,030 previous private rows, one new private local qualification runner, unchanged closed/production migration bytes and the unchanged frozen production artifact. All 23 reviewed client/compatibility/browser files remain retained. Source/evidence is appended to the approved recovery drive without replacing earlier generations or `COMPLETE.json`.

Evidence: `docs/family-integration/evidence/trek-521/b02g4c2-governance-native-recovery.json`. Local qualification: `/private/tmp/family-b02g4c2-governance-20261204`. Only `live-d` and `browser-d` are the final source-bound checks; preparatory failures are diagnostic. No production website release was built or published.

## Next

B02g4c3 qualifies remaining configured automation and capability contexts. Family AI/providers and automated transit writers remain unconfigured and unavailable. B02g4c remains in progress until that qualification is complete. B02g5 and required B02h/B03/B04 companions still precede new native/import admission and any production rollout. Do not reuse consumed schema240 rollout journals to admit a later candidate.

No outside-chat user action is needed for the next local unit.
