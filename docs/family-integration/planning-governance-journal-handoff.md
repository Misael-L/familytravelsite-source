# Planning proposal and review recovery — B04e

The local website now has an authenticated planning-governance workspace and durable original-command journal. It supports proposal submission, independent approval/rejection, author withdrawal, inspection, explicit exact-request retry, cancellation, unsent local withdrawal and current-result confirmation. The website proposal/review controls are the next integration unit; this checkpoint does not complete B04e or enable production/native controls.

The five existing schema288 public RPCs are connected through a narrow adapter. No new SQL migration or server command format was introduced. All 293 existing migration files remain byte-for-byte unchanged. The recorded hosted baseline is schema252, with 41 financial migrations pending; hosted status was not inspected in this checkpoint.

## Retained operations

A proposal records its full financial and planning observation and desired counts. Preparing against an already loaded business observation normalizes only the desired counts before comparing it to the fresh admitted context. Review and withdrawal preparation re-read the exact proposal and refuse changed details, rather than silently adopting them. Review originals retain the reader's scope and business snapshot; the backend's review projection does not disclose the author's Auth account or session.

Every initial send persists an attempt marker before network I/O. An unavailable or ambiguous response retains the original operation, source, scope, immutable row digest and queue row. Inspection does not resend it. An explicit retry sends the same operation and observation without fetching a replacement context. A new sign-in may inspect or cancel the same account's original but cannot resubmit it.

Cancellation persists its own pending marker before I/O and never rearms sending. Stopping an already stored submission returns its **proposed** receipt; it does not withdraw that proposal. Author withdrawal requires a separate explicit command. A competing review is retained as **superseded**, with no borrowed winner acknowledgement. Once known, that superseded journal record cannot issue cancellation that would overwrite its terminal observation. An unattempted local original can be withdrawn offline without Auth or RPC.

Terminal evidence and queue-row removal commit atomically. A failed terminal write leaves the attempted original recoverable. Historical acknowledgements never write current counts or money into a global store. Confirmation requires scoped fresh detail and complete pending-list reads, checks their retained proposal/business/hash/author/decision bindings, and refuses inconsistent pairs or a retired caller. Current proposal state may legitimately reflect a later resolution of a historically successful submission.

## Preservation and admission

Preservation archive22 adds only `planning_governance`. Physical IndexedDB18, queue schema2, aggregate 1,000-row/24-MiB bounds and original/result bounds are unchanged. Archive22 remains sticky after its domain is emptied. A frozen archive21 reader refuses it and reports work pending; it cannot remove or rewrite unfamiliar work. Before the new domain is used, predecessor serialization remains byte-exact. Original-work export remains preserve-only, and the generic queue explicitly holds this protocol instead of replaying it.

Current source, authenticated account/session, Family, Person, Trip mapping, repository lifetime and web surface are fenced around asynchronous work, including failed I/O. Preparation/send also require the queue lock, current Trip header, settled file uploads and no conflicting retained/import work. Current SQL permissions and feature gates remain authoritative.

The independent loopback-only flag is `VITE_FAMILY_PLANNING_GOVERNANCE_QUALIFICATION=local-original-v1`, layered on the existing local planning/FX/read/command flags. Existing Direct admission does not imply governance admission. Normal production and native financial admission remain closed.

## Verification

- 747 client tests across 24 files, including 79 governance-workspace cases and 42 archive compatibility cases.
- 2,068 backend tests across the intended 50 normalized file paths, including 25 transport cases and the existing planning-governance contracts. An inherited mixed-prefix test list was normalized so every selected file actually ran.
- One real local GoTrue/PostgREST three-actor workspace flow, plus nine service/database postchecks: lost proposal/review/withdrawal replies, cold reopen, an independent approval, a superseded competitor, rejection, cancellation recovery and successor sign-in. Exactly one planning change is published; exact money above JavaScript's safe integer remains intact.
- Both TypeScript checks; 74 source-preservation checks; backend carryover verification with 102 recorded additions; formatting; targeted lint with zero errors and 58 advisory warnings (complexity/length and fixture/assertion typing).

The service flow uses synthetic accounts, fake IndexedDB and synthetic Web Locks, with actual local Auth/RPC/RLS Trip-header reads. It does not qualify a whole-App build, real competing browser tabs, native UI or hosted services. The first actual flow passed, but a postcheck used the wrong column name; the query was corrected and the complete fixture rerun. Nonce-owned services/RAM and credential configuration were removed after both runs. Original retained source data was not modified.

No Cloudflare deployment, hosted Supabase change, source publication or release activation occurred. The delivery plan continues B04e with the website proposal/review UI, localization and remaining Costs parity, followed by whole-App/real-service/tab/history/capacity qualification and paired rollout. TREK v5.2.2 remains deferred.
