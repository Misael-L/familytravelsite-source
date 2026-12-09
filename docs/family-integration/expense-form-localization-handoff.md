# New/Edit expense forms and local recovery messages — B04e

The shared expense save hook previously reported a recorded expense when refreshing the view failed after a proposal was saved. Three regressions reproduce that issue in plain New expense, FX New expense and Edit expense forms. The handler now distinguishes the confirmed proposal from the confirmed expense. The frozen original request, held state, single attempt, private-session retirement and publication-pause behavior are preserved.

New/Edit expense forms and their shared fields now use 49 new messages across all 23 Family locales. All 7,157 earlier translation values are unchanged. The pass covers core fields, category labels, payer/share controls, receipt items, file selection, foreign-currency previews, save/proposal choices, opening guidance and local saved/held/failure messages. Person and item-number templates are complete and checked in every locale. The existing category catalog and exact-money helpers are reused.

Message keys are retained in state, so language changes during an in-flight or held save relabel the result without opening another workspace or sending another request. Opaque catalog/save diagnostics are replaced with localized guidance. A small typed frontend error preserves specific local opening reasons: a missing Trip currency, unsupported imported prefill, denied changes and a changed expense. Admission and server checks remain authoritative; no capability or permission was broadened.

Exact amounts, rates and converted previews use explicit left-to-right isolation. Decimal input values, allocations, currency codes and receipt bytes remain unchanged. Save-as, Category, Currency and Split selectors now have explicit accessible names. Long receipt names wrap without pushing controls sideways. Uploaded files and new files retain their existing mutually exclusive selection rules.

## Verification

- 1,165 client regressions across 45 files pass. These include original-work archives/recovery, Costs/planning/payment/proposal selections, strict expense input sessions and the selected form’s receipt-completion adapter checks. The two rendered receipt-completion cases now explicitly activate Family mode, matching the app. The overlapping final focused run passes 66 tests across four files; its repeated tests are not added to the total.
- 48 real-Chrome desktop/phone cases pass for plain/FX New expense and Edit expense, direct/proposed results, refresh failure, held/lost responses, publication pause, private end, exact custom/ticket allocations, receipt bytes, and Spanish/Arabic layouts.
- Six supplementary scrolled visual cases revisit the same UI paths to inspect converted amounts and long receipt names. Every visible/nested fieldset is checked for horizontal overflow, and screenshots were reviewed. They overlap the functional matrix and are not reported as additional distinct business flows.
- Client TypeScript with an 8-GiB heap, the Family shared build, 74 source-preservation checks, backend carryover verification, formatting and targeted lint pass. Lint reports zero errors and 45 advisory warnings, mainly existing complexity/assertions/SDK fixture typing and the renderer’s intentional pause hook.

The browser uses real rendering/source-owned IndexedDB and strict input parsers with synthetic SQL-derived data and modeled workspaces/results. It does not qualify actual Auth/RPC, durable business writes, the exact compiled whole App, real competing tabs or hosted services. Local Supabase services were not started. Browser contexts and both owned loopback servers closed after verification.

## Delivery status

This completes the local New/Edit expense form pass, not B04e. Expense-removal forms and the remaining retained-work recovery messages are next. The exact compiled whole-App desktop/phone, real-service/tab, cold/interrupted recovery and history/capacity acceptance under the existing 8-MiB managed artifact cap still precede paired rollout.

All 293 migrations, backend/carryover source, physical IndexedDB18, queue2, archive22, financial transport/journal/publication code, source-publication policy and normal/native admission remain unchanged. The recorded hosted baseline remains schema252 with 41 financial migrations pending; it was not newly queried. No hosted Supabase setting, Cloudflare version or published source changed. TREK v5.2.2 remains deferred.
