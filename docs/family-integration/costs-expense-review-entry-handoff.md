# Costs expense-review entry coordination — B04e

The entry review found a real UI coordination gap: `FamilyFxExpenseReview` owned its own open state, so its Expense proposals button remained usable while a Direct planning editor, planning proposal panel or expense form was open. Conversely, opening Expense proposals did not block the other Costs mutation entries. Five regression cases reproduced that behavior before the fix.

`FamilyCostsView` now owns the expense-review dialog's open state alongside its other financial entry state. The dialog exposes a typed controlled-entry contract while retaining its independent entry for existing callers. Both the button and its handler honor the parent's blocked state. An open expense-review dialog blocks other financial/planning entries until closed, and another active financial/planning entry blocks the review entry. Its own loading/decision state still controls closing; the parent’s busy state does not retire an already open dialog during its own publication pause. Closing an uncertain decision leaves its original request in the existing recovery path.

The entire expense-review dialog and recorded details now use localized messages, including approval/rejection results, held requests, failures, private-view retirement, proposal choices, removal consequences, allocations and former-traveler labels. All 38 new keys, including singular receipt text and count placeholders, exist in all 23 Family locales. Every prior translation value is unchanged. Backend diagnostics are replaced with a localized failure message while the existing retained request and recovery behavior remain intact. A language change during an in-flight decision relabels the result without another request.

The recorded current amount is now labelled **Saved amount when loaded**. It is a captured review observation, not a fresh post-decision read. Amounts, payer/share/item values, conversion rates and effective timestamps use explicit left-to-right isolation; exact decimal strings and existing minor-unit calculations are preserved. Category, split and civil-date presentation use the established localized helpers. Command payloads, permissions, observed business snapshots and financial publication logic are unchanged.

## Verification

- The five coordination regressions fail on the predecessor and pass after the fix.
- 813 client tests across 28 files pass. They include the existing review permission/admission/UTF-8, duplicate-click, lost-reply, private-end, late-workspace and own-publication-pause checks, plus the new entry coordination, Spanish/Arabic rendering, live locale switch and diagnostic-hiding checks.
- 22 isolated real-Chrome desktop/phone scenarios pass. They cover the actual desktop/phone Costs entry coordination, save/delete approval and rejection, held replies, the dialog's own publication pause and Spanish/Arabic layouts. Actual domain parsers validate the synthetic SQL-derived review outputs. Screenshots were inspected, exact amount isolation is checked and the tested dialogs have no horizontal overflow.
- Client TypeScript, the Family shared package build, 74 source-preservation checks, unchanged backend carryover, formatting and targeted lint pass. Lint records zero errors and 25 advisory warnings, primarily fixture/assertion typing, component complexity and the isolated renderer's deliberate pause hook.

The browser uses real rendering/source-owned IndexedDB and modeled host ports. It does not qualify Auth/RPC, durable command hosting, a compiled whole App, real competing tabs or hosted services. No local Supabase service or backend regression run was needed for these presentation/entry changes; those prior qualifications remain recorded in their own checkpoints. The nonce-owned browser contexts and the dedicated loopback server were closed after verification.

## Delivery status

This completes the local expense-review entry fix and localization. Backend source and carryover metadata, all 293 SQL migration files, physical IndexedDB18, queue2 and archive22 are unchanged. No release profile, normal/native financial admission, publication policy or hosted setting changed. There was no Supabase mutation, Cloudflare deployment or source publication; production status was not newly inspected. The recorded hosted baseline remains schema252 with 41 financial migrations pending.

Continue B04e with the remaining payment-proposal/financial form and recovery wording, then qualify the exact compiled whole-App desktop/phone flow, real services and competing tabs, cold/interrupted recovery and export history/capacity boundaries before the paired rollout. The existing managed artifact cap is still 8 MiB. B04e is not complete, and TREK v5.2.2 remains deferred.
