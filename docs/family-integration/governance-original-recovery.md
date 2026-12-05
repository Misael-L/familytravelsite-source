# Governance original recovery foundation — B02g4c1

This is a locally qualified, closed backend foundation and a correction to the existing governance refresh coordinator. Implementation: `2615fe462bce02f102236ebb02e9340cd8e21fb4`. Cloudflare production, hosted Supabase schema240, source publication and import/native admission remain unchanged. Candidate schema243 is local only. TREK v5.2.2 remains deferred.

## Why this precedes the remaining governance screens

The existing observed v1 engine has immutable receipts, but lacks a session-bound original outcome/cancellation protocol. Its coordinator also removed a confirmed queued command before refreshing the planner; a failed refresh then depended on memory. This unit adds the closed protocol and fixes the current refresh ordering. Durable cold recovery and native v2 installation are still B02g4c2, not completed by the current fix.

## Database architecture

`family_auth.plan_governance_operations_v2` records immutable committed/cancelled originals. Its composite Trip/actor/operation key, Person/Trip/Auth references, exact command/SHA and status/receipt constraints protect identity and history. A committed row references the existing v1 receipt with a composite foreign key; the business result is stored once. JSON holds immutable command evidence while authoritative proposal, itinerary and location entities stay relational. The original sign-in UUID deliberately has no foreign key to ephemeral Auth sessions so routine session cleanup cannot destroy operation history. FK lookup indexes are provided; no partition or cache is justified for this registry.

The context, execute and outcome/cancel functions require current private AAL2 authority and the established recovery → Trip → Auth → membership → Person lock order. Execute requires the original sign-in and current module permission before returning a cached acknowledgement. A new sign-in may inspect or cancel its own original only after current read authority is checked. Complete typed location/visit observations are supported; opaque legacy content remains readable and unadmitted. Historical v1 IDs cannot be adopted by v2.

Unknown cancellation creates an immutable terminal tombstone. A guard on the existing receipt insertion prevents the old writer from publishing under that cancelled identity; any preceding publication rolls back in the same transaction. Existing v1 function bodies are unchanged. The registry has RLS deny-direct and all new table/function API grants remain revoked. The down migration is an empty, pre-admission rollback and refuses after any original exists.

## Confirmed refresh correction

The v1 coordinator now retains the source-owned queued original through a failed refresh. After validating the exact acknowledgement, an exclusive queue lock and a bounded inherited read guard permit complete planner hydration with only that exact original present. This avoids the deadlock caused by passing an ordinary read through a pending queue. Other work, changed command/metadata, a mismatched receipt, expired guard or retired session still refuse. Only successful complete hydration and a final exact-row/session check remove the row. The actual cohort test exercises failure, preservation, ordinary-refresh refusal and successful exact retry; it does not mock hydration.

This does not supply a cold v1 recovery interface, migrate historical originals, or install the new v2 native protocol. The next unit must implement durable recovery without discarding or silently upgrading old work.

## Qualification and limits

All **1,715 client tests in 55 files** passed with no skips, including 27 new v2 wire-contract checks, 10 new exact-handoff guard checks and the actual full planner retry. The final guard fixture correction passed all 22 guard tests separately. Client TypeScript passed with an 8 GiB heap, targeted ESLint passed with zero warnings and diff checks passed.

All **18 owned-local SQL/Auth/TOTP/PostgREST scenarios** passed against the exact migration/rollback/runner bytes. They cover current and changed authority, another sign-in, exact retries, concurrency/cancellation, legacy refusal, complete review atomicity, privacy/immutability, injected migration rollback and refusal to erase terminal originals. Advisors report zero new warnings/errors and two reviewed INFO unused-index notices for FK indexes on the small synthetic fixture. Those indexes remain intentional. Only owned RAM services were removed, runtime credentials were removed and the retained source database was untouched.

All **66 source contracts** passed. Independent export verification and the preservation receipt additionally check exact retained blobs/modes, all 1,027 previous private rows, three new private backend exclusions, unchanged earlier closed/production migration bytes and the unchanged frozen production artifact. All client contracts, tests, sanitized SQL wire data and refresh implementation stay retained. Source/evidence is appended to the approved recovery drive without replacing previous generations or `COMPLETE.json`.

There are no new browser checks, hosted acceptance checks, website release build or hosted changes in this unit. B02g4c remains in progress. Local evidence: `docs/family-integration/evidence/trek-521/b02g4c1-governance-originals.json`. Checks and independent proof: `/private/tmp/family-b02g4c1-governance-20261204`. Preparatory failures are diagnostic only; SQL qualification uses `sql-final`.

## Next

1. B02g4c2: durable v2 governance queue/archive, exact original outcome/retry/cancellation and native recovery controls; qualify reload/new-sign-in/lost-reply and complete planner publication. Preserve historical v1 work intact.
2. B02g4c3: qualify remaining configured automation and capability contexts. No Family AI provider or automated transit writer is configured; their availability stays off.
3. B02g5 and required B02h/B03/B04 companions: complete application/browser/hosted release qualification before admission or production.

No outside-chat user action is needed for B02g4c2. Do not reuse consumed schema240 rollout journals to admit the new migrations.
