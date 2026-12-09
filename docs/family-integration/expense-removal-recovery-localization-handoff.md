# Expense removal and unsubmitted receipt-draft recovery — B04e

The removal preview used direct-removal consequences even when submitting a proposal. A refresh failure also described a saved proposal as a confirmed removal. The preview now says approval is required before removing the expense/receipt links or changing balances; the saved-proposal result stays distinct from confirmed removal. Three predecessor regressions reproduce the preview, refresh-result and opaque failed-review problems.

The expense-removal opening/form and unsubmitted receipt-draft child now use 45 new messages across all 23 Family locales. All 8,284 earlier budget translation values are preserved. Plural receipt counts and interpolation parameters are complete. Held-result and checked-draft messages relabel after a language change without another workspace opening or financial dispatch. Opaque review/opening diagnostics become product guidance; typed local changed/denied reasons stay actionable.

Saved amounts, currency codes and FX rates stay exact and use left-to-right isolation inside Arabic. The existing civil-day helper formats calendar dates without changing saved dates. Long draft names wrap inside the viewport. The permission checks, deletion session, immutable originals, review/confirmation separation, local receipt preservation, offline/read-only gates and separate cancel confirmation remain unchanged. Continuing uploads and preparing an expense remain separate from submitting that expense.

## Verification

- 1,417 client tests across 52 files pass, covering original-work archives/recovery, expense/receipt preparation, deletion sessions, Costs/planning/payment/proposal selections and the affected forms. Overlapping focused runs are not added to this total.
- 44 isolated real-Chrome cases pass across desktop/phone: 24 Costs removal cases and 20 parent-owned receipt-draft recovery cases. These cover direct/proposal/unknown/private-end results, wide and three-decimal saved amounts, Spanish/Arabic, local check, offline/read-only gates, Keep draft, separate cancellation, upload continuation and preparation without submission.
- The browser uses actual rendering, source-owned IndexedDB, domain parsers, Costs entries and the recovery container with synthetic data and modeled workspace/status/draft ports. It does not qualify actual Auth/RPC, durable business writes, the exact compiled whole App, real competing tabs or hosted services. No local Supabase services were started. Representative screenshots were inspected and viewport bounds checked. The owned browser contexts and loopback server closed.
- Client TypeScript with an 8-GiB heap, the Family shared build, 74 source-preservation checks, backend carryover verification and formatting pass. Targeted lint has zero errors and 13 advisories, including one notice that its browser script is outside the configured lint scope; that script was executed in the Chrome verification. Three existing mixed domain/UI tests explicitly activate Family translations in their rendered cases, matching the app.

## Remaining work

This finishes the local removal and receipt-draft child pass, not the broader retained-work recovery container or B04e. Generic retained-work/creation/cancellation controls and financial descriptor messages still need localization. Exact compiled whole-App desktop/phone, real-service/tab, cold/interrupted recovery and history/capacity acceptance under the existing 8-MiB managed artifact cap still precede paired rollout.

All 293 migrations, backend/carryover source, physical IndexedDB18, queue2, archive22, financial transport/journal/publication code, source-publication policy and normal/native admission remain unchanged. The recorded hosted baseline remains schema252 with 41 financial migrations pending; it was not queried this pass. No hosted Supabase setting, Cloudflare version or published source changed. TREK v5.2.2 remains deferred.
