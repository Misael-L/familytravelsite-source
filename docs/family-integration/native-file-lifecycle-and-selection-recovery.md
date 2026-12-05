# B03c3 — native Files lifecycle and retained selection recovery

Locally qualified native candidate; not admitted to the normal website. Production remains schema240 and its frozen Cloudflare/source version. Candidate schema248, new RPC grants and the `fileLifecycle` cohort option stay closed by default. No hosted migration, worker, scheduler, build, source publication or grant changed. B03c remains in progress; B03c4 is next.

## One complete Files workspace

Migration `20261205004932_family_file_workspace_and_selection.sql` adds one recovery/Trip-locked workspace read containing the active metadata view, its lifecycle observations and Trash. All three must have the same scope/revision and exactly matching active identities/metadata. The native cohort publishes them together with the complete planner/header/resources. It does not independently refresh Trash or fall back to the legacy cache writer. The workspace refuses more than2000 files or16MiB; selected current reads are bounded to50 originals/20MiB. A failed read reports unavailable and preserves the original; it never becomes a successful empty Trash.

Desktop and phone use the same retained lifecycle port. Trash and Restore publish a complete checked view. Purge requests stay visible until cleanup confirms the original gone. Pending/deleting/retry/failed states are visible, and unsafe Restore controls are absent or disabled. Trash previews do not gain an active preview registration. A queued deletion is always `bytes_deleted:false`; neither the toast, row nor result journal claims reclaimed storage.

Confirmation preparation captures the exact selected observations before the confirmation. A changed source, account, Family, session, Trip view or prior command prevents submission. New files cannot join an already prepared Empty Trash selection. Normal startup does not install the lifecycle port; a server grant alone cannot enable native controls. The candidate requires complete planner and observed file-metadata qualification explicitly.

## A selection is one original

One bounded selection command records the original ordered file IDs/digests, action, Trip revision and actor/session scope. It supports one to50 files and refuses oversized/duplicate selections without truncating them. SQL holds one recovery/Trip lease and returns exactly one result for every original selected file. Protected references, unavailable originals, changed observations and started deletions stay explicit refusals. Successful and refused items are committed as one immutable parent decision; an exact retry returns the same complete result, including refusals. It never reapplies a newly unblocked item from that original selection.

The existing aggregate increments its revision once per transaction. Reusing scalar receipts for multiple changed items would contradict that rule. The migration therefore factors the existing lifecycle mutation into a closed private helper, used by both the compatible scalar endpoint and the new selection endpoint. Selection items have their own receipt dialect; the parent owns the aggregate revision. There are no invented client revision increments, rebased client loops, duplicate child command journals or new file metadata tables.

The private selection-decision table retains the exact versioned intent, digest, original session and complete receipt/cancellation. Its composite primary key supports operation recovery and the restricted Trip foreign key. RLS/ACLs close the table and helper to API roles. Cancellation and replay use the current authorized actor; only the original session may execute an unreceived command. Rollback refuses any retained selection decision, including cancellation; an empty rollback restores the exact prior scalar function and is tested with reapply.

## Durable client recovery and current truth

The original is saved in the source/account-owned mutation queue before any network execution. The generic sender holds this protocol, including offline close/open. Lost replies are checked by the original command, never by a reconstructed current selection. A fresh MFA session may inspect or cancel an old unreceived original; it cannot execute it. A complete current workspace and all selected current states must pass the actor/session/source and local-read guards before retiring the live original.

Every committed selection, including partial refusal, is preserved with its exact row hash and complete proof in original-command archive v12 before acknowledgement. Earlier archive domains/formats are preserved rather than rewritten. The native result panel shows the complete latest selection, including every unchanged item and its reason. It does not silently dismiss the other selected files after the first success. History remains source/account-owned and bounded by the existing archive limits; large export qualification remains B03c4.

A separate recovery read distinguishes current active metadata from a retained Trashed file or a worker-proven purged original. Metadata recovery can therefore confirm a previously committed edit after a later Trash/purge without fabricating an active file or restoring bytes. Unknown identities remain unavailable. Full publication also binds the current session, selected digests and canonical workspace; a failed confirmation keeps the original for another check.

## Qualification and limits

31 real SQL/Auth/TOTP/Storage cases pass under a nonsuperuser managed owner. They include coherent active/Trash/current views, exact retries, changed UUID payloads, cancellation/execution races, partial selection results, protected references, metadata recovery after real Storage deletion, immutable history, default-closed grants, failure rollback/reapply and refusal after history. The actual50-file limit passes through the normal authenticated API:50 changed items share one aggregate revision and one parent receipt. Advisors add zero warnings/errors.

19 native integration checks run the actual cohort, repositories, desktop/phone React controls, owned IndexedDB, real Auth/MFA/Storage and the networklessly compiled finalizer. They cover metadata/link compatibility, double click, coherent refresh failure, lost replies, offline generic replay/close/open, new-session cancellation, suspension/reinstatement, native Trash/Restore, truthful purge requests, every partial-bulk outcome, the full Empty Trash selection, later Trash/real purge of a metadata original, and changed-view confirmation refusal. The final run binds all42 code inputs by hash and has no skipped tests.

187 focused client checks in12 files pass without skips. Client TypeScript passes. Targeted lint has zero errors and zero additional warnings compared with the prior committed source; inherited unrelated warnings are not erased. These native checks use real services with React DOM in jsdom, not a newly built production website or real desktop/phone browser release. Whole Files build/browser/release acceptance is B03d.

All65 owned containers and11 networks, plus temporary credentials, are removed; the protected source remains schema187. The seven prior pending migrations and frozen production artifact remain exact. Source review excludes only four new exact private backend files; all1048 prior exclusion rows stay unchanged, and complete public website/client/RPC/test/fixture source remains retained. The consumed240 package must still refuse every newer migration. The final local source/export and preservation receipts bind this checkpoint; no external-drive copy is authorized or claimed for this generation.

## Next delivery order

B03c4 qualifies large-original retention/export and bounded recovery under large histories. B03d then qualifies the complete Files build/browser flows and prepares a superseding release packet. B04/B07 companions stay separate. TREK v5.2.2 remains deferred. No outside-chat action is needed for the next local unit.
