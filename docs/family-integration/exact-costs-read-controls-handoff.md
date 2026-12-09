# Exact Costs read controls — B04e local checkpoint

The exact Costs view now provides search, ownership/category/day filters, list
and category table views, an expense detail dialog, receipt preview and CSV
export. This is local qualification of the existing baseline, not a TREK upgrade
or a production release. The separate
`VITE_FAMILY_COSTS_READ_CONTROLS_QUALIFICATION=local-exact-v1` gate requires the
existing complete settlement read qualification at the isolated local source and
a web surface. It admits no financial command. Existing expense editing and
proposal review keep their independent qualification and retained command path.

## Read model and filters

The model parses the complete settlement cohort and reuses the exact expense
projection and its receipt/file metadata checks. Every source expense and payment
remains present. Unknown, duplicate, deleted, out-of-Trip or noncanonical receipt
routes refuse the model. Current and historical Person labels remain display
data; no native numeric ID is used as financial identity.

Search matches expense names, notes and receipt filenames. Paid by me uses exact
positive payer contributions. I'm owed uses a positive exact source-currency net
of recorded payers and effective shares, with unfunded planned expenses/refunds
excluded. No floating point rounding can erase a minor unit. As in TREK, a
text/category/owed filter hides transfers, while Paid by me retains transfers
with the current Person at either endpoint. Day options include payment-only
saved dates and an explicit Date not set choice. A payment's creation timestamp
is not silently substituted for an absent saved settlement date.

Filters change only the rows shown; the full Trip totals and balances remain
unchanged and the toolbar explains that distinction. Empty and no-match states
are separate. The table groups expenses by category, totals source currencies
separately using integer arithmetic and aligns differing saved minor-unit scales
before summing. Refunds are netted without changing their sign. On phones the
table scrolls inside its own region, leaving page width intact and actions
reachable. Table cells are read only; an admitted Edit action opens the existing
exact expense form rather than a numeric inline writer. View/filter choices are
currently mounted-view state, not a saved preference.

## Details, receipts and CSV

The standard expense dialog shows exact total, saved date/category/split, note,
recorded conversion and target, payers, effective shares, ticket lines and their
participants, booking linkage and receipt names. Receipt launch requires the
current private file provider and reuses the existing ReceiptPreviewModal and
lease path. No public URL or legacy cookie-fetch fallback is introduced here.
Details derive from the current head; removed receipt metadata is not retained
from a previous head. New receipt uploads remain in Files and expense editing.

CSV includes all saved expenses independently of active filters, ordered by
saved date and stable ID. Source amounts, recorded rate and converted amounts
are exact decimal strings; conversion uses the canonical integer rule and the
original recorded target. Unknown conversions have blank numeric cells and an
explicit Unavailable status. An absent current Trip currency never invents a
replacement rate or zero; an older known conversion remains recorded. Payer and
share amounts and receipt names accompany the rows. Session and account UUIDs
are not exported. UTF-8 BOM, quoting, line breaks and leading spreadsheet formula
characters are handled explicitly. The UI advises importing amount columns as
text because spreadsheet automatic numeric conversion can round long values.
This CSV is a report, not a retained-command recovery archive.

## Lifetime and qualification

Actions require the current published controller, matching user/Person/Family,
Trip and identity registry, source-owned read session, unchanged repository
context and current exact head. Private-session end synchronously retires the
action guard before React refreshes the rendered controls. This closes a timing
gap found by the new same-tick export test. Render checks use state/context;
the immediate event guard reads the lifetime ref outside render.

The receipt records the broad Costs/phone/receipt/publication regression
selection, the final focused selection, client TypeScript, targeted lint,
74 source checks and unchanged backend carryover. Runs overlap and are not
additive. All eleven captured synthetic financial cohorts pass read projection
and CSV tests. Additional cases cover wide and three-decimal values, exact owed
minor units, signed refunds, historical precision differences, conversion
availability, text quoting, stale receipt metadata, owner/layer/head/Trip/private
retirement, closed qualification and empty Trips.

The browser qualification uses the actual desktop and phone Costs entry points
with a synthetic source owner and a modeled receipt provider. Four nonempty and
two empty scenarios per profile cover filters, all-expense CSV downloads,
exact table/detail amounts, actual PNG receipt preview, table and final-detail
reachability, no extra download after retirement, and disabled empty export.
The prior default read-only renderer remains qualified separately. Screenshots
are inspected. No remote/API request or uncaught browser error is accepted.
These tests do not establish signed Storage, RLS, real-service, compiled
whole-App or financial-write acceptance.

## Remaining delivery work

B04e remains in progress. Next connect and qualify payment authoring, settle/Undo
and deletion interactions, then finish remaining inline-table/preference and
broader Costs interaction parity. Existing-expense SQL acceptance and exact
compiled whole-App flows with real services, desktop/phone cold recovery,
competing real tabs, interrupted publication and export history/capacity still
precede the paired rollout. The old numeric offline precision boundary and
8 MiB managed archive/export cap are unchanged. No unbounded or paged retained
history is qualified by this report.

SQL284, 32 pending financial migrations, IndexedDB18, archive19 and queue2 remain
unchanged. No source was published, migration applied, hosted setting changed,
or Cloudflare/Supabase deployment performed. Production state was not newly
inspected. TREK v5.2.2 remains deferred. No user action is needed for the next
local work.
