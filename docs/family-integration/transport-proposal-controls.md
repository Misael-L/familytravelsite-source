# B02g4b2 — transport publication controls and complete review

The local candidate now connects the complete v7 transport engines to desktop and phone editors and a dedicated full proposal review. This unit also closes the display-metadata gap identified in B02g4b1. Production is unchanged; native import binding is next.

## Coherent reads and database boundary

Closed migration `20261204174351_family_transport_workspace_reads.sql` adds two public read wrappers and one private invoker helper. It adds no tables, changes no existing command or read function, and grants no API execution. The unchanged closed241 migration remains a prerequisite. Form and review wrappers hold the current Trip, bind actor/Family/sign-in and revision, and lock the relevant roster/Person rows in a stable order before returning complete v7 context with day titles and Person names. Bounds refuse oversized snapshots rather than silently truncating them.

Current roster members and every Person needed by the selected/current/proposed document remain represented. Archived names remain explicit. Missing or foreign Persons return an unavailable label without reading or exposing another Family's name. The form contract checks exact roster/day/revision agreement. Review metadata and complete proposed/current states are reread under the same Trip lock. No unversioned client-side join is treated as coherent metadata.

Only the exact current User and Person author receives a pending proposal's original command. Its original sign-in stays intact. The new port holds an internal clone, checks any existing local original for exact identity, and may restore a missing original for outcome checking or withdrawal. It cannot rewrite the original for a new sign-in or silently replay it. Other reviewers receive the complete redacted review intent, not the author's original scope. The read-only rollback removes only these new wrappers/helper and preserves v7 commands, operations and history.

## Visible behavior

`FamilyTransportProposalEditor` uses the shared transport frame, document/route/clock fields and catalog picker on desktop and phone. It shows only currently allowed Direct/Propose choices and named Trip travelers. Ineligible former allocations remain visible and removable. A proposal result explicitly says it is awaiting Family review and is not published; it does not require a nonexistent saved reservation row.

The complete desired document, publication choice and allocations are validated before the first original is frozen. Oversized UTF-8 review notes likewise stay editable before retention. Once dispatch begins, retries keep the original route, clocks, traveler set and decision. Lost replies recover the original result without submitting again. Offline edits remain visible, and private-session/actor retirement clears the fields and closes the active engine.

`FamilyTransportProposalReview` shows proposed and current published transport together: header/type/status/notes/references/link, every route endpoint and catalog provenance/coordinates, every leg/carrier/service/platform/seat/reference, each exact date basis/Trip day/local clock/time zone/offset, and named traveler allocations. Review buttons bind to the internally held complete proposal. Author withdrawal requires explicit confirmation and uses the original outcome/cancel path. Durable reviewer-attempt recovery remains distinct from author proposal withdrawal. Refresh opens a new review instance and clears prior notes/selection.

Both real desktop/mobile transport entry wrappers pass the candidate port. Existing document-only/conversion forms retain their prior path. The optional `transportProposals` cohort flag requires transport forms, complete planner reads and allocations; ordinary startup leaves it absent. Server native admission remains required by default. Imports and automated transit are refused before a partial form can open. This is local candidate integration, not full application or hosted release admission.

## Verification and preservation

The regression selection passed **1,085 client tests in 39 files**. The final focused selection passed **78** workspace/control/recovery/permission/composition tests. These include visible approval/rejection, exact fractional clocks and undated Day labels, author withdrawal, invalid-note correction, private-session cleanup, and unchanged default admission.

The owned local database fixture passed **44 SQL/Auth/TOTP/PostgREST tests**, including scope/redaction, archived/missing labels, stable label locks, oversized roster refusal and exact-author originals across a new sign-in. Injected migration failure rolled back. Down/up rehearsal preserved the prior v7 read definition, all default API grants remained closed, and local advisor findings did not increase.

Nine separate owned-local HTTP tests passed without skips, exercising real Auth/TOTP and PostgREST through the API handlers and retained engines. They cover Direct create/update, Propose/review, dropped save/review replies, a large complete route, coherent workspaces and restoration of a missing local author original for withdrawal without replay or display-copy substitution. Temporary grants were revoked, credentials removed and only owned RAM services removed. The retained source database was untouched.

The final built browser fixture passed **18 Chrome checks** at desktop1440×1000 and phone390×844, with real IndexedDB and controlled synthetic RPC/Auth. Both profiles exercised visible permissions/names/layout, Direct save, Propose without publication, complete review and approval, author withdrawal, dropped-reply recovery without replay, offline edits and private-session field removal. Undated Day1 and six fractional-second digits remain readable. Screenshots were inspected. No external browser request, console error or uncaught exception occurred. This does not claim physical-phone, official-app or production acceptance.

Client TypeScript passed with an 8 GiB heap. New and affected Family/browser code passes strict targeted lint with zero warnings. The two legacy wrapper bodies remain byte-identical to the baseline; their existing warnings are outside the changed integration lines. Source-boundary/component tests and independent exact-byte/mode website export verification accompany this handover. All client contracts, UI/browser tests and sanitized wire fixtures remain retained. Only the three private backend files receive new exact exclusions; all 1,024 prior exclusion rows remain unchanged.

Evidence: `docs/family-integration/evidence/trek-521/b02g4b2-transport-controls.json`. Code: `df4fc3725c53a1eb60809d294cfbc9845a2b0c6f`. Local checks: `/private/tmp/family-b02g4b2-transport-20261204`. The approved recovery drive receives an appended source/evidence checkpoint; earlier recovery generations and `COMPLETE.json` are preserved. Failed preparatory checks are diagnostic only and are not release qualification.

## Next

B02g4b3 must connect complete v7 import context, native draft mapping, explicit final confirmation, atomic original binding and retained terminal continuation. Preserve v1 transport imports and all requested file/cost/stay companions. B02g4c automation/general governance and B02g5 full application/hosted qualification remain required, together with their planned B02h/B03/B04 companions. A fresh candidate/source/recovery/admission package is necessary before deployment; never replay the consumed schema240 rollout. TREK v5.2.2 remains deferred. No outside-chat user action is needed for the next local unit.
