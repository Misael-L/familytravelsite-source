# Payment authoring form validation and localization — B04e

Oversized settlement notes previously passed the editable form, then failed strict validation after Review froze the fields. A multibyte note can fit the HTML character limit while exceeding the backend’s 20,000-byte limit. The shared form now checks that limit before Review and passes the entire payment/settlement input through the existing strict snapshot parser. Invalid input remains editable; a valid 20,000-byte note can proceed. The retained draft still independently validates and captures the original input. No backend limit or protocol changed.

A separate result-label bug called a saved proposal “Payment saved” when the refresh callback failed. The form now distinguishes a saved proposal from a recorded payment. Proposed settlement previews also explain that saved payments/balances remain unchanged until approval. Two note regressions, the proposal result regression and a raw-diagnostic regression failed on the predecessor and pass after the fixes.

Payment entry, manual/edit payment, undo, quick/full settlement, proposal mode, validation, review and local held/recovery messages now use 42 new messages in all 23 Family locales. All 6,191 prior values are preserved. Validation uses typed frontend issue codes for known local cases; backend/catalog/preparation/submit diagnostics are not displayed as product messages. Existing retained requests and recovery behavior are preserved. Language switches relabel entry failures and held requests without another open or dispatch.

Exact amounts/rates use explicit left-to-right isolation. A small shared transfer-direction component keeps payer, arrow and recipient ordered for mixed-direction names and is also reused by the earlier proposal details. Existing exact-money calculations and civil-date helpers are reused. Immutable currency, rate, amount, date and note values are unchanged by presentation. Review and confirmation remain separate, direct/proposal selection stays frozen after Review, and unknown requests are not offered another first dispatch.

## Verification

- 965 client regressions across 36 files pass, including the earlier archive/recovery/Costs/proposal selections and the retained payment draft tests. The overlapping focused component run passes 40 tests across three files; it is not added to the total.
- 38 real-Chrome desktop/phone cases pass: wide exact amounts, three-decimal manual conversion, preserved conversion edits, undo, quick/full settlement, note correction, proposals, proposal refresh failure, review/submit failures, pending dispatch, private end, and Spanish/Arabic layouts. Original payloads, review-before-dispatch and single modeled dispatch are checked. Screenshots were visually inspected; controls stay reachable without horizontal overflow.
- Client TypeScript with an 8-GiB heap, Family shared build, 74 source-preservation checks, backend carryover verification, formatting and targeted lint pass. Lint reports zero errors and eight advisory warnings for complexity, assertions and the isolated fixture’s refresh convention.

The renderer uses real source-owned browser storage and strict domain parsers with synthetic SQL-derived data and modeled workspaces/results. It does not qualify actual Auth/RPC, durable business writes, a compiled whole App, real competing tabs or hosted services. No local Supabase service was started. The browser contexts and their owned loopback server closed after verification.

## Delivery status

This completes the local payment authoring-form pass, not B04e. Backend source/carryover, all 293 migrations, physical IndexedDB18, queue2, archive22, financial transports/journals/publication, source publication policy and normal/native admission are unchanged. The recorded hosted baseline remains schema252 with 41 financial migrations pending; it was not queried in this batch. No Supabase setting, Cloudflare version or published source changed.

Next: New/Edit expense forms and the remaining financial recovery wording, then exact compiled whole-App desktop/phone, real-service/tab, cold/interrupted recovery and history/capacity acceptance under the existing 8-MiB managed artifact cap. Paired rollout follows acceptance. TREK v5.2.2 remains deferred.
