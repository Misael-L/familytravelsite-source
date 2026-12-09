# Costs display preferences and read localization — B04e local checkpoint

The exact Costs candidate now remembers List/Table for the verified source
owner, and the read toolbar, expense list/table, payment rows and expense detail
use the existing translation provider. English, Spanish and Arabic include the
new exact-read copy; other languages retain their existing shared labels and
use English fallback for new keys. This is a bounded read-surface checkpoint.
The summary, authoring, governance and recovery surfaces still need localization.
B04e, paired rollout and TREK v5.2.2 remain incomplete/deferred as recorded.

## TREK behavior and domain boundary

The retained TREK-derived `CostsPanel.tsx` remembers its view using the global
`trek:costs-view` key. Family previously reset to List on mount. The new
`costsViewPreference.ts` stores only `list` or `table`, under a namespace that
includes the canonical verified source-owned database name. That hash represents
source, user, Family, Person and native user. A new captured read session for the
same owner reuses the preference across Trips; other owners do not inherit it.
The global legacy key is neither adopted nor overwritten/deleted. Search text,
filters, dates, Trip IDs, amounts, names and receipt metadata are not persisted
by this preference. Its state never enters the financial journal or archives.

Read/write guards run before and after Storage access. Storage access errors
fall back to an in-memory view; original-session retirement still propagates.
Unattributed databases never receive this preference. The mounted Explorer also
checks its published head, Trip, controller, source, user/Person/Family and
private-session lifetime before applying filters or changing view. Same-tick
private retirement prevents a stale click from changing the preference. The
selected view now has a visible pressed style as well as `aria-pressed`.

TREK's legacy `CostsTable.tsx` inline Persons/Days are planning counts. Family's
financial shares are real allocations to People. The exact expense contract has
no equivalent saved planning-count fields; the two concepts have not been
conflated. Inline editing, planning-count modeling and remaining table parity
are subsequent work. Existing independently admitted exact edit/remove/payment
and proposal controls remain intact; this checkpoint grants no write admission.

## Locale and exact values

The read surfaces use the established shared catalogues and plural selection.
A saved civil day is formatted using the selected locale, Gregorian calendar
and UTC. Canonical ISO filter/CSV values remain unchanged and null dates remain
undated. Invalid input is never normalized to another date. Thai presentation
keeps the Gregorian year; a Honolulu browser still presents the saved January 1.

Amounts/rates remain exact decimal text from the saved financial cohort, with
no Number/Intl numeric conversion and no live FX lookup. Bidi isolation keeps
amounts and currency codes readable in Arabic. Screenshot review caught a
converted-total currency code wrapping across lines on phones; the final detail
keeps the conversion amount isolated and the code unbroken. Summary/balance,
suggested-transfer and default-read amount/rate text also use explicit LTR
isolation so a minus sign stays with its saved amount in an RTL document. Table scrolling
keeps the last action reachable within a phone viewport.

## Verification and limits

The final source passes the 2,638-test client regression selection (100 files),
19 shared i18n structure/count/untranslated-copy tests, client TypeScript, targeted
client/shared lint with zero errors, 74 source-preservation checks and unchanged
backend carryover. The final focused selection passes 73 tests in four files;
these runs overlap and are not additive. Ten lint warnings remain in inherited large functions and existing test
assertions/types. Shared
runtime/declaration bundles rebuild successfully; both browser scripts pass
Node syntax checks.

Fourteen new real-renderer desktop/phone cases cover English, Spanish and
Arabic, wide and three-decimal amounts, owner-scoped display-only persistence,
legacy-key independence, reload without retained search, quota failure, current
civil dates, RTL isolation, unbroken converted currency and same-tick private
retirement. The existing twelve exact read-control and ten default read-only
renderer cases also pass. Screenshots are inspected. All owners and financial
cohorts are synthetic, receipt access is modeled, and API/remote requests and
uncaught errors are refused. These tests do not qualify the compiled whole App,
real Auth/RPC/RLS/Storage, normal/native financial writes or durable business
writes. No fresh SQL acceptance or production inspection is implied.

## Next delivery work

Finish the remaining inline/table planning-count integration and broader Costs
parity, and localize summary/authoring/governance/recovery controls. Then qualify
existing-edit/new-control SQL, the exact compiled whole App with real services,
desktop/phone cold recovery, competing real tabs, interrupted publication and
export history/capacity before paired rollout. The older numeric offline
precision boundary and the managed 8 MiB archive/export cap remain.

SQL284, 32 pending financial migrations, IndexedDB18, archive19 and queue2 are
unchanged. Backend/schema, financial queue/archive grammars and admission flags
are unchanged. No source publication, hosted setting change, migration or
Cloudflare deployment occurred. No user action is needed for subsequent local
work.
