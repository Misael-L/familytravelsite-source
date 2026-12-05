# B02g4b3 — complete transport native imports

The local import candidate now carries a complete v7 transport through source review, native editing, final confirmation, original retention, dispatch and recovery. It supports both Direct and Propose with explicit Trip travelers. No Supabase migration, provider configuration, hosted grant or production release is part of this unit.

## Versioned local model and existing database

New transport imports use the distinct `transport_proposal` native domain, `family.import-native-draft.v2` and `family.import-native-save.v2`. The editable document, chosen publication and traveler allocations are retained together. The draft schema binds version2 to that domain; version1 retains its prior domains and calendar bound. The save binding separately checks version/domain/context, source owner, original operation, confirmed draft hash and exact native command parts.

Existing version1 document-only transport drafts, bindings and originals keep their own readers, command protocol and recovery engine. Enabling the complete candidate does not convert a kept version1 draft. Bound originals always enter recovery without opening a new create context or allocating another operation. Historical queue stamps and archive formats remain unchanged; complete transport continues to use stamp21 in the existing IndexedDB schema15. No database or local-storage schema migration is needed.

The backend is the unchanged closed241/242 candidate on top of schema240. Its complete v7 document/roster commands, receipt/outcome/review ledger and coherent workspace already provide the required relational facts and authorization. This client work does not duplicate those facts in new tables, change any SQL function or expose an API role. The default native admission requirement remains in force. Only explicit local fixtures use the closed candidate override.

## Editing and confirmation

`createImportNativeEditorPort` has an optional complete-transport candidate selection. A fresh transport source uses it only when explicitly requested. Shared transport document, endpoint, leg, clock and catalog controls remain the actual native fields. Current allowed Direct/Propose radios and named roster checkboxes are included in the retained payload and final complete confirmation. Source extraction never guesses traveler identities or treats Propose as publication.

The workspace supplies checked complete context and coherent Person display labels. Context, roster and Trip days are checked against the complete native Trip read. The save refresh verifies the existing full v8 reader/cohort publisher; it does not publish a partial import-only Trip state. Full source documents, source-field decisions, issues and requested follow-ups remain retained. Every extracted field and unresolved issue requires an explicit final decision before dispatch. Unsupported file, cost or stay companions refuse the whole native save instead of disappearing.

A draft retains its booking identity across closing and reopening. An unbound draft from another sign-in requires explicit current-context revalidation; that process does not rewrite a bound original. Selected days and roster choices must still match the new context. The visible editor retains incomplete work, keeps the current publication and people, and continues to distinguish saved bookings from proposals awaiting Family review.

## Atomic binding and recovery

The observed v7 engine accepts a native import writer only for fresh creation. The writer validates the exact kept draft/confirmation and returns a closure for that revision. One IndexedDB transaction then rechecks source/review/draft/context/follow-up identity, retains the complete original and immutable archive, and stores its import association before dispatch. A concurrent edit after preparation aborts the transaction without a queued or bound operation. A retry keeps the prepared original retention closure and cannot substitute a later UI draft.

Cold recovery validates the version2 binding and opens the stamp21 booking recovery engine. It checks the original outcome before any eligible retry, preserves its original sign-in and refreshes the whole current Trip after a confirmed decision. A lost reply does not allocate or submit a second operation. Proposed transport has no published reservation row until approved. Withdrawal uses the original cancel/outcome path. Only a confirmed cancelled or rejected original may create an explicit continuation; the parent source, native draft, binding and original remain unchanged.

## Qualification

The regression selection passed **1,098 client tests in 40 files**, including 13 complete transport import cases. Those cover Direct/Propose with allocations, kept identity on reopen, lost replies, withdrawal and terminal continuation, missing confirmation, unsupported companions, another sign-in, binding tampering, atomic refusal after a draft edit, default admission and exact version1 draft preservation. TypeScript passed with an 8 GiB heap and targeted ESLint passed with zero warnings.

Eleven separate owned-local HTTP tests passed without skips against real SQL/Auth/TOTP/PostgREST. The two new complete-import cases construct reviewed source documents and a confirmed native draft, retain a version2 binding/stamp21 original before the real command, recover its actual outcome and verify proposal withdrawal/continuation without changing the parent. The preceding nine engine/workspace cases still pass. Temporary API grants were revoked, runtime credentials removed and only nonce-owned RAM services removed. The retained source database was untouched. There are no new SQL changes or new advisor claims; database/advisor qualification remains the B02g4b2 baseline.

The built Chrome fixture passed **54 checks** across desktop1440×1000 and phone390×844. It exercises ordinary, hotel, legacy transport and complete transport imports through the real source-owned IndexedDB, native editor, API adapter, full v8 reader and cohort publisher, with controlled RPC/Auth. Complete transport checks include named allocations, Direct and Propose, exact version2/stamp21 binding, recovery without another save, no proposal publication and withdrawal. Existing retained-draft, cold reopen, session, route confirmation and continuation cases also pass. There were no external requests, console errors or uncaught exceptions. Complete transport desktop/phone screenshots were inspected.

These are local integration and browser qualifications, not physical-phone, official-app or actual-production acceptance. The stock import feature gate and normal application startup remain unchanged. Remaining companion implementation and full application/hosted release qualification still precede admission.

All 66 source-boundary/component checks passed. Every client/API/test/browser source remains retained; this unit adds no private exclusions. Independent export verification checks every retained Git blob and executable bit, all 1,027 existing exclusions and both unchanged closed migrations, the original seven production migration bytes, and the existing frozen production artifact. The source/evidence checkpoint is appended to the approved recovery drive without replacing earlier generations or `COMPLETE.json`.

Evidence: `docs/family-integration/evidence/trek-521/b02g4b3-transport-import.json`. Local checks: `/private/tmp/family-b02g4b3-import-20261204`. Implementation commit is recorded in the evidence. Failed preparatory checks are diagnostic only.

## Next

B02g4c covers remaining configured automation and general governance contexts while unconfigured AI/providers stay unavailable. B02g5 must qualify the complete application and hosted release with required B02h/B03/B04 companions before changing import gates or deploying. Preserve all existing source/recovery generations and consumed rollout journals. TREK v5.2.2 remains deferred. No outside-chat user action is needed for the next local unit.
