# Costs category ledger and translated summaries — B04e local checkpoint

The exact Costs table now supports category collapse/expand, stable dated ledger
order, category counts/subtotals and a filtered totals footer. Summary, entry
labels and the default read-only expense/payment view now use the shared
translation provider. New copy is provided in English, Spanish and Arabic;
other new-key locales use the existing English fallback. B04e remains in
progress, the paired rollout is pending and TREK v5.2.2 stays deferred.

## TREK behavior adapted to the exact financial model

The retained TREK-derived `CostsTable.tsx` groups by fixed category, keeps dated
rows oldest first with undated rows last, lets each category collapse and shows
category/grand totals. Family previously had a flat category table without
those controls or the footer. The new `FamilyExactCostsTable.tsx` separates that
presentation from the owned Explorer. It uses existing category metadata,
icons, translated counts and button `aria-expanded`. Enter/Space work through
ordinary buttons. Collapse is mount-local and never enters display preference
Storage, the financial journal or the archive.

Every category interaction still passes through the Explorer's existing
published-head, Trip, source/controller, user/Person/Family and private-lifetime
check. A retired original cannot use a stale control. Read admission does not
grant expense/payment/proposal authority, and the separate write qualifications
are unchanged. Details/Edit/Remove keep the existing exact forms and recovery
paths. No inline save, legacy numeric writer or new command shape is added.

`exactCostsTableGroups` sorts by saved civil day, then durable expense UUID.
It never mutates source order, allocates another identity or uses locale/date
formatting to sort. Canonical categories retain their fixed order, including
Other. Each category and the footer sum exact integer minor units separately
for each original currency, preserving historical precision and refund signs.
A zero-net refund group remains visible with its two original entries. No total
adds EUR to USD or replaces an unavailable saved FX fact with a live rate.

The helper text identifies these as original amounts and states that table
totals follow filters. Full Trip totals and balances still use the complete
published financial cohort. Collapsing a category leaves its subtotal and the
footer intact; filtering changes only the displayed table totals. CSV continues
to include every saved expense even if a filter or collapsed group hides it.

TREK's inline Persons/Days are planning counts, while exact financial shares are
real allocations. The existing exact contract does not persist planning-count
metadata. That model, derived per-person/day metrics and inline authoring remain
subsequent work; counts have not been inferred from People or Trip duration.

## Summary and default read localization

Summary title, read-only state, currency context, planned/funded/payment labels,
balance availability, historical-name explanation, suggested transfer labels
and entry actions now use shared catalogue keys. The default read-only lists
also translate saved-rate provenance, empty states and dates. Existing saved
names, notes, money, rates and currency codes retain their original bytes.
Money/rates keep LTR isolation; suggested transfers isolate their endpoints so
RTL layout preserves the saved direction. Civil labels use the existing UTC
Gregorian formatter and leave canonical dates unchanged.

The ordinary default browser fixture now includes TranslationProvider, matching
the real app. The explicit unavailable-balance message remains visible in
Spanish/Arabic when conversion facts or the Trip currency are missing. No zero
balance or write admission is invented. French tests verify reuse of existing
French labels alongside English fallback for the new summary copy. Financial
authoring, governance and recovery surfaces still need localization; this does
not complete all languages or forms.

## Verification and limits

The final source passes 2,650 client tests in 100 files. The focused selection
passes 93 tests in three files; these runs overlap and are not additive. It
covers ledger order, source-order preservation, category order, mixed-currency
filtered subtotals, zero-net refunds, actual category collapse/restore, unchanged
full balances/CSV, localized known/unavailable summaries, RTL money and fallback.
Nineteen shared i18n structure/count/untranslated-copy tests, shared runtime and
declaration build, client TypeScript, targeted client/shared lint with zero
errors, 74 source-preservation checks and unchanged backend carryover pass.

Eighteen new actual-renderer cases cover desktop/phone and English/Spanish/Arabic:
six category-ledger flows and twelve missing-FX/currency summaries. Keyboard
collapse/expand, source-currency footer totals, filtering with a collapsed group,
all-expense CSV, detail reachability, width containment and private retirement
pass. The fourteen existing display-preference/localized-detail, twelve exact
read-control and ten default read-only renderer cases also pass. Screenshots
are inspected. Owners/cohorts are synthetic and receipt access is modeled;
uncaught errors and API/remote requests are refused. No renderer qualifies real
services, durable business writes, the exact compiled whole App or normal/native
financial admission. This checkpoint adds no fresh SQL qualification.

## Next delivery work

Define the normalized planning-count model and remaining inline/table authoring,
then finish broader Costs parity and authoring/governance/recovery localization.
Existing-edit/new-control SQL, exact compiled whole-App and real-service
qualification, desktop/phone cold recovery, competing real tabs, interrupted
publication and export history/capacity still precede the paired rollout. The
older numeric offline precision boundary and managed 8 MiB archive/export cap
remain.

SQL284, 32 pending financial migrations, IndexedDB18, archive19 and queue2 are
unchanged. Backend/schema, financial queue/archive grammars, write admissions,
publication policy and hosted settings are unchanged. No source publication,
Supabase mutation or Cloudflare deployment occurred; production was not newly
inspected. No user action is needed for subsequent local work.
