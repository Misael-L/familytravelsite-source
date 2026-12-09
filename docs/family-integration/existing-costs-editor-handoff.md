# Existing Costs editing — B04e local checkpoint

The checked exact Costs view now connects Add expense, existing expense Edit and
proposal review to the owned expense workspace. Desktop and phone direct editor
surfaces use the same existing-expense form. The admission is local and web only:
`VITE_FAMILY_COSTS_EXPENSE_EDIT_QUALIFICATION=local-exact-v1` additionally requires
the existing complete-settlement, expense-command and FX recovery qualifications
against the isolated local source. This flag supplies no SQL permission or hosted
release authority. Without it, the exact Costs view stays read only.

## Recorded values and ownership

An edit captures one canonical v3 expense baseline, including its scope, saved
state, frozen FX fact and receipts. Exact decimal-string inputs preserve wide
amounts, three-decimal currencies, payer contributions, split mode, ticket lines
and Person IDs. A fresh observed context must match that baseline before command
preparation. A changed record, FX fact, receipt set or source scope refuses the
mounted draft rather than silently rebasing it.

The default keeps the recorded conversion, including its original target even
when the current Trip target differs. Recording a new conversion is an explicit
choice with catalog source precision, current target, supplied rate and optional
UTC effective time. The preview uses canonical integer conversion. The existing
command and SQL remain responsible for allocation versions; no new financial
persistence model was introduced. Historical catalog changes can still require
conversion/reconciliation work; this checkpoint does not qualify every legacy
currency scenario.

Opening reads actual direct/propose authority and command admission. The form
shows only those observed choices; the retained workspace rechecks admission at
save time. A checked current roster is now carried separately from historical
financial participants, so current travelers with no financial rows are available
for authoring while historical liabilities remain intact. Unknown native IDs or
duplicate roster Persons are refused. Names are presentation data.

Existing receipt links can be selected or removed. New receipt bytes are added
through Files and then linked; this edit surface does not offer an unsupported
upload control. The existing new-expense upload path is unchanged.

## First dispatch and complete publication

The mounted edit owns one operation UUID and one immutable attempt. Repeating the
same attempt returns its original promise; changed values cannot replace held
work. Failure or uncertainty keeps the attempt held for existing Trip recovery.
The source/account/Trip/private-session lifetime and the original retained
command protocol are reused. No RPC, queue grammar or database table was added.

Expense-command and review completions in complete-settlement mode validate the
full exact financial graph. v1/v2/v3 expense observations are checked as matching
subsets, without routing displayed money through the older numeric projection.
The existing complete settlement head is checked for scope, Trip, collection,
expense, FX and payment progress before publication and original retirement.
Existing payments cannot disappear at the same payment collection revision when
an expense completes. Older numeric modes retain their earlier validation path.

## Qualification and remaining work

The evidence receipt records the 1,063-test regression selection (53 files),
client TypeScript, targeted lint with zero errors, 74 source checks and unchanged
backend carryover. The regression includes form, allocation, FX, review,
retained-command recovery, complete publication, legacy Costs and phone cases.
The existing-expense session tests use a modeled workspace; the cohort tests use
the real client join, SDK and command journal with captured synthetic data and
modeled ancillary reads/payment companion data. These are separate qualifications
and do not establish a new existing-edit SQL or whole-App acceptance run.

The isolated actual-form renderer passes six scenarios on desktop and phone:
normal save, wide amount, three-decimal currency, explicit FX replacement,
proposal-only permission and unknown outcome. Exact input digits, one modeled
dispatch, frozen uncertainty, viewport fit, Save and final-field reachability are
checked. The earlier exact read-only renderer still passes ten cases. Screenshots
were inspected after entry animations settled. No remote/API request or uncaught
browser error occurred. Test runs overlap and must not be added together.

B04e remains in progress. Next restore exact filters/table/CSV/receipt/detail
parity, payment authoring/settle/Undo and remaining deletion controls. Then qualify
the exact compiled whole App with real services, desktop/phone cold recovery,
competing real tabs, interrupted publication and export history/capacity before
paired rollout. The existing numeric offline precision boundary remains; managed
export is still capped at 8 MiB rather than an unbounded/paged history.

SQL284, 32 pending financial migrations, IndexedDB18, archive19 and queue2 are
unchanged. No source was published, no migration was applied, no production state
was newly inspected, and no Cloudflare/Supabase service or setting changed.
TREK v5.2.2 remains deferred. No user action is needed for the next local work.
